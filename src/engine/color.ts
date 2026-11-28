// Colour maths per WCAG 2.x relative luminance definition.

export interface RGB { r: number; g: number; b: number }

export function parseHex(hex: string): RGB | null {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

export function toHex({ r, g, b }: RGB): string {
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

function channel(v: number) {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

export function luminance(hex: string): number {
  const rgb = parseHex(hex);
  if (!rgb) return 0;
  return 0.2126 * channel(rgb.r) + 0.7152 * channel(rgb.g) + 0.0722 * channel(rgb.b);
}

export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a), y = parseHex(b);
  if (!x || !y) return a;
  return toHex({ r: x.r + (y.r - x.r) * t, g: x.g + (y.g - x.g) * t, b: x.b + (y.b - x.b) * t });
}

export const darken = (hex: string, t: number) => mix(hex, '#000000', t);
export const lighten = (hex: string, t: number) => mix(hex, '#ffffff', t);

/** Pick whichever of near-white / near-black text gives higher contrast. */
export function bestTextOn(bg: string): string {
  return contrast('#ffffff', bg) >= contrast('#111318', bg) ? '#ffffff' : '#111318';
}

/**
 * Move `color` toward black or white until it reaches `target` contrast with `against`.
 * Returns the adjusted colour (or the original if already compliant).
 */
export function adjustForContrast(color: string, against: string, target: number): string {
  if (contrast(color, against) >= target) return color;
  const towardDark = luminance(against) > 0.18;
  for (let t = 0.02; t <= 1; t += 0.02) {
    const c = towardDark ? darken(color, t) : lighten(color, t);
    if (contrast(c, against) >= target) return c;
  }
  return towardDark ? '#000000' : '#ffffff';
}

export function isLargeText(fontSize: number, fontWeight: number) {
  // WCAG: 18pt (24px) regular or 14pt (~18.66px) bold
  return fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
}
