// Roadmap Phase 1 (focus and trust): project goal, Fix these first, accuracy per check, tickets,
// the weekly digest and opt-in usage counts.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../src/cloud/config', () => ({ cloudConfig: () => (globalThis as { __cfg?: unknown }).__cfg ?? null }));

import { relevance, outcomeInfo } from '../src/project/goal';
import { fixFirst } from '../src/decisions/fixFirst';
import { trustOf, resetTrust, type Trust } from '../src/accuracy/trust';
import { LABELS_KEY } from '../src/accuracy/labels';
import { ticketOf, parseRepo, githubUrl, linearUrl, jiraText, recordSent, sentOf } from '../src/decisions/tickets';
import { weeklyDigest, digestLines, weekStart, digestDue, setDigestEmail, markDigestSent } from '../src/decisions/digest';
import { writeIndex } from '../src/audit/pages';
import { RECHECKS_KEY } from '../src/audit/recheck';
import { DECISIONS_KEY } from '../src/decisions/store';
import { track, setConsent, readQueue, clean, flush, consent, CONSENT_KEY } from '../src/lib/usage';
import { handle } from '../supabase/functions/monitor-alert/handler';
import type { Finding } from '../src/evidence/finding';

const f = (over: Partial<Finding> = {}): Finding => ({
  key: `audit:c1:${over.rule ?? 'r1'}`, source: { kind: 'audit', refId: 'c1', label: 'Pricing', url: 'https://ex.com/pricing' },
  rule: 'r1', title: 'Low contrast', category: 'colour', severity: 'major', evidence: 'measured', problem: 'Text is hard to read.', recommendation: 'Darken it.', ...over,
});
const unmeasured: Trust = { status: 'unmeasured', precision: null, n: 0, label: 'Not yet measured', detail: '' };

beforeEach(() => { localStorage.clear(); resetTrust(); (globalThis as { __cfg?: unknown }).__cfg = null; });

describe('project goal', () => {
  it('weighs areas that matter for the outcome, and phone findings when visitors are on phones', () => {
    expect(relevance({ outcome: 'signups' }, { category: 'conversion' }).factor).toBe(1.5);
    expect(relevance({ outcome: 'signups' }, { category: 'typography' }).factor).toBe(1);
    expect(relevance({ device: 'phone' }, { category: 'colour', devices: ['m390'] }).factor).toBe(1.3);
    expect(relevance({ device: 'desktop' }, { category: 'colour', devices: ['m390'] }).factor).toBe(0.8);
    expect(relevance({}, { category: 'conversion' })).toEqual({ factor: 1, reasons: [] });
    expect(outcomeInfo('purchases')!.preset).toBe('ecommerce');
  });
});

describe('Fix these first', () => {
  it('ranks by severity × evidence × ease × goal, one line per problem, at most three', () => {
    const list = [
      f({ rule: 'a', title: 'Critical but slow', severity: 'critical', effort: 'high' }),
      f({ rule: 'b', title: 'Major conversion, quick', category: 'conversion', effort: 'low' }),
      f({ rule: 'c', title: 'Minor', severity: 'minor' }),
      f({ rule: 'd', title: 'A note', severity: 'info' }),
      f({ rule: 'b', title: 'Major conversion, quick', category: 'conversion', effort: 'low', key: 'audit:c2:b', source: { kind: 'audit', refId: 'c2', label: 'Home' } }),
      f({ rule: 'e', title: 'Judged', evidence: 'convention' }),
    ];
    const picks = fixFirst(list, { outcome: 'signups' }, 3, () => unmeasured);
    expect(picks.map((p) => p.finding.title)).toEqual(['Major conversion, quick', 'Critical but slow', 'Judged']);
    expect(picks[0].pages).toEqual(['Pricing', 'Home']);
    expect(picks[0].reasons).toContain('quick to fix');
    expect(picks[0].reasons).toContain('matters for sign-ups or trials');
    expect(picks.some((p) => p.finding.severity === 'info')).toBe(false);
  });
  it('never starts with a check measured below the accuracy bar', () => {
    const below: Trust = { status: 'below', precision: 0.6, n: 25, label: 'Right 60%', detail: '' };
    expect(fixFirst([f({ severity: 'critical' })], {}, 3, () => below)).toEqual([]);
  });
});

