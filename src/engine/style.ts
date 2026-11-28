// Single source of truth for how a CTA config becomes CSS. Used by the live
// preview AND every exporter, so exported code matches what users see.

import type { CTAConfig } from './types';
import { darken, lighten, mix } from './color';

export const SHADOWS = { none: 'none', sm: '0 1px 2px rgba(16,24,40,.12)', md: '0 4px 10px -2px rgba(16,24,40,.18)', lg: '0 12px 24px -6px rgba(16,24,40,.28)' };
export const EASING = { 'ease-out': 'cubic-bezier(0.2, 0, 0, 1)', 'ease-in-out': 'cubic-bezier(0.4, 0, 0.2, 1)', linear: 'linear', spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)' };

export interface Tokens {
  bg: string; bgHover: string; bgActive: string; fg: string; border: string; borderWidth: number; borderStyle: string;
  radius: number; padX: number; padY: number; gap: number; height: number; minTarget: number; width: string;
  fontFamily: string; fontSize: number; fontWeight: number; letterSpacing: number; textTransform: string;
  shadow: string; shadowHover: string; focusColor: string; focusWidth: number; focusOffset: number;
  duration: number; easing: string; pressScale: number; background: string; backgroundHover: string;
  disabledBg: string; disabledFg: string; successBg: string; errorBg: string; iconSize: number;
}

export function tokens(c: CTAConfig): Tokens {
  const v = c.visual, ix = c.interaction;
  const solid = v.variant === 'solid';
  const fill = solid ? v.bg : 'transparent';
  const hoverAmt = ix.hover === 'darken' ? 0.12 : ix.hover === 'lighten' ? -0.12 : 0;
  const shift = (col: string, t: number) => (t >= 0 ? darken(col, t) : lighten(col, -t));
  const bgHover = solid ? (hoverAmt ? shift(v.bg, hoverAmt) : v.bg) : mix(v.surfaceBg, v.fg, v.variant === 'text' ? 0.06 : 0.08);
  const grad = (a: string, b: string) => `linear-gradient(${v.gradient.angle}deg, ${a}, ${b})`;
  const background = solid && v.gradient.enabled ? grad(v.bg, v.gradient.to) : fill;
  const backgroundHover = solid && v.gradient.enabled ? grad(shift(v.bg, hoverAmt), shift(v.gradient.to, hoverAmt)) : bgHover;
  const border = v.variant === 'outline' ? v.borderColor : solid && v.borderWidth ? v.borderColor : 'transparent';
  return {
    bg: fill, bgHover, bgActive: solid ? shift(v.bg, hoverAmt + 0.06) : mix(v.surfaceBg, v.fg, 0.14), fg: v.fg, border,
    borderWidth: v.variant === 'outline' ? Math.max(1, v.borderWidth) : v.borderWidth, borderStyle: v.borderStyle === 'none' ? 'solid' : v.borderStyle,
    radius: v.radius, padX: v.padX, padY: v.padY, gap: v.gap, height: v.height, minTarget: v.minTarget,
    width: v.layout === 'fixed' ? `${v.width}px` : v.layout === 'full' ? '100%' : 'auto',
    fontFamily: v.fontFamily, fontSize: v.fontSize, fontWeight: v.fontWeight, letterSpacing: v.letterSpacing, textTransform: v.textTransform,
    shadow: solid ? SHADOWS[v.shadow] : 'none',
    shadowHover: ix.hover === 'glow' ? `0 0 0 4px ${v.bg}33, ${SHADOWS[v.shadow]}` : ix.hover === 'lift' ? SHADOWS.lg : solid ? SHADOWS[v.shadow] : 'none',
    focusColor: v.focusColor, focusWidth: v.focusWidth, focusOffset: v.focusOffset,
    duration: ix.durationMs, easing: EASING[ix.easing], pressScale: ix.pressScale, background, backgroundHover,
    disabledBg: solid ? mix(v.bg, '#9aa1ae', 0.65) : 'transparent', disabledFg: solid ? '#ffffff' : '#8a90a0',
    successBg: '#15803d', errorBg: '#b42318', iconSize: v.iconSize,
  };
}
