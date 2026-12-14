// The design tokens meet WCAG 2.2 AA in both themes, and src/theme.css is generated from them.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { resolve, roles, themeCss, statusPalettes } from '../design/tokens.mjs';

const rgb = (s: string) => s.split(' ').map(Number);
const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
const ratio = (a: string, b: string) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const role = (k: keyof typeof roles, t: 'light' | 'dark') => resolve(roles[k][t === 'light' ? 0 : 1], t);
const SURFACES = ['background', 'card', 'card-2', 'popover', 'muted'] as const;

describe.each(['light', 'dark'] as const)('%s theme', (t) => {
  it.each(['foreground', 'muted-foreground', 'subtle-foreground', 'primary-text', 'destructive-text', 'success-text', 'warning-text', 'serious-text', 'info-text'] as const)('%s text reads at 4.5:1 on every surface', (fg) => {
    for (const bg of SURFACES) expect(ratio(role(fg, t), role(bg, t)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });
  it('status text reads on its own tint (alerts and badges)', () => {
    for (const [name, hue] of Object.entries(statusPalettes)) for (const step of ['50', '100']) expect(ratio(role(`${name === 'danger' ? 'destructive' : name}-text` as keyof typeof roles, t), resolve(`${hue}-${step}`, t)), `${name} on ${hue}-${step}`).toBeGreaterThanOrEqual(4.5);
    for (const step of ['50', '100']) expect(ratio(role('primary-text', t), resolve(`accent-${step}`, t))).toBeGreaterThanOrEqual(4.5);
  });
  it.each([['primary', 'primary-foreground'], ['destructive', 'destructive-foreground'], ['success', 'success-foreground'], ['warning', 'warning-foreground'], ['serious', 'serious-foreground'], ['info', 'info-foreground'], ['secondary', 'secondary-foreground'], ['selected', 'foreground']] as const)('text on %s reads at 4.5:1', (bg, fg) => {
    expect(ratio(role(fg, t), role(bg, t))).toBeGreaterThanOrEqual(4.5);
  });
  it('control boundaries and the focus ring stand out at 3:1 (WCAG 1.4.11)', () => {
    for (const bg of ['background', 'card', 'card-2', 'popover'] as const) {
      expect(ratio(role('input', t), role(bg, t)), `input on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(ratio(role('ring', t), role(bg, t)), `ring on ${bg}`).toBeGreaterThanOrEqual(3);
      expect(ratio(role('primary', t), role(bg, t)), `primary button on ${bg}`).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('generated CSS', () => {
  it('src/theme.css is up to date with design/tokens.mjs (run npm run tokens)', () => {
    expect(readFileSync(path.join(process.cwd(), 'src/theme.css'), 'utf8')).toBe(themeCss());
  });
});
