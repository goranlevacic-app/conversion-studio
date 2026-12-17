// Conversion Studio design tokens: the one source of truth for colour, type, spacing, radius, borders, elevation,
// motion and layering, in both themes. `npm run tokens` writes src/theme.css from this file; tailwind.config.js
// reads it, so every component (and every future feature) inherits the same language. tests/tokens.test.ts checks
// that each text and control pairing meets WCAG 2.2 AA in both themes and that theme.css is up to date.
//
// Structure (shadcn/ui-style): palettes hold raw colour steps; semantic roles (background, foreground, card,
// muted, border, input, ring, primary, destructive, success, warning, info…) say what a colour is for. Components
// use roles; palettes are for data visualisation and the few places that need a specific step.

/** Raw colour steps per theme ("r g b"). Dark steps are remapped so 50–300 are dark tints and 700–950 light text. */
export const palettes = {
  light: {
    red: {'50': '254 242 242', '100': '254 226 226', '200': '254 202 202', '300': '252 165 165', '400': '248 113 113', '500': '239 68 68', '600': '220 38 38', '700': '185 28 28', '800': '153 27 27', '900': '127 29 29', '950': '69 10 10'},
    green: {'50': '240 253 244', '100': '220 252 231', '200': '187 247 208', '300': '134 239 172', '400': '74 222 128', '500': '34 197 94', '600': '22 163 74', '700': '21 128 61', '800': '22 101 52', '900': '20 83 45', '950': '5 46 22'},
    amber: {'50': '255 251 235', '100': '254 243 199', '200': '253 230 138', '300': '252 211 77', '400': '251 191 36', '500': '245 158 11', '600': '217 119 6', '700': '180 83 9', '800': '146 64 14', '900': '120 53 15', '950': '69 26 3'},
    yellow: {'50': '254 252 232', '100': '254 249 195', '200': '254 240 138', '300': '253 224 71', '400': '250 204 21', '500': '234 179 8', '600': '202 138 4', '700': '161 98 7', '800': '133 77 14', '900': '113 63 18', '950': '66 32 6'},
    orange: {'50': '255 247 237', '100': '255 237 213', '200': '254 215 170', '300': '253 186 116', '400': '251 146 60', '500': '249 115 22', '600': '234 88 12', '700': '194 65 12', '800': '154 52 18', '900': '124 45 18', '950': '67 20 7'},
    sky: {'50': '240 249 255', '100': '224 242 254', '200': '186 230 253', '300': '125 211 252', '400': '56 189 248', '500': '14 165 233', '600': '2 132 199', '700': '3 105 161', '800': '7 89 133', '900': '12 74 110', '950': '8 47 73'},
    violet: {'50': '245 243 255', '100': '237 233 254', '200': '221 214 254', '300': '196 181 253', '400': '167 139 250', '500': '139 92 246', '600': '124 58 237', '700': '109 40 217', '800': '91 33 182', '900': '76 29 149', '950': '46 16 101'},
    emerald: {'50': '236 253 245', '100': '209 250 229', '200': '167 243 208', '300': '110 231 183', '400': '52 211 153', '500': '16 185 129', '600': '5 150 105', '700': '4 120 87', '800': '6 95 70', '900': '6 78 59', '950': '2 44 34'},
    lime: {'50': '247 254 231', '100': '236 252 203', '200': '217 249 157', '300': '190 242 100', '400': '163 230 53', '500': '132 204 22', '600': '101 163 13', '700': '77 124 15', '800': '63 98 18', '900': '54 83 20', '950': '26 46 5'},
    ink: {'50': '246 246 248', '100': '241 241 244', '200': '228 228 233', '300': '208 208 216', '400': '142 142 156', '500': '107 107 120', '600': '90 90 103', '700': '74 74 87', '800': '42 42 53', '900': '22 22 29', '950': '14 14 19'},
    accent: {'50': '238 240 255', '100': '223 226 255', '200': '195 199 254', '300': '165 168 255', '400': '124 124 244', '500': '90 86 230', '600': '79 70 229', '700': '67 56 202'},
  },
  dark: {
    red: {'50': '52 30 35', '100': '74 35 39', '200': '109 42 45', '300': '152 50 53', '400': '248 113 113', '500': '239 68 68', '600': '220 38 38', '700': '252 165 165', '800': '254 202 202', '900': '254 226 226', '950': '254 242 242'},
    green: {'50': '24 48 39', '100': '25 66 45', '200': '27 93 56', '300': '29 128 68', '400': '74 222 128', '500': '34 197 94', '600': '22 163 74', '700': '134 239 172', '800': '187 247 208', '900': '220 252 231', '950': '240 253 244'},
    amber: {'50': '53 43 27', '100': '76 56 25', '200': '111 78 22', '300': '156 104 19', '400': '251 191 36', '500': '245 158 11', '600': '217 119 6', '700': '252 211 77', '800': '253 230 138', '900': '254 243 199', '950': '255 251 235'},
    yellow: {'50': '52 46 27', '100': '73 61 25', '200': '107 86 21', '300': '149 117 17', '400': '250 204 21', '500': '234 179 8', '600': '202 138 4', '700': '253 224 71', '800': '254 240 138', '900': '254 249 195', '950': '254 252 232'},
    orange: {'50': '54 37 29', '100': '76 46 28', '200': '113 60 27', '300': '158 79 25', '400': '251 146 60', '500': '249 115 22', '600': '234 88 12', '700': '253 186 116', '800': '254 215 170', '900': '255 237 213', '950': '255 247 237'},
    sky: {'50': '21 44 58', '100': '20 58 79', '200': '19 80 111', '300': '17 109 152', '400': '56 189 248', '500': '14 165 233', '600': '2 132 199', '700': '125 211 252', '800': '186 230 253', '900': '224 242 254', '950': '240 249 255'},
    violet: {'50': '38 34 60', '100': '50 40 82', '200': '69 51 116', '300': '92 65 160', '400': '167 139 250', '500': '139 92 246', '600': '124 58 237', '700': '196 181 253', '800': '221 214 254', '900': '237 233 254', '950': '245 243 255'},
    emerald: {'50': '21 47 44', '100': '21 63 54', '200': '20 88 70', '300': '18 121 89', '400': '52 211 153', '500': '16 185 129', '600': '5 150 105', '700': '110 231 183', '800': '167 243 208', '900': '209 250 229', '950': '236 253 245'},
    lime: {'50': '37 49 29', '100': '48 67 28', '200': '66 96 27', '300': '88 132 25', '400': '163 230 53', '500': '132 204 22', '600': '101 163 13', '700': '190 242 100', '800': '217 249 157', '900': '236 252 203', '950': '247 254 231'},
    ink: {'50': '18 18 24', '100': '28 28 37', '200': '42 42 53', '300': '58 58 71', '400': '110 110 124', '500': '142 142 156', '600': '160 160 174', '700': '185 185 198', '800': '215 215 224', '900': '237 237 242', '950': '247 247 250'},
    accent: {'50': '27 27 50', '100': '36 36 72', '200': '51 51 106', '300': '78 78 160', '400': '139 145 250', '500': '104 106 240', '600': '91 91 230', '700': '170 180 255'},
  },
};

