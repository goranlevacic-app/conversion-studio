import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, act, within } from '@testing-library/react';
import App from '../src/App';
import { checkAnswer, sentences, numbersIn } from '../src/ai/check';
import { pick, terms, projectEvidence, type EvidenceItem } from '../src/ai/evidence';
import { ask, messagesFor, precision, readAnswers, setFeedback, SYSTEM } from '../src/ai/assistant';
import { setEngineOverride, saveAiSettings, readAiSettings, setApiKey, apiKey, type Engine } from '../src/ai/engines';
import { addDecision, addDataset } from '../src/decisions/store';
import { addToAudit } from '../src/audit/pages';
import { DEFAULT_PROJECT } from '../src/project/store';
import { makeBackup } from '../src/lib/persist';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import m from './fixtures/audit/mobile.json';
import d from './fixtures/audit/desktop.json';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
afterEach(() => { cleanup(); localStorage.clear(); setEngineOverride(null); });
const ev = (id: string, text: string): EvidenceItem => ({ id, kind: id[0] as EvidenceItem['kind'], text, ref: id, weight: 1 });
const E = [ev('F1', 'Critical accessibility finding on Checkout: 1 control without a name. Recommendation: Give the pay button a label.'), ev('T1', 'Traffic data "GA4" (30 days): /checkout had 3,100 sessions, 12.4% of the file, 19.68% converted.'), ev('D1', 'Decision "Raise contrast", status accepted.')];

describe('citation check', () => {
  it('splits sentences without breaking decimals or trailing citations', () => {
    expect(sentences('Checkout converts 19.68% of sessions [T1]. The pay button has no name. [F1]\n- Fix it first [F1].')).toEqual(['Checkout converts 19.68% of sessions [T1].', 'The pay button has no name. [F1]', 'Fix it first [F1].']);
    expect(numbersIn('In 2026 it had 3,100 sessions and 12.4% [T1], see F1')).toEqual(['3100', '12.4']);
  });
  it('accepts cited claims whose numbers are in what they cite', () => {
    const c = checkAnswer('Checkout had 3,100 sessions, 19.68% of which converted [T1]. Its pay button has no accessible name [F1]. Fix that first [F1, D1].', E);
    expect(c.sentences.map((s) => s.status)).toEqual(['supported', 'supported', 'supported']);
    expect(c.verdict).toBe('ok');
  });
  it('flags uncited claims, unknown ids and numbers that aren’t in the evidence', () => {
    const c = checkAnswer('Checkout had 5,000 sessions [T1]. Mobile users abandon 70% of carts. The fix is in [F9]. The evidence doesn’t cover mobile drop-off. Fix the button [F1].', E);
    expect(c.sentences.map((s) => s.status)).toEqual(['number', 'uncited', 'wrong-id', 'meta', 'supported']);
    expect(c.claims).toBe(4); expect(c.supported).toBe(1);
    expect(c.verdict).toBe('rejected');
    expect(c.sentences[0].detail).toMatch(/5000 isn’t in T1/);
    expect(checkAnswer('Fix the button [F1]. Then raise contrast [D1]. Revenue will double.', E).verdict).toBe('partial');
  });
});

