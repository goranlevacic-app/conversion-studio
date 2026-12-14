// Design Intelligence, phase 5: radius consolidation and the extracted design system. Detection itself needs a
// laid-out page: e2e scenario `intel` and the real-page bench (bench/hierarchy.mjs) cover it.
import { describe, it, expect } from 'vitest';
import { consolidateRadii, buildDesignSystem, systemTokensJson, systemCss } from '../src/intel/designSystem';
import type { Components, Variant } from '../src/intel/components';
import type { Colour } from '../src/intel/colour';
import { designQuality, QUALITY_MAP } from '../src/intel/quality';
import type { PageAudit } from '../src/audit/engine';

const v = (id: string, over: Partial<Variant['sig']> = {}, extra: Partial<Variant> = {}): Variant => ({ id, type: 'button', count: 3, els: [], sample: id, mergeInto: null, diff: null, hover: true, focus: false, disabled: false,
  sig: { bg: '#2563eb', fg: '#ffffff', border: null, radius: 8, padX: 16, padY: 8, height: 40, fontSize: 16, weight: 600, shadow: false, ...over }, ...extra });

describe('corner radii', () => {
  it('keeps up to three steps plus none and pill, merging the closest values', () => {
    const r = consolidateRadii([{ px: 0, uses: 2 }, { px: 2, uses: 1 }, { px: 4, uses: 9 }, { px: 6, uses: 1 }, { px: 12, uses: 5 }, { px: 16, uses: 2 }, { px: 999, uses: 4 }]);
    expect(r.map((x) => x.name)).toEqual(['none', 'sm', 'md', 'lg', 'pill']);
    expect(r.find((x) => x.name === 'sm')!.px).toBe(4); // the most used of 2, 4, 6
    expect(r.find((x) => x.name === 'sm')!.from).toEqual([2, 4, 6]);
  });
});

describe('extracted design system', () => {
  const colour = { groups: [
    { id: 0, hex: '#2563eb', rgb: [37, 99, 235], members: [{ hex: '#2563eb', uses: 9 }], area: 0.05, text: 0.01, border: 0, ctaFills: 3, links: 0, role: 'primary', roleWhy: '', judged: false },
    { id: 1, hex: '#ffffff', rgb: [255, 255, 255], members: [{ hex: '#ffffff', uses: 9 }], area: 0.9, text: 0.05, border: 0, ctaFills: 0, links: 0, role: 'neutral', roleWhy: '', judged: false },
  ] } as unknown as Colour;
  const comps = { variants: [v('a'), v('b', { bg: null, border: '1px #2563eb', fg: '#2563eb' }), v('c', { radius: 9 }, { mergeInto: 'button-0', count: 1 })], radii: [{ px: 8, uses: 6 }, { px: 9, uses: 1 }] } as unknown as Components;
  it('names button styles from their colour and references tokens', () => {
    const ds = buildDesignSystem({ k: colour, p: comps });
    expect(ds.components.map((c) => c.name)).toEqual(['primary', 'outline']); // the near-duplicate is merged
    expect(ds.components[0].tokens.background).toBe('{color.primary}');
    expect(ds.components[0].tokens.radius).toBe('{radius.md}');
    expect(ds.components[1].tokens.border).toBe('1px solid {color.primary}');
  });
  it('applies edits and exports DTCG JSON and CSS', () => {
    const ds = buildDesignSystem({ k: colour, p: comps }, { radius: { md: 10 }, colours: { primary: '#ff0000' }, spaceBase: 8 });
    const j = JSON.parse(systemTokensJson(ds));
    expect(j.radius.md).toMatchObject({ $type: 'dimension', $value: '10px' });
    expect(j.color.primary.$value).toBe('#ff0000');
    expect(j.component.button.primary.background.$value).toBe('{color.primary}');
    expect(ds.spacing.base).toBe(8);
    expect(systemCss(ds)).toContain('background: var(--color-primary);');
  });
});

describe('design quality with components', () => {
  it('maps every component check and scores the category', () => {
    for (const id of ['cp-duplicates', 'cp-variants', 'cp-radius', 'cp-padding', 'cp-focus', 'cp-names', 'cp-targets', 'cp-complexity']) expect(QUALITY_MAP[id]?.length).toBeGreaterThan(0);
    const q = designQuality({ issues: [], passes: [] } as unknown as PageAudit, null, null, null, null, { flags: [{ id: 'cp-focus', severity: 'major', measured: true, title: 'No focus' }], passed: ['cp-radius', 'cp-names'] } as never);
    expect(q.scores.find((s) => s.id === 'components')!.score).not.toBeNull();
  });
});
