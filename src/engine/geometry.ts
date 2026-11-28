import type { CTAConfig } from './types';

/** Rough average glyph width as a fraction of font size; adjusted for weight & case. */
export function estimateTextWidth(text: string, fontSize: number, fontWeight: number, upper = false, letterSpacing = 0): number {
  const base = upper ? 0.64 : 0.54;
  const w = base + (fontWeight - 400) / 4000;
  return text.length * fontSize * (w + letterSpacing);
}

export const VIEWPORT_WIDTH: Record<string, number> = { desktop: 1280, tablet: 820, mobile: 390 };

export function platformIsTouch(c: CTAConfig) {
  const p = c.context.platform;
  return p === 'mobile-web' || p === 'native-mobile' || p === 'tablet' || p === 'kiosk' || c.context.user.input === 'touch';
}

/** Rendered size of the button (layout-aware), used by a11y & prominence checks. */
export function effectiveSize(c: CTAConfig, containerWidth = 360) {
  const v = c.visual;
  const label = v.textTransform === 'uppercase' ? c.copy.label.toUpperCase() : c.copy.label;
  const textW = estimateTextWidth(label, v.fontSize, v.fontWeight, v.textTransform === 'uppercase', v.letterSpacing);
  const iconW = v.icon !== 'none' ? v.iconSize + v.gap : 0;
  const contentW = textW + iconW + v.padX * 2 + v.borderWidth * 2;
  let width = v.layout === 'fixed' ? v.width : v.layout === 'full' ? containerWidth : contentW;
  const contentH = v.fontSize * 1.25 + v.padY * 2 + v.borderWidth * 2;
  let height = Math.max(v.height, contentH);
  width = Math.max(width, v.minTarget);
  height = Math.max(height, v.minTarget);
  const overflow = v.layout === 'fixed' && contentW > v.width + 1;
  return { width, height, textW, contentW, overflow };
}
