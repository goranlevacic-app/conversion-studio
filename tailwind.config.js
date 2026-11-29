/** @type {import('tailwindcss').Config} */
const v = (n) => `rgb(var(--${n}) / <alpha-value>)`;
const scale = (name, steps) => Object.fromEntries(steps.map((s) => [s, v(`${name}-${s}`)]));
const STEPS = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
const hues = ['red', 'green', 'amber', 'yellow', 'orange', 'sky', 'violet', 'emerald', 'lime'];
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}', '!./src/engine/export.ts', '!./src/paywall/export.ts'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Geist', 'Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
        display: ['"Instrument Serif"', 'Georgia', 'serif'],
        mono: ['"Geist Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        surface: v('surface'),
        'surface-2': v('surface-2'),
        canvas: v('canvas'),
        ink: scale('ink', STEPS),
        accent: scale('accent', ['50', '100', '200', '300', '400', '500', '600', '700']),
        ...Object.fromEntries(hues.map((h) => [h, scale(h, STEPS)])),
      },
    },
  },
  plugins: [],
};