/** Base surfaces per theme. */
export const surfaces = {'light': {'surface': '255 255 255', 'surface-2': '250 250 251', 'canvas': '246 246 248'}, 'dark': {'surface': '22 22 29', 'surface-2': '28 28 37', 'canvas': '14 14 19'}};

// A role is a palette step ('ink-900'), a surface ('canvas') or a literal 'r g b'; [light, dark].
/** Semantic colour roles: what each colour is for. */
export const roles = {
  background: ['canvas', 'canvas'],                 // the app behind everything
  foreground: ['ink-900', 'ink-900'],               // body text
  card: ['surface', 'surface'],                     // panels and cards
  sidebar: ['ink-100', 'ink-50'],                   // the navigation: one tone dimmer than content, so the work comes forward
  'card-2': ['surface-2', 'surface-2'],             // raised strips: toolbars, table heads, wells
  popover: ['surface', 'surface-2'],                // menus, popovers, toasts, dialogs
  'popover-foreground': ['ink-900', 'ink-900'],
  muted: ['ink-100', 'ink-100'],                    // quiet fills: segmented controls, skeletons, code
  'muted-foreground': ['ink-500', 'ink-500'],       // secondary text, captions, meta (≥ 4.5:1 on every surface)
  'subtle-foreground': ['ink-700', 'ink-700'],      // text between body and muted
  secondary: ['ink-100', 'ink-200'],                // secondary buttons
  'secondary-foreground': ['ink-900', 'ink-900'],
  hover: ['ink-100', 'ink-100'],                    // hover fill on rows, items, ghost buttons
  selected: ['accent-50', 'accent-100'],            // selected rows and items
  border: ['ink-200', 'ink-200'],                   // dividers and card edges (decorative)
  'border-strong': ['ink-300', 'ink-300'],          // emphasised dividers
  input: ['130 137 152', '104 109 122'],            // control boundaries: ≥ 3:1 against surfaces (WCAG 1.4.11)
  ring: ['accent-500', 'accent-400'],               // focus ring: ≥ 3:1 against surfaces
  primary: ['accent-600', 'accent-600'],            // brand: main actions, selection, focus
  'primary-foreground': ['255 255 255', '255 255 255'],
  'primary-text': ['accent-700', 'accent-700'],     // links and brand-coloured text
  'primary-soft': ['accent-50', 'accent-50'],       // tinted brand fills
  destructive: ['red-600', 'red-600'],
  'destructive-foreground': ['255 255 255', '255 255 255'],
  'destructive-text': ['red-700', 'red-700'],
  success: ['21 128 61', '21 128 61'],
  'success-foreground': ['255 255 255', '255 255 255'],
  'success-text': ['green-800', 'green-700'],
  warning: ['amber-400', 'amber-400'],
  'warning-foreground': ['28 25 23', '28 25 23'],
  'warning-text': ['amber-800', 'amber-700'],
  serious: ['194 65 12', '194 65 12'],             // severity between danger and warning ("major")
  'serious-foreground': ['255 255 255', '255 255 255'],
  'serious-text': ['orange-800', 'orange-700'],
  info: ['3 105 161', '3 105 161'],
  'info-foreground': ['255 255 255', '255 255 255'],
  'info-text': ['sky-700', 'sky-700'],
};

