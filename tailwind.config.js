/** @type {import('tailwindcss').Config} */
// Everything visual comes from design/tokens.mjs (see the design system section of the README).
import { palettes, roles, statusPalettes, fontSize, fontFamily, radius, shadows, motion, zIndex } from './design/tokens.mjs';

const v = (n) => `rgb(var(--${n}) / <alpha-value>)`;
const STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const scale = (name, steps = STEPS) => Object.fromEntries(steps.map((s) => [s, v(`${name}-${s}`)]));
const r = (k) => (k in roles ? v(k) : undefined);

// Status colours by meaning: steps (bg-danger-50, border-success-200) plus the role tokens
// (bg-success = solid fill, text-success-foreground on it, text-success-text for text on any surface).
const status = (name, hue, role) => ({ ...scale(hue), DEFAULT: v(role), foreground: v(`${role}-foreground`), text: v(`${role}-text`) });

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '!./src/engine/export.ts', '!./src/paywall/export.ts'],
  theme: {
    extend: {
      fontFamily,
      fontSize: Object.fromEntries(Object.entries(fontSize).map(([k, px]) => [k, `${px / 16}rem`])),
      borderRadius: Object.fromEntries(Object.entries(radius).filter(([k]) => k !== 'base').map(([k, d]) => [k, d === 0 ? 'var(--radius)' : `calc(var(--radius) ${d < 0 ? '-' : '+'} ${Math.abs(d)}px)`])),
      boxShadow: { ...Object.fromEntries(Object.keys(shadows).map((k) => [k, `var(--shadow-${k})`])), DEFAULT: 'var(--shadow-sm)', xl: 'var(--shadow-md)', '2xl': 'var(--shadow-lg)' },
      transitionDuration: Object.fromEntries(Object.entries(motion.duration).map(([k, ms]) => [k, `${ms}ms`])),
      transitionTimingFunction: { DEFAULT: motion.easing.DEFAULT, out: motion.easing.DEFAULT, in: motion.easing.in },
      zIndex: Object.fromEntries(Object.entries(zIndex).map(([k, n]) => [k, String(n)])),
      colors: {
        // Raw palettes (data visualisation, specific steps) and the base surfaces.
        ...Object.fromEntries(Object.keys(palettes.light).map((h) => [h, scale(h, Object.keys(palettes.light[h]))])),
        surface: v('surface'), 'surface-2': v('surface-2'), canvas: v('canvas'),
        // Semantic roles.
        background: r('background'), foreground: r('foreground'),
        card: { DEFAULT: r('card'), 2: r('card-2') }, sidebar: r('sidebar'),
        popover: { DEFAULT: r('popover'), foreground: r('popover-foreground') },
        muted: { DEFAULT: r('muted'), foreground: r('muted-foreground') },
        subtle: { foreground: r('subtle-foreground') },
        secondary: { DEFAULT: r('secondary'), foreground: r('secondary-foreground') },
        hover: r('hover'), selected: r('selected'),
        border: { DEFAULT: r('border'), strong: r('border-strong') },
        input: r('input'), ring: r('ring'),
        primary: { DEFAULT: r('primary'), foreground: r('primary-foreground'), text: r('primary-text'), soft: r('primary-soft') },
        destructive: { DEFAULT: r('destructive'), foreground: r('destructive-foreground'), text: r('destructive-text') },
        danger: status('danger', statusPalettes.danger, 'destructive'),
        serious: status('serious', statusPalettes.serious, 'serious'),
        success: status('success', statusPalettes.success, 'success'),
        warning: status('warning', statusPalettes.warning, 'warning'),
        info: status('info', statusPalettes.info, 'info'),
      },
    },
  },
  plugins: [],
};
