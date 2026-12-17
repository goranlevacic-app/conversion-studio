// Light / dark / system theme. The colour tokens live in theme.css (.theme-dark is also the default :root).
import { useEffect, useState } from 'react';
import { persist } from './persist';

export type ThemePref = 'system' | 'light' | 'dark';
export const THEME_KEY = 'conversion-studio/theme/v1';

const media = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null);
export const readThemePref = (): ThemePref => { try { const v = localStorage.getItem(THEME_KEY); return v === 'light' || v === 'dark' || v === 'system' ? v : 'light'; } catch { return 'light'; } };
export const resolveTheme = (p: ThemePref): 'light' | 'dark' => (p === 'system' ? (media()?.matches ? 'light' : 'dark') : p);

export function applyTheme(p: ThemePref) {
  const t = resolveTheme(p), root = document.documentElement;
  root.classList.toggle('theme-light', t === 'light');
  root.classList.toggle('theme-dark', t === 'dark');
  root.style.colorScheme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'light' ? '#f6f6f8' : '#0e0e13');
}

export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(readThemePref);
  useEffect(() => {
    applyTheme(pref);
    if (pref !== 'system') return;
    const m = media(); if (!m) return;
    const on = () => applyTheme('system');
    m.addEventListener?.('change', on); return () => m.removeEventListener?.('change', on);
  }, [pref]);
  return [pref, (p) => { setPref(p); persist(THEME_KEY, p); }];
}

// Density: comfortable (default) or compact. Compact sets a 15px root, so rem-based type and spacing shrink together.
export type Density = 'comfortable' | 'compact';
export const DENSITY_KEY = 'conversion-studio/density/v1';
export const readDensity = (): Density => { try { return localStorage.getItem(DENSITY_KEY) === 'compact' ? 'compact' : 'comfortable'; } catch { return 'comfortable'; } };
export function useDensity(): [Density, (d: Density) => void] {
  const [d, setD] = useState<Density>(readDensity);
  useEffect(() => { document.documentElement.classList.toggle('density-compact', d === 'compact'); }, [d]);
  return [d, (x) => { setD(x); persist(DENSITY_KEY, x); }];
}