describe('accuracy per check', () => {
  const lab = (i: number, verdict: string) => ({ rule: 't-contrast', captureId: `c${i}`, url: '', title: '', verdict, reviewer: 'R', at: '' });
  it('says "not yet measured" until 20 labels, then the measured share', () => {
    expect(trustOf('t-contrast').status).toBe('unmeasured');
    localStorage.setItem(LABELS_KEY, JSON.stringify([...Array.from({ length: 19 }, (_, i) => lab(i, 'correct')), lab(19, 'wrong')]));
    resetTrust();
    const t = trustOf('t-contrast');
    expect(t.status).toBe('verified');
    expect(t.label).toBe('Right 95%');
    localStorage.setItem(LABELS_KEY, JSON.stringify([...Array.from({ length: 15 }, (_, i) => lab(i, 'correct')), ...Array.from({ length: 5 }, (_, i) => lab(20 + i, 'wrong'))]));
    resetTrust();
    expect(trustOf('t-contrast').status).toBe('below');
  });
});

describe('tickets', () => {
  it('builds a ticket with the evidence, and prefilled GitHub and Linear links', () => {
    const t = ticketOf(f({ effort: 'low', devices: ['m390'] }), 'https://app.example/#/audit/c1?issue=r1');
    expect(t.title).toBe('Low contrast (Pricing)');
    expect(t.body).toMatch(/\*\*Do\.\*\* Darken it\./);
    expect(t.body).toMatch(/Sizes: m390/);
    expect(t.body).toMatch(/Check accuracy\.\*\* Not yet measured/);
    expect(t.body).toMatch(/re-check in Conversion Studio no longer finds it/);
    const g = new URL(githubUrl('acme/site', t));
    expect(g.pathname).toBe('/acme/site/issues/new');
    expect(g.searchParams.get('title')).toBe(t.title);
    expect(new URL(linearUrl(t)).searchParams.get('description')).toBe(t.body);
    expect(jiraText(t)).not.toMatch(/\*\*/);
  });
  it('reads a repository from owner/name or its address', () => {
    expect(parseRepo('acme/site')).toBe('acme/site');
    expect(parseRepo('https://github.com/acme/site.git')).toBe('acme/site');
    expect(parseRepo('not a repo')).toBeNull();
  });
  it('remembers where a finding was sent', () => {
    recordSent('audit:c1:r1', 'linear', '2026-12-18T10:00:00Z');
    expect(sentOf('audit:c1:r1')).toEqual({ target: 'linear', at: '2026-12-18T10:00:00Z' });
  });
});

