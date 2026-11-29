import type { Paywall, Plan, Period, Segment } from './types';

export const money = (n: number, cur: string) => `${cur}${n % 1 === 0 ? n.toFixed(0) : n.toFixed(2)}`;

/** Apply the active audience segment's overrides (behaviour & channel based only). */
export function resolve(p: Paywall, segmentId = p.activeSegment): Paywall {
  const s = p.segments.find((x) => x.id === segmentId);
  if (!s) return p;
  const o = s.overrides;
  return {
    ...p,
    copy: { ...p.copy, headline: o.headline || p.copy.headline, subheadline: o.subheadline || p.copy.subheadline },
    pricing: {
      ...p.pricing,
      defaultPlanId: o.defaultPlanId || p.pricing.defaultPlanId,
      defaultPeriod: o.defaultPeriod || p.pricing.defaultPeriod,
      discount: o.discountPercent ? { ...p.pricing.discount, enabled: true, percent: o.discountPercent } : p.pricing.discount,
    },
    plans: o.trialDays !== undefined ? p.plans.map((pl) => (pl.trialDays > 0 || pl.highlight ? { ...pl, trialDays: o.trialDays! } : pl)) : p.plans,
  };
}

export const isPaid = (pl: Plan) => pl.monthly > 0 || pl.annual > 0 || pl.lifetime > 0;

export interface PriceView { amount: number; per: string; perMonth: number; savingsPct: number; perDay: number; original: number; billedNote: string }

export function priceFor(p: Paywall, pl: Plan, period: Period): PriceView {
  const d = p.pricing.discount.enabled ? p.pricing.discount.percent / 100 : 0;
  if (p.pricing.model === 'one-time' || p.pricing.model === 'lifetime' || (pl.lifetime > 0 && !pl.monthly && !pl.annual)) {
    const orig = pl.lifetime;
    const amt = Math.round(orig * (1 - d) * 100) / 100;
    return { amount: amt, per: p.pricing.model === 'lifetime' ? 'once' : '', perMonth: amt, savingsPct: 0, perDay: 0, original: orig, billedNote: p.pricing.model === 'lifetime' ? 'One payment, yours forever' : '' };
  }
  const useAnnual = period === 'annual' && pl.annual > 0;
  const orig = useAnnual ? pl.annual : pl.monthly || (pl.annual ? pl.annual / 12 : 0);
  const amt = Math.round(orig * (1 - d) * 100) / 100;
  const perMonth = useAnnual ? amt / 12 : amt;
  const savingsPct = useAnnual && pl.monthly > 0 ? Math.round((1 - pl.annual / (pl.monthly * 12)) * 100) : 0;
  return { amount: amt, per: useAnnual ? 'year' : 'month', perMonth, savingsPct, perDay: useAnnual ? amt / 365 : amt / 30, original: orig, billedNote: useAnnual ? `Billed ${money(amt, p.pricing.currency)} yearly` : amt > 0 ? 'Billed monthly' : '' };
}

export interface Totals { subtotal: number; discount: number; addOns: number; fees: number; tax: number; total: number; dueToday: number }

export function totals(p: Paywall, pl: Plan, period: Period, addOnIds: string[]): Totals {
  const pv = priceFor(p, pl, period);
  const addOns = p.checkout.addOns.filter((a) => addOnIds.includes(a.id)).reduce((s, a) => s + a.price, 0);
  const subtotal = pv.original;
  const discount = Math.round((pv.original - pv.amount) * 100) / 100;
  const fees = p.pricing.fees;
  const tax = 0; // shown as included / calculated at payment; we never invent tax rates
  const total = Math.round((pv.amount + addOns + fees + tax) * 100) / 100;
  return { subtotal, discount, addOns, fees, tax, total, dueToday: pl.trialDays > 0 ? 0 : total };
}

export const renewalText = (p: Paywall, pl: Plan, period: Period) => {
  const pv = priceFor(p, pl, period);
  if (!isPaid(pl) || p.pricing.model === 'one-time' || p.pricing.model === 'lifetime') return '';
  const after = pl.trialDays > 0 ? `After your ${pl.trialDays}-day free trial, ` : '';
  return `${after}${money(pv.amount, p.pricing.currency)} per ${pv.per}, renewing automatically until you cancel. Cancel anytime in Settings${pl.trialDays > 0 ? ` before day ${pl.trialDays} and you won’t be charged` : ''}.`;
};

export const enabledSteps = (p: Paywall) => p.checkout.steps.filter((s) => s.enabled).map((s) => s.kind);

export const segmentLabel = (s: Segment) => [s.channel !== 'any' && s.channel, s.visitor !== 'any' && `${s.visitor} visitors`, s.intent !== 'any' && `${s.intent} intent`, s.device !== 'any' && s.device].filter(Boolean).join(' · ') || 'Everyone';
