// Analysis results this session, by capture and width, so every tab (and Design quality) can use them
// without rendering the page again.
import type { Hierarchy } from '../../intel/hierarchy';
import { analyseComposition, type Composition } from '../../intel/composition';
import { analyseTypography, type Typography } from '../../intel/typography';
import { analyseColour, type Colour } from '../../intel/colour';
import { analyseComponents, type Components } from '../../intel/components';

export const cache = new Map<string, Hierarchy>();
export const compCache = new Map<string, Composition>();
export const typeCache = new Map<string, Typography>();
export const colourCache = new Map<string, Colour>();
export const componentCache = new Map<string, Components>();

/** The analyses that build on the hierarchy; each stands on its own if another fails. */
export function analyseRest(key: string, d: Document, w: Window, h: Hierarchy) {
  try { compCache.set(key, analyseComposition(d, w, h)); } catch { /* shown as not measured */ }
  try { typeCache.set(key, analyseTypography(d, w, h)); } catch { /* shown as not measured */ }
  try { colourCache.set(key, analyseColour(d, w, h)); } catch { /* shown as not measured */ }
  try { componentCache.set(key, analyseComponents(d, w, h)); } catch { /* shown as not measured */ }
}
