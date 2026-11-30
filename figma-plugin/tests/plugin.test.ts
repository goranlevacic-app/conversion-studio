import { describe, it, expect } from 'vitest';
import { extractAnswers } from '../src/extract';
import { codeConnectFor } from '../src/codeconnect';

// ---- Figma plugin logic with mock nodes
type Mock = { type: string; name: string; characters?: string; fontSize?: number; children?: Mock[]; parent?: Mock | null; width: number; height: number; x: number; y: number; visible: boolean; strokeWeight?: number; absoluteTransform: number[][]; findAll?: (f: (n: Mock) => boolean) => Mock[] };
function node(type: string, name: string, opts: Partial<Mock> = {}, children: Mock[] = []): Mock {
  const n: Mock = { type, name, width: 300, height: 400, x: 0, y: 0, visible: true, absoluteTransform: [[1, 0, opts.x ?? 0], [0, 1, opts.y ?? 0]], ...opts, children };
  children.forEach((c) => (c.parent = n));
  n.findAll = (f) => { const out: Mock[] = []; const walk = (m: Mock) => { for (const c of m.children ?? []) { if (f(c)) out.push(c); walk(c); } }; walk(n); return out; };
  return n;
}
const txt = (s: string, size = 14, y = 0) => node('TEXT', s, { characters: s, fontSize: size, y, height: 20 });

describe('figma plugin: score selection', () => {
  it('pre-fills answers from a pricing frame', () => {
    const card = (name: string, price: string, extra: Mock[] = [], strokeWeight = 1, x = 0) => node('FRAME', `Plan ${name}`, { x, strokeWeight, height: 380 }, [txt(name, 18, 0), txt(price, 34, 30), ...extra, txt('Feature A', 14, 100), txt('Feature B', 14, 120), node('FRAME', 'Button', { height: 48 }, [txt(price === 'Free' ? 'Start free' : 'Start 14-day free trial', 16)])]);
    const frame = node('FRAME', 'Pricing page', { width: 1440, height: 1200 }, [
      txt('Plans for every team', 40), txt('Monthly', 14), txt('Annual · save 17%', 14),
      node('FRAME', 'Plans', { height: 420 }, [card('Starter', 'Free', [], 1, 0), card('Team', '€12', [txt('Most popular', 12, -10), txt('14-day free trial', 13, 70)], 2, 320), card('Business', '€27', [], 1, 640)]),
      txt('After your trial, €144 per year, renewing until you cancel. Cancel anytime in Settings.', 12), txt('Apple Pay', 14), txt('PayPal', 14), txt('“This saved us hours every week, honestly.”', 15),
    ]);
    const { answers: a, facts } = extractAnswers(frame as unknown as SceneNode);
    expect(a.plans).toBe('Starter: Free, Team: 12, Business: 27');
    expect(a.recommended).toBe(1);
    expect(a.billing).toBe('both');
    expect(a.savingsShown).toBe(true);
    expect(a.trialDays).toBe(14);
    expect(a.renewalTermsVisible).toBe(true);
    expect(a.cancelAnytimeClaim).toBe(true);
    expect(a.testimonials).toBe('unverified');
    expect(a.payments).toEqual(expect.arrayContaining(['paypal', 'apple-pay']));
    expect(a.currency).toBe('€');
    expect(a.headline).toBe('Plans for every team');
    expect(facts.join(' ')).toMatch(/3 plan\(s\)/);
  });
  it('generates a Code Connect mapping from a component set', () => {
    const set = { type: 'COMPONENT_SET', name: 'Plan card', id: '12:34', parent: null, componentPropertyDefinitions: { 'Name#1:0': { type: 'TEXT' }, 'Show badge#1:1': { type: 'BOOLEAN' }, Recommended: { type: 'VARIANT', variantOptions: ['Yes', 'No'] } } };
    const r = codeConnectFor(set as unknown as SceneNode, 'https://www.figma.com/design/AbC123/My-file', '@/components/PlanCard') as { filename: string; code: string };
    expect(r.filename).toBe('PlanCard.figma.tsx');
    expect(r.code).toContain("figma.connect(PlanCard, 'https://www.figma.com/design/AbC123/My-file?node-id=12-34'");
    expect(r.code).toContain("name: figma.string('Name')");
    expect(r.code).toContain("showBadge: figma.boolean('Show badge')");
    expect(r.code).toContain("'Yes': 'yes'");
    expect('error' in codeConnectFor(set as unknown as SceneNode, 'not a url', '')).toBe(true);
  });
});

