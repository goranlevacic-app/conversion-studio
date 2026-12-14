// Design Intelligence, phase 4: the type scale fit and proposal, and colour tokens. The analyses themselves need
// a laid-out page, so they are tested in e2e (scenario `intel`) and on real pages (bench/hierarchy.mjs).
import { describe, it, expect } from 'vitest';
import { fitScale, proposeScale, onStep } from '../src/intel/typography';
import { colourTokens, tokensToCss, tokensToJson, type Colour, type ColourGroup } from '../src/intel/colour';
import { designQuality, QUALITY_MAP } from '../src/intel/quality';
import type { PageAudit } from '../src/audit/engine';

describe('type scale', () => {
  it('finds the ratio a scale was built with', () => {
    const sizes = [16, 20, 25, 31.25, 39].map((x) => Math.round(x)); // major third from 16
    expect(fitScale(16, sizes)).toMatchObject({ ratio: 1.25, fit: 1 });
  });
  it('doesn’t let a small ratio explain any set of sizes', () => {
    expect(onStep(18, 16, 1.125)).toBe(true); // one step up
    expect(onStep(17, 16, 1.125)).toBe(false); // half a step: not on the scale
    expect(fitScale(16, [13, 15, 17, 21, 26, 30, 35]).fit).toBeLessThan(0.7);
  });
  it('prefers the larger ratio when two explain about as much', () => {
    expect(fitScale(16, [16, 24, 36]).ratio).toBe(1.5);
  });
  it('proposes whole-pixel steps around the body that cover the sizes in use', () => {
    const p = proposeScale(16, 1.25, [12, 16, 20, 40]);
    expect(p.find((s) => s.step === 0)!.px).toBe(16);
    expect(p[0].px).toBeLessThanOrEqual(12);
    expect(p[p.length - 1].px).toBeGreaterThanOrEqual(39);
    expect(p.every((s) => Number.isInteger(s.px))).toBe(true);
  });
});

const g = (id: number, hex: string, role: ColourGroup['role'], extra: Partial<ColourGroup> = {}): ColourGroup => ({ id, hex, rgb: [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)], members: [{ hex, uses: 1 }], area: 0.1, text: 0.1, border: 0, ctaFills: 0, links: 0, role, roleWhy: '', judged: false, ...extra });

describe('colour tokens', () => {
  const c = { groups: [g(0, '#ffffff', 'neutral', { area: 0.8 }), g(1, '#111111', 'neutral', { members: [{ hex: '#111111', uses: 5 }, { hex: '#141414', uses: 1 }] }), g(2, '#2563eb', 'primary', { ctaFills: 3 }), g(3, '#dc2626', 'danger', { area: 0.001, judged: true })] } as unknown as Colour;
  it('names tokens by role, primary first, neutrals dark to light, and keeps the colours as used', () => {
    const t = colourTokens(c);
    expect(t.map((x) => x.name)).toEqual(['primary', 'danger', 'neutral-800', 'neutral-50']);
    expect(t[0].value).toBe('#2563eb');
    expect(t.find((x) => x.name === 'neutral-800')!.merges).toEqual(['#141414']);
  });
  it('exports Design Tokens JSON and CSS variables', () => {
    const t = colourTokens(c);
    expect(JSON.parse(tokensToJson(t)).color.primary).toMatchObject({ $type: 'color', $value: '#2563eb' });
    expect(tokensToCss(t)).toContain('--color-primary: #2563eb;');
  });
});

describe('design quality with typography and colour', () => {
  it('maps every typography and colour check, and scores them', () => {
    for (const id of ['tp-scale', 'tp-families', 'tp-weights', 'tp-leading', 'tp-measure', 'tp-centred', 'tp-headings', 'tp-caps', 'cl-cta', 'cl-cta-contrast', 'cl-accent', 'cl-links', 'cl-palette', 'cl-near', 'cl-states']) expect(QUALITY_MAP[id]?.length).toBeGreaterThan(0);
    const a = { issues: [], passes: [] } as unknown as PageAudit;
    const q = designQuality(a, null, null, { flags: [{ id: 'tp-measure', severity: 'minor', measured: false, title: 'Long lines' }], passed: ['tp-scale', 'tp-weights'] } as never, { flags: [{ id: 'cl-cta-contrast', severity: 'major', measured: true, title: 'Low' }], passed: ['cl-near', 'cl-palette'] } as never);
    expect(q.scores.find((s) => s.id === 'typography')!.score).not.toBeNull();
    expect(q.scores.find((s) => s.id === 'colour')!.score).not.toBeNull();
  });
});
