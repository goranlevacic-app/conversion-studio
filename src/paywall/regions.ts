// Regional price books: convert, round and preview prices per country, and check them.
// Exchange rates are typed in by the user; the app never fetches or invents them.
import type { Paywall, Region, Rounding, Market } from './types';
import { uid } from '../engine/defaults';

export interface RegionPreset { name: string; code: string; symbol: string; decimals: 0 | 2; market: Market; taxIncluded: boolean; rounding: Rounding }
export const REGION_PRESETS: RegionPreset[] = [
  { name: 'United States', code: 'USD', symbol: '$', decimals: 2, market: 'us', taxIncluded: false, rounding: 'charm' },
  { name: 'California', code: 'USD', symbol: '$', decimals: 2, market: 'us-ca', taxIncluded: false, rounding: 'charm' },
  { name: 'Eurozone', code: 'EUR', symbol: '€', decimals: 2, market: 'eu', taxIncluded: true, rounding: 'charm' },
  { name: 'United Kingdom', code: 'GBP', symbol: '£', decimals: 2, market: 'uk', taxIncluded: true, rounding: 'charm' },
  { name: 'Switzerland', code: 'CHF', symbol: 'CHF ', decimals: 2, market: 'global', taxIncluded: true, rounding: 'round' },
  { name: 'Japan', code: 'JPY', symbol: '¥', decimals: 0, market: 'global', taxIncluded: true, rounding: 'charm' },
  { name: 'India', code: 'INR', symbol: '₹', decimals: 0, market: 'global', taxIncluded: true, rounding: 'charm' },
  { name: 'Brazil', code: 'BRL', symbol: 'R$', decimals: 2, market: 'global', taxIncluded: true, rounding: 'charm' },
  { name: 'Australia', code: 'AUD', symbol: 'A$', decimals: 2, market: 'global', taxIncluded: true, rounding: 'charm' },
];

export function newRegion(p: Paywall, preset: RegionPreset): Region {
  return { id: uid(), ...preset, rate: null, prices: Object.fromEntries(p.plans.map((pl) => [pl.id, { monthly: 0, annual: 0, lifetime: 0 }])) };
}

/** Round a converted price. "charm" = just below a round number (9.99, 1,980), "round" = whole numbers. */
export function roundPrice(v: number, rounding: Rounding, decimals: 0 | 2): number {
  if (v <= 0) return 0;
  if (rounding === 'exact') return decimals ? Math.round(v * 100) / 100 : Math.round(v);
  if (decimals === 0) {
    const step = v >= 1000 ? 100 : 10;
    const r = Math.max(step, Math.round(v / step) * step);
    return rounding === 'charm' ? r - (step === 100 ? 20 : 1) : r;
  }
  const r = Math.max(1, Math.round(v));
  return rounding === 'charm' ? Math.round((r - 0.01) * 100) / 100 : r;
}

export function convertPrices(p: Paywall, r: Region): Region['prices'] {
  const k = r.rate ?? 0;
  return Object.fromEntries(p.plans.map((pl) => [pl.id, { monthly: roundPrice(pl.monthly * k, r.rounding, r.decimals), annual: roundPrice(pl.annual * k, r.rounding, r.decimals), lifetime: roundPrice(pl.lifetime * k, r.rounding, r.decimals) }]));
}

/** The paywall as a visitor in this region would see it. */
export function applyRegion(p: Paywall, regionId?: string | null): Paywall {
  const r = p.regions?.find((x) => x.id === regionId);
  if (!r) return p;
  return {
    ...p,
    market: r.market,
    pricing: { ...p.pricing, currency: r.symbol, taxIncluded: r.taxIncluded, fees: r.rate ? roundPrice(p.pricing.fees * r.rate, 'exact', r.decimals) : p.pricing.fees },
    plans: p.plans.map((pl) => {
      const x = r.prices[pl.id] ?? { monthly: 0, annual: 0, lifetime: 0 };
      const k = r.rate ?? 0;
      return { ...pl, monthly: x.monthly, annual: x.annual, lifetime: x.lifetime, compareAt: pl.compareAt && k ? roundPrice(pl.compareAt * k, 'exact', r.decimals) : 0, priorLowest30d: pl.priorLowest30d && k ? roundPrice(pl.priorLowest30d * k, 'exact', r.decimals) : 0 };
    }),
  };
}

export type Ending = 'nine' | 'zero' | 'other';
export function endingOf(v: number): Ending | null {
  if (!v) return null;
  const cents = Math.round((v % 1) * 100);
  if (cents === 99 || cents === 95 || (cents === 0 && /9$/.test(String(Math.round(v))))) return 'nine';
  if (cents === 0) return 'zero';
  return 'other';
}

/** Price endings of the plans' headline prices. */
export function endings(prices: number[]): Ending[] {
  return prices.map(endingOf).filter((x): x is Ending => !!x);
}
