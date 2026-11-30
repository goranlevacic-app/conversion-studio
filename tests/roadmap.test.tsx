import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import { encodeShare, decodeShare, makeShareLink } from '../src/lib/share';
import { newPaywall } from '../src/paywall/templates';
import { evaluatePaywall, ethicsChecklist } from '../src/paywall/scoring';
import { nextArm, readStudy, summarizeArm, parseCSV, aggregate, guessMapping, spearman, sessionsCSV, type Study, type StudySession } from '../src/paywall/testing';
import { CompareView } from '../src/components/paywall/CompareView';
import { TestLab } from '../src/components/paywall/TestLab';
import type { Paywall } from '../src/paywall/types';

afterEach(() => cleanup());
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as any;

describe('share links', () => {
  it('round-trips a paywall through a compressed link', async () => {
    const p = newPaywall('saas-3tier');
    const token = await encodeShare({ k: 'paywall', v: 1, d: p });
    expect(token[0]).toBe('z');
    const back = await decodeShare(token);
    expect(back?.k).toBe('paywall');
    expect((back?.d as Paywall).plans.map((x) => x.name)).toEqual(p.plans.map((x) => x.name));
    const link = await makeShareLink('paywall', p);
    expect(link).toMatch(/^http:\/\/localhost:3000\/#share=z/); // local pages link to themselves; elsewhere the public site
    expect(link.length).toBeLessThan(8000);
  });
  it('falls back to plain encoding and rejects damaged links', async () => {
    const CS = (globalThis as any).CompressionStream;
    (globalThis as any).CompressionStream = undefined;
    try {
      const token = await encodeShare({ k: 'cta', v: 1, d: { name: 'x' } });
      expect(token[0]).toBe('j');
      expect((await decodeShare(token))?.k).toBe('cta');
    } finally { (globalThis as any).CompressionStream = CS; }
    expect(await decodeShare('zNOTVALID')).toBeNull();
    expect(await decodeShare('q123')).toBeNull();
  });
});

describe('market-aware ethics', () => {
  const bad = () => { const p = newPaywall('saas-3tier'); p.trust.showRenewalTerms = false; p.pricing.fees = 4; p.pricing.feesShownUpfront = false; p.trust.badges.push('cancel-anytime'); p.checkout.cancelFlow = 'contact-support'; return p; };
  it('adds the selected market’s rule and source to each ethics issue', () => {
    const uk = { ...bad(), market: 'uk' as const };
    const drip = evaluatePaywall(uk).decisions.find((d) => /fees appear late/.test(d.title))!;
    expect(drip.why).toMatch(/UK: drip pricing .* banned under the DMCC Act since 6 April 2025/);
    expect(drip.sources).toContain('uk-dmcc-banned');
    const ca = { ...bad(), market: 'us-ca' as const };
    const e = evaluatePaywall(ca);
    expect(e.decisions.find((d) => /trial without renewal terms/.test(d.title))!.sources).toContain('ca-arl');
    expect(e.decisions.find((d) => /fees appear late/.test(d.title))!.why).toMatch(/SB 478/);
    const global = evaluatePaywall(bad()).decisions.find((d) => /fees appear late/.test(d.title))!;
    expect(global.why).not.toMatch(/DMCC|SB 478/);
  });
  it('EU requires the online withdrawal function, and the fix records it', () => {
    const p = { ...newPaywall('saas-3tier'), market: 'eu' as const };
    const d = evaluatePaywall(p).decisions.find((x) => x.title === 'No EU withdrawal function')!;
    expect(d.sources).toContain('eu-withdrawal');
    const fixed = d.fix!(p);
    expect(evaluatePaywall(fixed).decisions.some((x) => x.title === 'EU withdrawal function offered')).toBe(true);
    expect(ethicsChecklist(evaluatePaywall(fixed)).length).toBe(10);
  });
});

const sess = (arm: 'A' | 'B', outcome: StudySession['outcome'], ms: number, ease = 5, plan = 'Team'): StudySession => ({ id: Math.random().toString(36), arm, designId: arm, designName: arm, startedAt: 0, durationMs: ms, outcome, plan: outcome === 'completed' ? plan : undefined, errors: 0, steps: 2, events: [], ease, confidence: 5, device: 'desktop' });

describe('paywall testing analysis', () => {
  const study = (sessions: StudySession[]): Study => ({ id: 's', name: 's', aId: 'A', bId: 'B', task: 't', createdAt: 0, sessions });
  it('assigns the arm with fewer sessions', () => {
    expect(nextArm(study([sess('A', 'completed', 1)]))).toBe('B');
    expect(nextArm(study([sess('B', 'completed', 1)]))).toBe('A');
  });
  it('waits for enough sessions and never declares a winner on speed alone', () => {
    expect(readStudy(study([sess('A', 'completed', 1000)])).enough).toBe(false);
    const s = study([...Array(8)].flatMap((_, i) => [sess('A', 'completed', 20000 + i * 100), sess('B', 'completed', 8000 + i * 100)]));
    const v = readStudy(s);
    expect(v.enough).toBe(true);
    expect(v.lines.join(' ')).toMatch(/Faster isn’t better on its own/);
    expect(v.lines.join(' ')).toMatch(/No clear difference in completion/);
    expect(summarizeArm(s, 'A').completion.est).toBe(1);
    expect(sessionsCSV(s).split('\n').length).toBe(17);
  });
  it('imports GA4-style and Stripe-style CSVs', () => {
    const ga4 = parseCSV('Experiment variant,Active users,Key events\n"Paywall A",1000,42\n"Paywall B",980,57\n');
    const m = guessMapping(ga4[0]);
    expect(m).toEqual({ group: 0, visitors: 1, conversions: 2 });
    expect(aggregate(ga4, m)).toEqual([{ key: 'Paywall A', visitors: 1000, conversions: 42 }, { key: 'Paywall B', visitors: 980, conversions: 57 }]);
    const stripe = parseCSV('id;Amount;Status\nch_1;"1,200.00";paid\nch_2;12.00;paid\nch_3;12.00;paid');
    const ms = guessMapping(stripe[0]);
    expect(ms).toEqual({ group: null, visitors: 'manual', conversions: 'count' });
    expect(aggregate(stripe, ms)).toEqual([{ key: 'All rows', visitors: null, conversions: 3 }]);
  });
  it('computes Spearman rank correlation', () => {
    expect(spearman([1, 2, 3, 4], [10, 20, 30, 40])).toBeCloseTo(1);
    expect(spearman([1, 2, 3, 4], [40, 30, 20, 10])).toBeCloseTo(-1);
  });
});

describe('compare and test UI', () => {
  it('compare view shows score deltas and decisions unique to each version', () => {
    const a = newPaywall('saas-3tier');
    const b = { ...newPaywall('saas-3tier'), id: 'b2', name: 'Fewer fees', trust: { ...a.trust, testimonials: [] } };
    render(<CompareView items={[a, b]} initialA={a.id} onClose={() => {}} />);
    expect(screen.getByRole('columnheader', { name: 'B − A' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: /Only in A/ }).textContent).toMatch(/\(\d+\)/);
    expect(screen.getAllByTestId('paywall-preview').length).toBe(2);
  });
  it('runs a participant session end to end and records it', async () => {
    localStorage.clear();
    const a = newPaywall('saas-3tier'); const b = { ...newPaywall('saas-3tier'), id: 'b2', name: 'Version two' };
    render(<TestLab items={[a, b]} active={a} updateById={() => {}} flash={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Create study' }));
    fireEvent.click(screen.getByRole('button', { name: /Run a session/ }));
    fireEvent.click(screen.getByRole('button', { name: 'I agree, continue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const proto = screen.getByTestId('paywall-preview');
    fireEvent.click(within(proto).getByRole('button', { name: 'Start for free' }));
    await act(async () => { await new Promise((r) => setTimeout(r, 1000)); });
    const easy = screen.getByRole('group', { name: /how easy or difficult/ });
    fireEvent.click(within(easy).getByRole('radio', { name: '6' }));
    fireEvent.click(within(screen.getByRole('group', { name: /How confident/ })).getByRole('radio', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to results' }));
    expect(screen.getByText(/1 session\b/)).toBeTruthy();
    const saved = JSON.parse(localStorage.getItem('conversion-studio/studies/v1')!);
    expect(saved[0].sessions[0]).toMatchObject({ outcome: 'completed', plan: 'Starter', ease: 6, confidence: 7 });
  });
  it('live results: manual entry saves to the design', () => {
    const a = newPaywall('saas-3tier');
    let saved: Paywall | null = null;
    render(<TestLab items={[a]} active={a} updateById={(_, fn) => { saved = fn(a); }} flash={() => {}} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Live results' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add results' }));
    fireEvent.change(screen.getByLabelText('Visitors who saw this design'), { target: { value: '2000' } });
    fireEvent.change(screen.getByLabelText('Conversions'), { target: { value: '90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved!.measured).toMatchObject({ visitors: 2000, conversions: 90, metric: 'Purchases' });
  });
});