/** Status palettes by meaning (Tailwind: text-danger-700, bg-success-50…). Steps follow the palettes above. */
export const statusPalettes = { danger: 'red', serious: 'orange', success: 'green', warning: 'amber', info: 'sky' };

/** Type scale (px). Sizes only: line height stays with the context (leading-*). */
// Comfortable by default: body 14, secondary 13, the smallest 12. In rem, so the compact density (a 15px root) scales
// type and spacing together.
export const fontSize = { '2xs': 12, xs: 13, sm: 14, base: 15, lg: 18, xl: 20, '2xl': 24, '3xl': 28, '4xl': 32 };
export const fontFamily = {
  sans: ['Aeonik', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'],
  mono: ['"Geist Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
};
export const fontWeight = { normal: 400, medium: 500, semibold: 600, bold: 700 };

/** Spacing: Tailwind's 4px grid. Layout constants for page structure. */
export const layout = { pagePadding: { phone: 16, desktop: 32 }, sidebar: 248, inspector: 380, toolbar: 48, contentMax: 1200 };

/** Radius: one base; every other radius derives from it. */
// Three radii: 6 tags, 8 controls, 12 cards and panels (pill for status only).
export const radius = { base: 12, sm: -6, DEFAULT: -4, md: -4, lg: -4, xl: 0, '2xl': 4 };

/** Elevation per theme: [light, dark]. Dark surfaces separate by tone, so shadows there are deeper and fewer. */
export const shadows = {
  xs: ['0 1px 2px rgb(16 16 29 / 0.04)', '0 1px 2px rgb(0 0 0 / 0.4)'],
  sm: ['0 1px 2px rgb(16 16 29 / 0.06)', '0 1px 3px rgb(0 0 0 / 0.5)'],
  md: ['0 8px 24px rgb(16 16 29 / 0.10)', '0 8px 24px -6px rgb(0 0 0 / 0.6)'],
  lg: ['0 24px 64px rgb(16 16 29 / 0.18)', '0 24px 56px -12px rgb(0 0 0 / 0.7)'],
  frame: ['0 10px 40px -20px rgb(0 0 0 / 0.6)', '0 10px 40px -20px rgb(0 0 0 / 0.9)'],
};

/** Motion: short and purposeful; everything is switched off under prefers-reduced-motion. */
export const motion = { duration: { fast: 120, DEFAULT: 160, slow: 240 }, easing: { DEFAULT: 'cubic-bezier(0.2, 0, 0, 1)', in: 'cubic-bezier(0.4, 0, 1, 1)' } };

/** Layering. */
export const zIndex = { sticky: 20, dropdown: 50, overlay: 60, modal: 61, popover: 65, toast: 70 };

// ---------------------------------------------------------------- resolution and CSS

/** A role's value ("r g b") in a theme. */
export function resolve(ref, theme) {
  if (/^\d+ \d+ \d+$/.test(ref)) return ref;
  if (surfaces[theme][ref]) return surfaces[theme][ref];
  const i = ref.lastIndexOf('-'); const hue = ref.slice(0, i), step = ref.slice(i + 1);
  const v = palettes[theme][hue]?.[step]; if (!v) throw new Error(`Unknown colour ${ref}`);
  return v;
}

/** The CSS custom properties of one theme. */
export function themeVars(theme) {
  const t = theme === 'light' ? 0 : 1, out = [];
  for (const [hue, steps] of Object.entries(palettes[theme])) for (const [s, v] of Object.entries(steps)) out.push(`--${hue}-${s}: ${v};`);
  for (const [k, v] of Object.entries(surfaces[theme])) out.push(`--${k}: ${v};`);
  for (const [k, v] of Object.entries(roles)) out.push(`--${k}: ${resolve(v[t], theme)};`);
  for (const [k, v] of Object.entries(shadows)) out.push(`--shadow-${k}: ${v[t]};`);
  out.push(`--radius: ${radius.base}px;`);
  return out.join(' ');
}

/** The whole theme.css. */
export const themeCss = () => `/* Generated by \`npm run tokens\` from design/tokens.mjs. Do not edit. Light is the default; .theme-dark switches. */\n:root, .theme-light { color-scheme: light; ${themeVars('light')} }\n.theme-dark { color-scheme: dark; ${themeVars('dark')} }\n`;
