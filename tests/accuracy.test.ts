import { describe, it, expect, afterEach } from 'vitest';
import { label, labelOf, ruleStats, kappa, wilson, importLabels, exportLabels, setReviewer, applyExclusions, ruleOf, readLabels } from '../src/accuracy/labels';
import { auditPage, setExcludedRules } from '../src/audit/engine';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import { SEEDS } from '../bench/seeds.mjs';
import m from './fixtures/audit/mobile.json';
import d from './fixtures/audit/desktop.json';

afterEach(() => { localStorage.clear(); setExcludedRules(new Set()); });
const L = (rule: string, cap: string, v: 'correct' | 'wrong' | 'unsure', who: string) => label({ rule, captureId: cap, url: 'https://x.test', title: rule, reviewer: who }, v);

describe('rule accuracy', () => {
  it('maps issue ids to rules', () => {
    expect(ruleOf('pw-Prices hidden')).toBe('pw');
    expect(ruleOf('a-lang')).toBe('a-lang');
    expect(ruleOf('cta-size')).toBe('cta-size');
  });
  it('gives the Wilson interval', () => {
    const [lo, hi] = wilson(18, 20);
    expect(lo).toBeCloseTo(0.699, 2); expect(hi).toBeCloseTo(0.972, 2);
  });
  it('needs 20 labelled occurrences, uses the majority per occurrence, and marks rules below 90%', () => {
    for (let i = 0; i < 19; i++) L('a-lang', `c${i}`, 'correct', 'Ana');
    expect(ruleStats()[0]).toMatchObject({ rule: 'a-lang', n: 19, status: 'unmeasured' });
    L('a-lang', 'c19', 'correct', 'Ana');
    expect(ruleStats()[0]).toMatchObject({ n: 20, precision: 1, status: 'verified' });
    for (let i = 0; i < 20; i++) L('t-contrast', `c${i}`, i < 16 ? 'correct' : 'wrong', 'Ana');
    L('t-contrast', 'c0', 'wrong', 'Ben');            // tie on c0: disputed, left out
    L('t-contrast', 'c1', 'unsure', 'Ben');           // majority still correct on c1
    const t = ruleStats().find((s) => s.rule === 't-contrast')!;
    expect(t).toMatchObject({ correct: 15, wrong: 4, disputed: 1, n: 19, status: 'unmeasured' });
    L('t-contrast', 'c20', 'wrong', 'Ana');
    expect(ruleStats().find((s) => s.rule === 't-contrast')).toMatchObject({ n: 20, status: 'below' });
    expect(labelOf('t-contrast', 'c20', 'Ana')).toBe('wrong');
    L('t-contrast', 'c20', null as never, 'Ana');
    expect(labelOf('t-contrast', 'c20', 'Ana')).toBeNull();
  });
  it('measures agreement between two reviewers with Cohen’s kappa', () => {
    const a = ['correct', 'correct', 'wrong', 'correct', 'wrong', 'unsure'] as const, b = ['correct', 'wrong', 'wrong', 'correct', 'wrong', 'correct'] as const;
    a.forEach((v, i) => L('r', `c${i}`, v, 'A')); b.forEach((v, i) => L('r', `c${i}`, v, 'B'));
    const k = kappa('A', 'B');
    expect(k.n).toBe(6); expect(k.agree).toBeCloseTo(4 / 6);
    expect(k.kappa).toBeCloseTo((4 / 6 - 5 / 12) / (1 - 5 / 12), 6); // po 4/6, pe 3/6·3/6 + 2/6·3/6 = 5/12
  });
  it('exports and merges another reviewer’s labels', () => {
    setReviewer('Ana'); label({ rule: 'a-alt', captureId: 'c1', url: '', title: '' }, 'correct');
    const file = exportLabels();
    localStorage.clear();
    setReviewer('Ben'); label({ rule: 'a-alt', captureId: 'c1', url: '', title: '' }, 'wrong');
    expect(importLabels(file)).toBe(1);
    expect(readLabels().map((l) => `${l.reviewer}:${l.verdict}`).sort()).toEqual(['Ana:correct', 'Ben:wrong']);
    expect(() => importLabels('{}')).toThrow(/no labels/);
  });
  it('keeps findings of rules below the bar out of scores, but still lists them', async () => {
    const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    const cap = await toCapture({ url: 'https://shop.test/', shots: [m, d].map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);
    const before = auditPage(cap);
    const victim = before.issues.find((i) => i.severity === 'major' || i.severity === 'critical')!;
    for (let i = 0; i < 20; i++) L(victim.id, `c${i}`, i < 10 ? 'correct' : 'wrong', 'Ana');
    applyExclusions();
    const after = auditPage(cap);
    const same = after.issues.find((i) => i.id === victim.id)!;
    expect(same.experimental).toBe(true);
    const cat = (a: typeof before) => a.scores.find((s) => s.id === victim.category)!.score!;
    expect(cat(after)).toBeGreaterThan(cat(before));
    expect(after.counts[victim.severity]).toBe(before.counts[victim.severity] - 1);
  });
  it('seeds a real problem for every benchmark rule', () => {
    const html = '<html lang="en"><head></head><body><label for="a">A</label><input id="a"><img src="x" alt="x"><input id="addon" type="checkbox"><button type="submit">Go</button><p>t</p></body></html>';
    for (const [name, s] of Object.entries(SEEDS)) expect(s.apply(html), name).not.toBe(html);
  });
});
