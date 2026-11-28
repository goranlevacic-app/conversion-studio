import { describe, it, expect } from 'vitest';
import { median, geoMeanCI, medianCI, wilson, mannWhitney, fisherExact, tInv, timeSummary } from '../src/behavior/bstats';
import { sessionMetrics, aggregate, activeBetween } from '../src/behavior/metrics';
import { deriveFactors, friction, resolveFactors, FACTORS, DEFAULT_DIM_WEIGHTS } from '../src/behavior/factors';
import { principles, fittsID, hickH } from '../src/behavior/principles';
import { WHAT_IFS, compareFactors } from '../src/behavior/whatif';
import { behaviorRecommendations, applyRec } from '../src/behavior/recommend';
import { latinRow, assign, newStudy, purgeExpired } from '../src/behavior/study';
import { sessionsCSV, behaviorVerdict, compareVariants, behaviorReport } from '../src/behavior/report';
import type { Session, BEvent } from '../src/behavior/types';
import { defaultCTA, mergeCTA } from '../src/engine/defaults';
import { BUILT_IN_PRESETS, fromPreset } from '../src/engine/presets';
import { SOURCES } from '../src/data/sources';

// Test fixture builder (synthetic events for unit tests only — never shown in the app).
function session(variantId: string, ev: [number, BEvent['type'], Partial<BEvent>?][], outcome: Session['outcome'] = 'completed', participant = 'P-TEST'): Session {
  return { id: Math.random().toString(36), studyId: 's', participant, variantId, variantName: variantId, order: 0, startedAt: Date.now(), durationMs: ev[ev.length - 1][0], hiddenMs: 0, outcome,
    events: ev.map(([t, type, x]) => ({ t, type, ...x })), ctaRect: { x: 0, y: 0, w: 100, h: 48 }, stage: { w: 400, h: 800 }, device: { input: 'mouse', coarse: false, viewportW: 1280, viewportH: 800 }, flags: [] };
}

describe('behavioural statistics', () => {
  it('t quantile approximates tables', () => {
    expect(tInv(0.975, 10)).toBeCloseTo(2.228, 2);
    expect(tInv(0.975, 30)).toBeCloseTo(2.042, 2);
  });
  it('geometric mean and CI', () => {
    const g = geoMeanCI([1000, 2000, 4000]);
    expect(g.est).toBeCloseTo(2000, 0);
    expect(g.lo).toBeLessThan(2000);
    expect(g.hi).toBeGreaterThan(2000);
  });
  it('uses geometric mean below n=25 and median above', () => {
    expect(timeSummary([1, 2, 3]).method).toContain('geometric');
    expect(timeSummary(Array.from({ length: 30 }, (_, i) => i + 1)).method).toContain('median');
  });
  it('bootstrap median CI brackets the median and is deterministic', () => {
    const a = Array.from({ length: 40 }, (_, i) => 1000 + i * 37);
    const c1 = medianCI(a), c2 = medianCI(a);
    expect(c1.lo).toBeLessThanOrEqual(median(a));
    expect(c1.hi).toBeGreaterThanOrEqual(median(a));
    expect(c1).toEqual(c2);
  });
  it('Wilson interval', () => {
    const w = wilson(8, 10);
    expect(w.lo).toBeCloseTo(0.49, 2);
    expect(w.hi).toBeCloseTo(0.943, 2);
  });
  it('Mann–Whitney detects shifted samples, not identical ones', () => {
    const a = Array.from({ length: 20 }, (_, i) => 1000 + i * 10);
    expect(mannWhitney(a, a.map((x) => x + 500)).p).toBeLessThan(0.001);
    expect(mannWhitney(a, a).p).toBeGreaterThan(0.9);
  });
  it('Fisher exact matches the reference value', () => {
    // Classic tea-tasting table [[3,1],[1,3]] → two-sided p = 0.4857
    expect(fisherExact(3, 1, 1, 3)).toBeCloseTo(0.4857, 3);
  });
});

