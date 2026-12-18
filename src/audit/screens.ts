// Screenshot reviews, kept in local storage (the picture is a small thumbnail; colours are measured from it).
import { persist } from '../lib/persist';
import type { ScreenReview } from './screenshot';

export const SCREENS_KEY = 'conversion-studio/screens/v1';
export const SCREENS_EVENT = 'cs:screens';
export const readScreens = (): ScreenReview[] => { try { const v = JSON.parse(localStorage.getItem(SCREENS_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.id === 'string') : []; } catch { return []; } };
export const writeScreens = (l: ScreenReview[]) => { const ok = persist(SCREENS_KEY, JSON.stringify(l)); window.dispatchEvent(new Event(SCREENS_EVENT)); return ok; };