describe('evidence', () => {
  it('expands question words and prefers matching items within budget', () => {
    expect(terms('Why is checkout weak on mobile?')).toEqual(expect.arrayContaining(['checkout', 'payment', 'mobile', 'phone', '390']));
    const items = [...E, ...Array.from({ length: 60 }, (_, i) => ev(`F${i + 2}`, `Minor typography finding on About page number ${i}: spacing.`))];
    const p = pick(items, 'What is wrong with checkout?', 900);
    expect(p.map((x) => x.id)).toContain('T1');
    expect(p.map((x) => x.id)).toContain('F1');
    expect(p.reduce((n, x) => n + x.text.length + 8, 0)).toBeLessThanOrEqual(900);
  });
  it('builds ids for the project’s findings, pages, decisions and data', async () => {
    const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    await addToAudit([await toCapture({ url: 'https://shop.test/pricing', shots: [m, d].map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES)]);
    addDecision({ title: 'Raise contrast', findings: [] });
    addDataset({ name: 'GA4', mapping: '', skipped: 0, rows: [{ path: '/pricing', sessions: 1000, conversions: 30 }] });
    const items = await projectEvidence(DEFAULT_PROJECT);
    const kinds = new Set(items.map((i) => i.kind));
    expect([...kinds].sort()).toEqual(['D', 'F', 'P', 'T']);
    expect(items.find((i) => i.id === 'F1')!.finding).toBeTruthy();
    expect(items.find((i) => i.kind === 'T')!.text).toContain('/pricing had 1,000 sessions, 100.0% of the file, 3.00% converted');
  });
});

const scripted = (answer: string): Engine => ({ label: 'Scripted model', remote: false, async chat(msgs, o) { expect(msgs[0].content).toBe(SYSTEM); for (const w of answer.split(' ')) o.onToken?.(w + ' '); return answer; } });

describe('assistant', () => {
  it('sends only the picked evidence, checks the answer, records it, and measures precision', async () => {
    const msgs = messagesFor('What about checkout?', E);
    expect(msgs[1].content).toContain('[T1] Traffic data');
    const a = await ask(scripted('Checkout had 3,100 sessions [T1]. Its pay button has no name [F1]. Conversion will rise 40%.'), 'p', 'What about checkout?', { items: E });
    expect(a.check.verdict).toBe('partial');
    expect(readAnswers()).toHaveLength(1);
    setFeedback(a.id, 0, true); setFeedback(a.id, 1, false);
    expect(precision()).toMatchObject({ answers: 1, claims: 3, passed: 2, reviewed: 2, confirmed: 1, reviewedPrecision: 0.5 });
    const none = await ask(scripted('x'), 'p', 'Anything?', { items: [] });
    expect(none.answer).toMatch(/evidence doesn’t cover this/);
  });
  it('keeps API keys out of backups and only remembers them when asked', () => {
    setApiKey('sk-secret', false);
    expect(apiKey()).toBe('sk-secret');
    expect(localStorage.getItem('conversion-studio/cloud/ai-key')).toBeNull();
    setApiKey('sk-secret', true);
    saveAiSettings({ ...readAiSettings(), engine: 'remote' });
    expect(JSON.stringify(makeBackup())).not.toContain('sk-secret');
    expect(JSON.stringify(makeBackup())).toContain('conversion-studio/ai/v1');
    setApiKey('', false);
  });
  it('answers in the panel with citation links, and withholds an unsupported answer', async () => {
    addDecision({ title: 'Raise contrast on the pay button', findings: [] });
    setEngineOverride(scripted('The team accepted nothing yet; the decision "Raise contrast on the pay button" is proposed [D1].'));
    await act(async () => { render(<App />); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Ask/ })); });
    const dlg = await screen.findByRole('dialog', { name: /Ask the project/ }, { timeout: 8000 });
    await within(dlg).findByText(/pieces of evidence in this project/, undefined, { timeout: 8000 });
    await act(async () => { fireEvent.change(within(dlg).getByLabelText('Question'), { target: { value: 'Which decisions are open?' } }); });
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Ask' })); });
    expect(await within(dlg).findByText(/AI-written · Scripted model/)).toBeTruthy();
    expect(within(dlg).getByRole('button', { name: 'D1' })).toBeTruthy();
    expect(within(dlg).getByRole('button', { name: 'Citation supports this' })).toBeTruthy();

    setEngineOverride(scripted('Your conversion rate is 2.1% and mobile users leave at the price. Redesign the page.'));
    await act(async () => { fireEvent.change(within(dlg).getByLabelText('Question'), { target: { value: 'Why do people leave?' } }); });
    await act(async () => { fireEvent.click(within(dlg).getByRole('button', { name: 'Ask' })); });
    expect(await within(dlg).findByText(/wasn’t supported by the evidence/)).toBeTruthy();
    expect(within(dlg).queryByText(/Redesign the page/)).toBeNull();
  }, 20000);
});

import { draftHypothesis, rewordDraft, metricFor, audienceFor } from '../src/ai/hypothesis';
describe('hypothesis drafting', () => {
  const f = { key: 'k', source: { kind: 'audit' as const, refId: 'c', label: 'Checkout' }, rule: 'r', title: 'Main button is below the first screen on mobile 390', category: 'responsive', severity: 'major' as const, evidence: 'measured' as const, problem: 'On a 390 px phone the Pay button starts below the first screen. It is easy to miss.', recommendation: 'Move the order summary below the button on small screens. Keep the total visible.', urls: ['https://shop.test/checkout'] };
  it('drafts change, audience, metric and expected direction from the finding', () => {
    expect(metricFor([f])).toBe('completed purchases per visitor');
    expect(audienceFor([f])).toBe('Visitors on phones to /checkout');
    const d = draftHypothesis([f]);
    expect(d.change).toBe('Move the order summary below the button on small screens');
    expect(d.expected).toBe('Completed purchases per visitor rises, because on a 390 px phone the Pay button starts below the first screen');
    expect(d.notes[0]).toMatch(/No traffic data/);
  });
  it('uses the page’s traffic for the baseline, visitors per day and a detectable change', () => {
    const d = draftHypothesis([f], [{ id: 'd', name: 'GA4', importedAt: '', mapping: '', skipped: 0, days: 30, rows: [{ path: '/checkout', sessions: 30000, conversions: 9000 }] }]);
    expect(d.baseline).toBe(0.3); expect(d.dailyTraffic).toBe(1000);
    expect(d.mde).toBeGreaterThan(0.02); expect(d.mde).toBeLessThan(0.2);
  });
  it('accepts a model’s rewording only when it adds no numbers', async () => {
    const d = draftHypothesis([f]);
    const ok = await rewordDraft(scriptedJson({ change: 'Put the Pay button above the order summary on phones', audience: 'Phone visitors to checkout', metric: 'Completed purchases per visitor', expected: 'More purchases, because the button is visible without scrolling on a 390 px screen' }), [f], d);
    expect(ok.change).toMatch(/Pay button above/);
    await expect(rewordDraft(scriptedJson({ ...d, expected: 'Purchases rise by 25%' }), [f], d)).rejects.toThrow(/added numbers/);
    await expect(rewordDraft({ label: 'x', remote: false, chat: async () => 'Sure! Here you go.' }, [f], d)).rejects.toThrow(/expected format/);
  });
});
const scriptedJson = (o: object): Engine => ({ label: 'x', remote: false, chat: async () => `Here it is:\n${JSON.stringify(o)}` });