describe('session metrics', () => {
  const s = session('A', [[0, 'task-start'], [400, 'cta-visible'], [1200, 'cta-approach'], [1500, 'cta-enter'], [1800, 'cta-leave'], [2600, 'idle', { d: 2100 }], [3000, 'cta-enter'], [3100, 'cta-down'], [3180, 'cta-activate'], [3300, 'cta-repeat'], [5200, 'validation-error'], [9000, 'complete']]);
  const m = sessionMetrics(s);
  it('computes timings relative to exposure', () => {
    expect(m.timeToVisible).toBe(400);
    expect(m.timeToHover).toBe(1100);
    expect(m.timeToActivate).toBe(2780);
    expect(m.interactionDuration).toBe(80);
    expect(m.timeToComplete).toBe(5820);
  });
  it('counts hesitation proxies and errors', () => {
    expect(m.hesitationMs).toBe(2100);
    expect(m.hesitationEpisodes).toBe(2);
    expect(m.errors.repeat).toBe(1);
    expect(m.errors.validation).toBe(1);
    expect(m.errors.total).toBe(2);
  });
  it('excludes hidden-tab time', () => {
    const ev: BEvent[] = [{ t: 0, type: 'task-start' }, { t: 1000, type: 'tab-hidden' }, { t: 6000, type: 'tab-visible' }, { t: 7000, type: 'cta-activate' }];
    expect(activeBetween(ev, 0, 7000)).toBe(2000);
  });
  it('aggregates rates', () => {
    const a = aggregate([s, session('A', [[0, 'task-start'], [300, 'cta-visible'], [8000, 'abandon']], 'abandoned')]);
    expect(a.n).toBe(2);
    expect(a.completion.est).toBe(0.5);
    expect(a.abandonment.est).toBe(0.5);
    expect(a.funnel).toEqual({ exposed: 2, hovered: 1, activated: 1, completed: 1 });
  });
});

describe('decision factors & friction index', () => {
  it('derives every factor from a CTA', () => {
    const f = deriveFactors(defaultCTA());
    for (const def of FACTORS) expect(f[def.id]).not.toBeUndefined();
  });
  it('DFI is 0–100 and higher for the anti-pattern demo', () => {
    const good = friction(deriveFactors(defaultCTA())).dfi;
    const bad = friction(deriveFactors(fromPreset(BUILT_IN_PRESETS.find((p) => p.id === 'dark-pattern')!))).dfi;
    expect(good).toBeGreaterThanOrEqual(0);
    expect(bad).toBeLessThanOrEqual(100);
    expect(bad).toBeGreaterThan(good + 10);
  });
  it('overrides take precedence and weights matter', () => {
    const c = defaultCTA();
    expect(resolveFactors(c, { size: 20 }).size).toBe(20);
    const f = deriveFactors(c);
    const onlyA11y = friction(f, { ...Object.fromEntries(Object.keys(DEFAULT_DIM_WEIGHTS).map((k) => [k, 0])), accessibility: 1 } as any);
    expect(onlyA11y.dfi).toBe(onlyA11y.dims.accessibility.score);
  });
  it('what-if compares and labels changes', () => {
    const f = deriveFactors(mergeCTA(defaultCTA(), { visual: { height: 30, minTarget: 24, padY: 4 } }));
    const cmp = compareFactors(f, WHAT_IFS.find((w) => w.id === 'bigger')!.patch(f));
    expect(cmp.dims.find((d) => d.dim === 'interaction')!.change).toBe('improved');
    expect(cmp.factors.map((x) => x.id)).toContain('size');
  });
});

describe('principles', () => {
  it('computes Fitts ID and Hick bits correctly', () => {
    expect(fittsID(300, 50)).toBeCloseTo(Math.log2(7), 5);
    expect(hickH(3)).toBe(2);
    const c = defaultCTA();
    const f = deriveFactors(c);
    const ps = principles(c, f, friction(f));
    expect(ps.map((p) => p.id)).toEqual(['fitts', 'hick', 'clt', 'sdt', 'fogg', 'choice', 'fluency', 'recognition', 'progressive', 'trust']);
    for (const p of ps) { expect(p.limitations.length).toBeGreaterThan(40); expect(p.sources.every((s) => SOURCES.some((x) => x.id === s))).toBe(true); }
  });
  it('uses personal calibration when available', () => {
    const c = defaultCTA(); const f = deriveFactors(c);
    expect(principles(c, f, friction(f), { a: 200, b: 150, r2: 0.8, n: 24, device: 'mouse' })[0].value).toContain('ms');
  });
});