describe('weekly digest', () => {
  const now = Date.parse('2026-12-18T12:00:00Z');
  it('counts the week’s analyses, confirmed fixes and decisions, not the sample’s seeds', () => {
    writeIndex([
      { captureId: 'c1', url: 'u', title: 'Pricing', capturedAt: '2026-12-16T10:00:00Z', pageType: 'Pricing', overall: 70, devices: 3, projectId: 'p' },
      { captureId: 'c0', url: 'u', title: 'Old', capturedAt: '2026-11-01T10:00:00Z', pageType: 'Home', overall: 70, devices: 3, projectId: 'p' },
    ]);
    localStorage.setItem(RECHECKS_KEY, JSON.stringify({ a: { key: 'a', captureId: 'c1', ruleId: 'r', title: 't', at: '2026-12-17T10:00:00Z', status: 'fixed', before: { devices: [], evidence: [] }, after: { devices: [], evidence: [] }, overall: [70, 74], edits: 0, route: 'extension' } }));
    localStorage.setItem(DECISIONS_KEY, JSON.stringify([
      { id: 'd1', projectId: 'p', title: 'x', rationale: '', findings: [], status: 'proposed', history: [], createdAt: '2026-12-15T10:00:00Z', updatedAt: '' },
      { id: 'd2', projectId: 'p', seed: true, title: 'seed', rationale: '', findings: [], status: 'shipped', history: [{ at: '2026-12-15T10:00:00Z', status: 'shipped' }], createdAt: '2026-12-15T10:00:00Z', updatedAt: '' },
    ]));
    const d = weeklyDigest('p', now);
    expect(d.lines.map((l) => l.text)).toEqual(['1 analysis saved', '1 fix confirmed by a re-check', '1 decision recorded']);
    expect(digestLines(d, 7).slice(-1)[0]).toBe('7 findings open now');
  });
  it('emails once a week, after Monday', () => {
    expect(weekStart(new Date('2026-12-18T12:00:00')).getDay()).toBe(1);
    setDigestEmail('p', true);
    expect(digestDue('p', new Date('2026-12-18T12:00:00'))).toBe(true);
    markDigestSent('p', new Date('2026-12-16T09:00:00').toISOString());
    expect(digestDue('p', new Date('2026-12-18T12:00:00'))).toBe(false);
    expect(digestDue('p', new Date('2026-12-21T09:00:00'))).toBe(true);
  });
  it('the email function sends a digest with its own subject', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchFn = async (url: string, init?: RequestInit) => { calls.push({ url, init }); return url.endsWith('/auth/v1/user') ? new Response('{"email":"me@x.test"}') : url.endsWith('/rpc/cs_alert_allowed') ? new Response('true') : new Response('{}', { status: 201 }); };
    const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'a', BREVO_API_KEY: 'k', ALERT_FROM: 'a@x.test' };
    const r = await handle(new Request('https://fn.test', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ kind: 'digest', page: 'Acme', lines: ['2 fixes confirmed'], app: 'https://app.example/' }) }), env, fetchFn);
    expect(r.status).toBe(200);
    const mail = JSON.parse(String(calls[calls.length - 1].init!.body));
    expect(mail.subject).toBe('This week in Acme');
    expect(mail.textContent).toMatch(/^Your week in Acme:/);
    expect(mail.textContent).toMatch(/turned on the weekly summary/);
  });
});

describe('usage counts (opt-in)', () => {
  it('records nothing until the person says yes, and forgets everything on no', () => {
    track('app_open');
    expect(readQueue()).toEqual([]);
    expect(consent()).toBeNull();
    setConsent('yes');
    track('analysis_saved', { kind: 'live', sizes: 3, sample: false, url: 'https://secret.example' });
    const q = readQueue();
    expect(q.map((e) => e.name)).toEqual(['first_visit', 'analysis_saved']);
    expect(q[1].props).toEqual({ kind: 'live', sizes: 3, sample: false });
    expect(JSON.stringify(q)).not.toMatch(/secret/);
    setConsent('no');
    expect(readQueue()).toEqual([]);
    expect(localStorage.getItem(CONSENT_KEY)).toBe('no');
  });
  it('keeps only known events and allowed values', () => {
    expect(clean('nope', {})).toBeNull();
    expect(clean('finding_opened', { from: 'list', basis: 'made-up', title: 'x' })).toEqual({ from: 'list' });
    expect(clean('analysis_saved', { sizes: 99999 })).toEqual({ sizes: 1000 });
  });
  it('sends only to the build’s own server, never to a project you connected', async () => {
    setConsent('yes');
    const fetchFn = vi.fn(async () => new Response(null, { status: 201 }));
    (globalThis as { __cfg?: unknown }).__cfg = { url: 'https://mine.supabase.co', anonKey: 'k', source: 'custom' };
    expect(await flush(fetchFn as unknown as typeof fetch)).toBe(0);
    (globalThis as { __cfg?: unknown }).__cfg = { url: 'https://owner.supabase.co', anonKey: 'k', source: 'build' };
    expect(await flush(fetchFn as unknown as typeof fetch)).toBe(1);
    expect((fetchFn.mock.calls[0] as unknown as [string])[0]).toBe('https://owner.supabase.co/rest/v1/usage_events');
    expect(readQueue()).toEqual([]);
  });
});
