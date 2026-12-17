import { describe, it, expect } from 'vitest';
import { hex, studioFor, ctaProjectFrom } from '../src/audit/studioLink';
import type { Issue, PageAudit } from '../src/audit/engine';
import type { Capture } from '../src/live/capture';

const issue = (id: string, category: Issue['category'] = 'conversion') => ({ id, category, devices: ['d1440'], boxes: { d1440: [{ x: 100, y: 200, w: 160, h: 44 }] } } as unknown as Issue);
const cap = { mode: 'url', shots: [{ device: 'd1440', facts: { cards: [], buttons: [{ label: 'Sign in', x: 900, y: 10, w: 80, h: 30 }, { label: 'Start free trial', x: 110, y: 205, w: 150, h: 40, bg: 'rgb(15, 118, 110)', color: 'rgb(255, 255, 255)', size: 15, filled: true }] } }] } as unknown as Capture;
const audit = (specialised = false) => ({ specialised: specialised ? { kind: 'paywall', score: 70, summary: '' } : undefined } as unknown as PageAudit);

describe('findings open the studios', () => {
  it('opens the button a CTA finding is about, with its captured style', () => {
    const t = studioFor(issue('cta-contrast'), cap, audit());
    expect(t).toMatchObject({ kind: 'cta', device: 'd1440', button: { label: 'Start free trial' } });
    const p = ctaProjectFrom((t as unknown as { button: Parameters<typeof ctaProjectFrom>[0] }).button, 'Home', 'Main button contrast');
    const v = p.variants[0];
    expect([v.copy.label, v.visual.bg, v.visual.fg, v.visual.width, v.visual.height, v.visual.fontSize]).toEqual(['Start free trial', '#0f766e', '#ffffff', 150, 40, 15]);
    expect(p.fromAudit).toMatch(/context, states and triggers are CTA Studio defaults/);
  });
  it('has nothing to open when there is no button, and opens Paywall Studio for pricing findings', () => {
    expect(studioFor(issue('cta-none'), cap, audit())).toBeNull();
    const off = { ...issue('cta-fold'), boxes: { d1440: [{ x: 0, y: 2000, w: 10, h: 10 }] } } as unknown as Issue;
    expect(studioFor(off, cap, audit())).toMatchObject({ button: { label: 'Start free trial' } });
    expect(studioFor(issue('p-recommend'), cap, audit(true))).toEqual({ kind: 'paywall' });
    expect(studioFor(issue('a-lang', 'accessibility'), cap, audit(true))).toBeNull();
  });
  it('reads colours as hex, ignoring transparent ones', () => {
    expect(hex('#ABC')).toBe('#aabbcc');
    expect(hex('rgba(0, 0, 0, 0)')).toBeUndefined();
    expect(hex('rgb(255 0 10)')).toBe('#ff000a');
  });
});