describe('recommendations', () => {
  it('produce complete, sourced recommendations with previews', () => {
    const c = fromPreset(BUILT_IN_PRESETS.find((p) => p.id === 'dark-pattern')!);
    const f = deriveFactors(c);
    const recs = behaviorRecommendations(c, f, friction(f));
    expect(recs.length).toBeGreaterThan(4);
    for (const r of recs) {
      expect(r.problem && r.improvement && r.benefit && r.tradeoffs).toBeTruthy();
      expect(r.evidence.length).toBeGreaterThan(0);
      expect(r.sources.every((s) => SOURCES.some((x) => x.id === s))).toBe(true);
    }
    const a11y = recs.find((r) => r.id === 'a11y')!;
    expect(applyRec(c, a11y).visual.minTarget).toBeGreaterThanOrEqual(24);
  });
});

describe('study management', () => {
  it('balanced Latin square puts each condition in each position equally', () => {
    for (const n of [2, 3, 4]) {
      const rows = Array.from({ length: n * 2 }, (_, i) => latinRow(n, i));
      for (const r of rows) expect([...r].sort()).toEqual([...Array(n).keys()]);
      for (let pos = 0; pos < n; pos++) {
        const counts = Array(n).fill(0);
        rows.forEach((r) => counts[r[pos]]++);
        expect(new Set(counts).size).toBe(1);
      }
    }
  });
  it('between-subject assignment keeps arms balanced', () => {
    const st = newStudy(['A', 'B']);
    const sessions: Session[] = [];
    for (let i = 0; i < 10; i++) { const [v] = assign(st, sessions); sessions.push({ ...session(v, [[0, 'task-start'], [10, 'complete']]), studyId: st.id, participant: 'P' + i }); }
    expect(sessions.filter((s) => s.variantId === 'A').length).toBe(5);
  });
  it('purges sessions past retention', () => {
    const st = newStudy(['A']); st.retentionDays = 1;
    const old = { ...session('A', [[0, 'task-start']]), studyId: st.id, startedAt: Date.now() - 2 * 86400000 };
    expect(purgeExpired([old], [st])).toEqual([]);
  });
});

describe('behavioural A/B verdict & reports', () => {
  const A = defaultCTA(); A.id = 'A'; A.name = 'A';
  const B = mergeCTA(A, { name: 'B', copy: { label: 'Try it free' } }); B.id = 'B';
  const mk = (v: string, n: number, completed: number, t: number) => Array.from({ length: n }, (_, i) => session(v, [[0, 'task-start'], [100, 'cta-visible'], [100 + t + i * 10, 'cta-activate'], [5000, i < completed ? 'complete' : 'abandon']], i < completed ? 'completed' : 'abandoned', `${v}${i}`));
  it('refuses to call a winner with too little data', () => {
    expect(behaviorVerdict(compareVariants([A, B], [...mk('A', 5, 2, 2000), ...mk('B', 5, 5, 800)])).status).toBe('insufficient');
  });
  it('never declares a winner on speed alone', () => {
    const v = behaviorVerdict(compareVariants([A, B], [...mk('A', 25, 20, 3000), ...mk('B', 25, 20, 900)]));
    expect(v.status).toBe('faster-only');
  });
  it('declares better only on significantly higher completion', () => {
    expect(behaviorVerdict(compareVariants([A, B], [...mk('A', 30, 12, 2000), ...mk('B', 30, 27, 2000)])).status).toBe('better');
  });
  it('exports CSV with formula-injection protection and a full report', () => {
    const s = mk('A', 1, 1, 500)[0];
    s.survey = { hesitation: '=HYPERLINK("x")' };
    expect(sessionsCSV([s])).toContain(`"'=HYPERLINK(""x"")"`);
    const md = behaviorReport({ study: newStudy(['A', 'B']), variants: [A, B], sessions: [...mk('A', 3, 2, 900), ...mk('B', 3, 3, 700)], overrides: {}, weights: DEFAULT_DIM_WEIGHTS });
    for (const h of ['Behavioural results (measured)', 'Decision Friction Index', 'Principles applied', 'Methodology & limitations', 'References']) expect(md).toContain(h);
  });
  it('report shows an empty state without data', () => {
    expect(behaviorReport({ study: null, variants: [A], sessions: [], overrides: {}, weights: DEFAULT_DIM_WEIGHTS })).toContain('No participant sessions recorded yet');
  });
});
