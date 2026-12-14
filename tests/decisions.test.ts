// Design Intelligence, phase 6: the decision engine judges the same element differently in different contexts,
// keeps guesses apart from facts, and never checks a label against a goal it only guessed.
import { describe, it, expect } from 'vitest';
import { inferContext, analyseDecisions, type Decision } from '../src/intel/decisions';
import type { Hierarchy, HElement } from '../src/intel/hierarchy';
import { unsupportedClaims } from '../src/components/intel/DecisionsView';

const el = (id: string, kind: HElement['kind'], label: string, prominence: number, extra: Partial<HElement> = {}): HElement => ({ el: id, kind, label, box: { x: 100, y: 200, w: 160, h: 48 }, aboveFold: true, measured: { area: 7680, gap: 0, fontSize: kind === 'heading' ? 48 : 16 }, factors: {} as never, prominence, tier: prominence >= 78 ? 1 : prominence >= 55 ? 2 : 3, ...extra });
const hier = (els: HElement[]): Hierarchy => ({ elements: els, order: [...els].sort((a, b) => b.prominence - a.prominence).map((e) => e.el), flags: [], passed: [], viewport: { w: 1440, h: 900 }, page: { w: 1440, h: 3000 }, model: {} as never });
const doc = (html: string) => { document.body.innerHTML = html; return document; };
const answer = (d: Decision | undefined, q: string) => d?.answers.find((a) => a.q === q);

describe('context', () => {
  it('infers a pricing page from the address and the prices, and says why', () => {
    const c = inferContext(doc('<h1>Plans</h1><p>Free $0 / month. Pro $12 / month. Business $24 per user. Enterprise: contact us.</p>'), 'https://example.com/pricing', hier([]));
    expect(c.pageType).toMatchObject({ value: 'pricing', source: 'inferred' });
    expect(c.pageType.evidence.join(' ')).toMatch(/address/);
  });
  it('uses what the person entered over any inference', () => {
    const c = inferContext(doc('<p>x</p>'), 'https://example.com/pricing', hier([]), { pageType: 'app', goal: 'task', objective: 'fewer support tickets' });
    expect(c.pageType).toMatchObject({ value: 'app', source: 'entered' });
    expect(c.objective).toMatchObject({ value: 'fewer support tickets', source: 'entered' });
  });
});

describe('decisions in context', () => {
  const page = () => hier([el('h', 'heading', 'Notes that think with you', 50), el('m', 'cta', 'Start free trial', 100), el('t', 'text', 'Some text', 40)]);
  it('a dominant main action fits a landing page and is a concern on an application screen', () => {
    doc('<h1>Notes</h1>');
    const landing = analyseDecisions(document, window, { h: page() }, 'https://x.com/', { pageType: 'landing' }).decisions.find((d) => d.role === 'main-action');
    const app = analyseDecisions(document, window, { h: page() }, 'https://x.com/', { pageType: 'app' }).decisions.find((d) => d.role === 'main-action');
    expect(answer(landing, 'prominence')?.verdict).toBe('fits');
    expect(answer(app, 'prominence')?.verdict).toBe('concern');
    expect(app?.recommendations.some((r) => r.id === 'main-dominant')).toBe(true);
  });
  it('doesn’t judge the label against a guessed goal, only an entered one', () => {
    doc('<h1>Notes</h1>');
    const h = hier([el('m', 'cta', 'Learn about pricing', 100)]);
    const guessed = analyseDecisions(document, window, { h }, 'https://x.com/', { pageType: 'landing' }).decisions.find((d) => d.role === 'main-action');
    expect(answer(guessed, 'goal')?.verdict).toBe('not evaluated');
    const entered = analyseDecisions(document, window, { h }, 'https://x.com/', { pageType: 'landing', goal: 'signup' }).decisions.find((d) => d.role === 'main-action');
    expect(answer(entered, 'goal')?.verdict).toBe('concern');
    expect(entered?.recommendations.find((r) => r.id === 'main-label')).toBeTruthy();
  });
  it('on a pricing page, repeated plan actions are one choice and a log-in link isn’t the main action', () => {
    doc('<h1>Plans</h1>');
    const h = hier([el('l', 'cta', 'Log in', 100), el('a', 'cta', 'Get started', 96), el('b', 'cta', 'Get started', 95), el('c', 'cta', 'Get started', 94), el('s', 'cta', 'Contact sales', 93)]);
    const r = analyseDecisions(document, window, { h }, 'https://x.com/pricing', { pageType: 'pricing' });
    const m = r.decisions.find((d) => d.role === 'main-action')!;
    expect(m.label).toBe('Get started');
    expect(answer(m, 'load')?.verdict).toBe('fits');
    expect(answer(m, 'load')?.text).toMatch(/appears 2 more times/);
    expect(r.decisions.filter((d) => d.role === 'secondary-action').map((d) => d.label).sort()).toEqual(['Contact sales', 'Log in']);
  });
  it('labels every answer and lowers confidence when the page type is only a guess', () => {
    doc('<p>nothing to go on</p>');
    const r = analyseDecisions(document, window, { h: hier([el('m', 'cta', 'Go', 50, { aboveFold: false, box: { x: 0, y: 1800, w: 80, h: 40 } })]) }, 'file:///x.html');
    expect(r.context.pageType.confidence).toBe('low');
    const m = r.decisions.find((d) => d.role === 'main-action')!;
    for (const a of m.answers) expect(['measured', 'inferred', 'predicted']).toContain(a.basis);
    const rec = m.recommendations.find((x) => x.id === 'main-prominence')!;
    expect(rec.confidence.level).toBe('Medium');
    expect(rec.confidence.why).toMatch(/only a guess/);
    expect(rec.impact).not.toMatch(/\d/); // a direction, never a number
  });
});

describe('AI answers', () => {
  it('points out figures the evidence doesn’t contain', () => {
    expect(unsupportedClaims('This will triple conversions and add 25% more sign-ups; the button is 48px high.', 'size 160×48px')).toEqual(['triple', '25%']);
  });
});
