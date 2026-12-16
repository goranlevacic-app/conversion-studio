import { describe, it, expect } from 'vitest';
import { contrast, adjustForContrast } from '../src/engine/color';
import { defaultCTA, mergeCTA } from '../src/engine/defaults';
import { evaluate, applyAllFixes, CRITICAL_CAP, DRAFT_CAP } from '../src/engine/scoring';
import { accessibilityChecks } from '../src/engine/accessibility';
import { analyzeCopy } from '../src/engine/copy';
import { BUILT_IN_PRESETS, fromPreset } from '../src/engine/presets';
import { sampleSize, compare, verdict, srm, normInv, normCdf, parseResultsCSV } from '../src/engine/stats';
import { conditionsMet, initialSession, stepDisplay, initialDisplay, dismiss } from '../src/engine/triggers';
import { generate, refine } from '../src/engine/generator';
import { htmlDocument, reactComponent, designTokens, svgPreview, cssFor, diffConfigs, evaluationReport, abPlan, devSpec, accessibilityReport, tailwindComponent } from '../src/engine/export';
import { defaultPlan } from '../src/lib/storage';
import { SOURCES } from '../src/data/sources';

describe('colour', () => {
  it('computes WCAG contrast', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });
  it('adjusts a colour to reach a target', () => {
    const c = adjustForContrast('#9ab', '#ffffff', 4.5);
    expect(contrast(c, '#ffffff')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('accessibility checks', () => {
  it('passes the default config on critical checks', () => {
    const fails = accessibilityChecks(defaultCTA()).filter((c) => c.status === 'fail');
    expect(fails).toEqual([]);
  });
  it('flags low contrast and fixes it in one click', () => {
    const c = mergeCTA(defaultCTA(), { visual: { bg: '#ffcc00', borderColor: '#ffcc00', fg: '#ffffff' } });
    const check = accessibilityChecks(c).find((x) => x.id === 'text-contrast')!;
    expect(check.status).toBe('fail');
    const fixed = check.finding!.fix!(c);
    expect(accessibilityChecks(fixed).find((x) => x.id === 'text-contrast')!.status).toBe('pass');
  });
  it('checks both gradient stops', () => {
    const c = mergeCTA(defaultCTA(), { visual: { bg: '#1f42b5', gradient: { enabled: true, to: '#c7d7ff', angle: 90 }, fg: '#ffffff' } });
    expect(accessibilityChecks(c).find((x) => x.id === 'text-contrast')!.status).toBe('fail');
  });
  it('flags targets under 24px (2.5.8)', () => {
    const c = mergeCTA(defaultCTA(), { visual: { height: 20, minTarget: 16, padY: 2, fontSize: 12 } });
    const t = accessibilityChecks(c).find((x) => x.id === 'target')!;
    expect(t.status).toBe('fail');
    expect(t.wcag).toContain('2.5.8');
  });
  it('flags aria-label that does not contain the visible label (2.5.3)', () => {
    const c = mergeCTA(defaultCTA(), { copy: { ariaLabel: 'Begin' } });
    expect(accessibilityChecks(c).find((x) => x.id === 'name')!.status).toBe('fail');
  });
  it('flags missing focus indicator', () => {
    const c = mergeCTA(defaultCTA(), { interaction: { focusVisible: false } });
    expect(accessibilityChecks(c).find((x) => x.id === 'focus')!.status).toBe('fail');
  });
});

describe('copy analysis', () => {
  it('detects generic labels', () => {
    expect(analyzeCopy(mergeCTA(defaultCTA(), { copy: { label: 'Submit' } })).generic).toBe(true);
    expect(analyzeCopy(defaultCTA()).generic).toBe(false);
  });
  it('detects confirmshaming in decline copy', () => {
    expect(analyzeCopy(mergeCTA(defaultCTA(), { copy: { dismissLabel: "No, I don't want to save money" } })).confirmshaming).toBe(true);
  });
  it('suggests purpose-appropriate alternatives', () => {
    const a = analyzeCopy(mergeCTA(defaultCTA(), { context: { purpose: 'booking' }, copy: { label: 'OK' } }));
    expect(a.alternatives.some((x) => /book|reserve|availability/i.test(x))).toBe(true);
  });
});

describe('scoring', () => {
  it('weights sum produces 0–100 overall', () => {
    const e = evaluate(defaultCTA());
    expect(e.overall).toBeGreaterThanOrEqual(0);
    expect(e.overall).toBeLessThanOrEqual(100);
    expect(e.categories).toHaveLength(8);
  });
  it('scores the default well and the anti-pattern demo poorly', () => {
    const draft = evaluate(defaultCTA());
    expect(draft.draft?.length).toBeGreaterThan(0);
    expect(draft.overall).toBeLessThanOrEqual(DRAFT_CAP);
    const good = evaluate(mergeCTA(defaultCTA(), { copy: { claimsConfirmed: true } })).overall;
    const bad = evaluate(fromPreset(BUILT_IN_PRESETS.find((p) => p.id === 'dark-pattern')!)).overall;
    expect(good).toBeGreaterThan(80);
    expect(bad).toBeLessThan(40);
  });
  it('caps overall when there is a critical accessibility issue', () => {
    const c = mergeCTA(defaultCTA(), { interaction: { focusVisible: false } });
    expect(evaluate(c).overall).toBeLessThanOrEqual(CRITICAL_CAP);
  });
  it('respects custom weights', () => {
    const c = mergeCTA(defaultCTA(), { copy: { label: 'Submit' } });
    const copyHeavy = evaluate(c, { hierarchy: 0, copy: 100, context: 0, accessibility: 0, placement: 0, interaction: 0, trigger: 0, trust: 0 });
    expect(copyHeavy.overall).toBe(copyHeavy.categories.find((x) => x.category === 'copy')!.score);
  });
  it('applying all fixes improves the anti-pattern demo', () => {
    const bad = fromPreset(BUILT_IN_PRESETS.find((p) => p.id === 'dark-pattern')!);
    const { config, applied } = applyAllFixes(bad);
    expect(applied.length).toBeGreaterThan(5);
    expect(evaluate(config).overall).toBeGreaterThan(evaluate(bad).overall + 25);
  });
  it('every finding cites only known sources', () => {
    const ids = new Set(SOURCES.map((s) => s.id));
    for (const p of BUILT_IN_PRESETS) for (const f of evaluate(fromPreset(p)).findings) for (const s of f.sources) expect(ids.has(s)).toBe(true);
  });
});

describe('statistics', () => {
  it('inverse normal is accurate', () => {
    expect(normInv(0.975)).toBeCloseTo(1.96, 2);
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3);
  });
  it('sample size matches reference (~39.5k/arm for 4% → 4.4%, 80% power)', () => {
    const s = sampleSize({ ...defaultPlan(), baseline: 0.04, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2 });
    expect(s.perVariant).toBeGreaterThan(38000);
    expect(s.perVariant).toBeLessThan(40500);
  });
  it('applies Bonferroni for >2 variants', () => {
    const two = sampleSize({ ...defaultPlan(), variants: 2 }).perVariant;
    const three = sampleSize({ ...defaultPlan(), variants: 3 }).perVariant;
    expect(three).toBeGreaterThan(two);
  });
  it('z-test detects a clear difference', () => {
    const r = compare({ name: 'A', visitors: 10000, conversions: 400 }, { name: 'B', visitors: 10000, conversions: 500 }, 0.05);
    expect(r.significant).toBe(true);
    expect(r.p).toBeLessThan(0.01);
  });
  it('never declares a winner when underpowered', () => {
    const v = verdict([{ name: 'A', visitors: 1000, conversions: 40 }, { name: 'B', visitors: 1000, conversions: 70 }], 0.05, 30000);
    expect(v.verdict.status).toBe('underpowered');
  });
  it('detects sample ratio mismatch', () => {
    expect(srm([{ name: 'A', visitors: 10000, conversions: 1 }, { name: 'B', visitors: 8000, conversions: 1 }]).mismatch).toBe(true);
    expect(srm([{ name: 'A', visitors: 10000, conversions: 1 }, { name: 'B', visitors: 10050, conversions: 1 }]).mismatch).toBe(false);
  });
  it('parses CSV results', () => {
    expect(parseResultsCSV('variant,visitors,conversions\nA,100,5\nB,110,9')).toEqual([{ name: 'A', visitors: 100, conversions: 5 }, { name: 'B', visitors: 110, conversions: 9 }]);
  });
});

describe('triggers', () => {
  it('combines conditions with AND / OR', () => {
    const t = { ...defaultCTA().trigger, rules: [{ id: '1', type: 'scroll-depth' as const, op: 'gte' as const, value: 50 }, { id: '2', type: 'time-on-page' as const, op: 'gte' as const, value: 10 }] };
    const s = { ...initialSession(), scrollDepth: 60, timeOnPageS: 5 };
    expect(conditionsMet({ ...t, combinator: 'AND' }, s)).toBe(false);
    expect(conditionsMet({ ...t, combinator: 'OR' }, s)).toBe(true);
  });
  it('honours delay, frequency cap and dismissal', () => {
    const t = { ...defaultCTA().trigger, delayMs: 2000, frequencyCap: 1, dismissible: true, dismissBehavior: 'snooze' as const, snoozeMs: 1000 };
    const s = initialSession();
    let d = stepDisplay(initialDisplay(), t, s, 0);
    expect(d.phase).toBe('pending');
    d = stepDisplay(d, t, s, 1);
    expect(d.phase).toBe('pending');
    d = stepDisplay(d, t, s, 2);
    expect(d.phase).toBe('visible');
    d = dismiss(d, t, 3);
    d = stepDisplay(d, t, s, 5);
    expect(['waiting', 'capped']).toContain(d.phase);
    d = stepDisplay(d, t, s, 6);
    expect(d.phase).toBe('capped');
  });
});

describe('generator', () => {
  it('parses the banking example', () => {
    const r = generate('Create a primary CTA for a mobile banking application targeting first-time users who want to open a personal bank account.');
    expect(r.config.context.purpose).toBe('account');
    expect(r.config.context.platform).toBe('native-mobile');
    expect(r.config.context.user.visitor).toBe('first-time');
    expect(r.config.visual.minTarget).toBeGreaterThanOrEqual(44);
    expect(accessibilityChecks(r.config).filter((c) => c.status === 'fail')).toEqual([]);
    expect(r.variants.length).toBeGreaterThan(0);
    expect(r.hypothesis).toMatch(/If we/);
  });
  it('refines with natural language', () => {
    const r = refine('make it green and pill shaped, label to "Book now"', defaultCTA());
    expect(r.config.visual.radius).toBe(999);
    expect(r.config.copy.label).toBe('Book now');
    expect(contrast(r.config.visual.fg, r.config.visual.bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('export', () => {
  const c = defaultCTA();
  it('produces complete HTML with all states', () => {
    const html = htmlDocument(c);
    expect(html).toContain('<!DOCTYPE html>');
    for (const s of [':focus-visible', ':active', 'aria-disabled', 'aria-busy', 'data-state="success"', 'prefers-reduced-motion']) expect(cssFor(c)).toContain(s);
    expect(html).toContain('aria-live="polite"');
  });
  it('produces React, Tailwind, tokens, SVG and reports', () => {
    expect(reactComponent(c)).toContain('export function CtaButton');
    expect(tailwindComponent(c)).toContain('focus-visible:outline');
    expect(JSON.parse(designTokens(c)).cta).toBeTruthy();
    expect(svgPreview(c)).toMatch(/^<svg/);
    expect(evaluationReport(c, evaluate(c))).toContain('not a conversion prediction');
    expect(abPlan([c, mergeCTA(c, { name: 'B', copy: { label: 'Try free' } })], defaultPlan())).toContain('copy.label');
    expect(devSpec(c)).toContain('Focus-visible');
    expect(accessibilityReport(c)).toContain('WCAG');
  });
  it('diffs configs', () => {
    const d = diffConfigs(c, mergeCTA(c, { visual: { radius: 2 } }));
    expect(d).toEqual([{ path: 'visual.radius', a: '10', b: '2' }]);
  });
});
