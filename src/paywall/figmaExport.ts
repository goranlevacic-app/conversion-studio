// Export for the Conversion Studio Figma plugin. Everything the plugin needs to rebuild the
// design as editable Figma layers: tokens (light + dark), copy, plans with formatted prices,
// checkout steps, confirmation, and every decision with its reasoning and sources.
import type { Paywall } from './types';
import { money, priceFor, renewalText, isPaid, enabledSteps, totals } from './model';
import { evaluatePaywall, DIMS, band } from './scoring';
import { sourceById } from '../data/sources';
import { mix, contrast } from '../engine/color';
import { tokens as ctaTokens } from '../engine/style';

export const FIGMA_FORMAT = 'conversion-studio/figma';

export interface FigmaPalette { background: string; surface: string; text: string; muted: string; border: string; accent: string; onAccent: string; accentSoft: string }
export interface FigmaExport {
  format: typeof FIGMA_FORMAT; version: 1; exportedAt: string;
  name: string; kind: string; market: string;
  font: string; headlineSize: number;
  radius: { card: number; button: number; field: number }; space: { card: number; gap: number }; buttonHeight: number;
  palette: { light: FigmaPalette; dark: FigmaPalette }; theme: 'light' | 'dark';
  copy: { eyebrow: string; headline: string; subheadline: string; valueProps: string[]; declineLabel: string; supporting: string };
  toggle: { show: boolean; monthly: string; annual: string; active: 'monthly' | 'annual' };
  plans: { name: string; tagline: string; price: string; per: string; note: string; trial: string; features: string[]; badge: string; cta: string; recommended: boolean; paid: boolean }[];
  table: { enabled: boolean; columns: string[]; rows: { label: string; cells: string[] }[] };
  trust: { items: string[]; renewal: string; socialProof: string; testimonials: { quote: string; author: string; role: string }[] };
  checkout: { steps: { kind: string; label: string; fields: { label: string; value: string }[]; cta: string }[]; payments: string[]; summary: { label: string; value: string }[]; totalLabel: string; total: string; progress: boolean };
  success: { title: string; body: string };
  score: { overall: number; band: string; dims: { label: string; score: number }[] };
  decisions: { area: string; title: string; why: string; improvement: string; tradeoffs: string; polarity: 'positive' | 'negative'; ethics: boolean; confidence: string; evidence: string; sources: { title: string; url: string }[] }[];
}

const pal = (bg: string, surface: string, text: string, accent: string): FigmaPalette => ({
  background: bg, surface, text, muted: mix(text, surface, 0.38), border: mix(text, surface, 0.85), accent,
  onAccent: contrast('#ffffff', accent) >= contrast('#111111', accent) ? '#ffffff' : '#111111', accentSoft: mix(accent, surface, 0.85),
});

const PAY: Record<string, string> = { card: 'Card', paypal: 'PayPal', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', sepa: 'SEPA debit', klarna: 'Klarna' };
const STEP: Record<string, string> = { account: 'Account', contact: 'Contact', shipping: 'Shipping', billing: 'Billing', payment: 'Payment', review: 'Review' };
const FIELDS: Record<string, { label: string; value: string }[]> = {
  account: [{ label: 'Email', value: 'name@example.com' }, { label: 'Create password', value: '••••••••' }],
  contact: [{ label: 'Email', value: 'name@example.com' }, { label: 'Full name', value: 'Alex Morgan' }],
  shipping: [{ label: 'Street address', value: '12 Market Street' }, { label: 'Postcode', value: '10115' }, { label: 'City', value: 'Berlin' }],
  billing: [{ label: 'Billing address', value: '12 Market Street' }],
  payment: [{ label: 'Card number', value: '4242 4242 4242 4242' }, { label: 'Expiry (MM/YY)', value: '12/28' }, { label: 'Security code', value: '123' }],
  review: [],
};

export function figmaExport(p: Paywall): FigmaExport {
  const e = evaluatePaywall(p);
  const s = p.style, t = ctaTokens(p.cta);
  const period = p.pricing.defaultPeriod;
  const cur = p.pricing.currency;
  const def = p.plans.find((x) => x.id === p.pricing.defaultPlanId) ?? p.plans.find((x) => x.highlight) ?? p.plans[0];
  const light = s.theme === 'light' ? pal(s.bg, s.surface, s.text, s.accent) : pal('#f7f7fb', '#ffffff', '#14151a', s.accent);
  const dark = s.theme === 'dark' ? pal(s.bg, s.surface, s.text, s.accent) : pal('#0d0e12', '#17181e', '#f1f2f6', mix(s.accent, '#ffffff', 0.25));
  const steps = enabledSteps(p);
  const tot = def && isPaid(def) ? totals(p, def, period, p.checkout.addOns.filter((a) => a.preselected).map((a) => a.id)) : null;
  const finalCta = def && def.trialDays > 0 ? `Start ${def.trialDays}-day free trial` : tot ? `Pay ${money(tot.dueToday, cur)}` : 'Confirm';
  const showPerMonth = (per: string) => per === 'year' && p.kind !== 'app-paywall';
  return {
    format: FIGMA_FORMAT, version: 1, exportedAt: new Date().toISOString(),
    name: p.name, kind: p.kind, market: p.market ?? 'global',
    font: s.font.split(',')[0].replace(/["']/g, '').trim() || 'Inter', headlineSize: s.headlineSize,
    radius: { card: s.radius, button: t.radius, field: Math.min(s.radius, 10) },
    space: { card: s.density === 'compact' ? 14 : s.density === 'spacious' ? 30 : 22, gap: 16 },
    buttonHeight: Math.max(t.height, t.minTarget, 44),
    palette: { light, dark }, theme: s.theme,
    copy: { eyebrow: p.copy.eyebrow, headline: p.copy.headline, subheadline: p.copy.subheadline, valueProps: p.copy.valueProps, declineLabel: ['app-paywall', 'freemium-upgrade', 'content-paywall'].includes(p.kind) ? p.copy.declineLabel : '', supporting: p.cta.copy.supporting },
    toggle: { show: p.pricing.periods.length > 1 && p.plans.some((x) => x.monthly > 0 && x.annual > 0), monthly: 'Monthly', annual: (() => { const m = Math.max(0, ...p.plans.map((x) => priceFor(p, x, 'annual').savingsPct)); return p.pricing.showAnnualSavings && m > 0 ? `Annual · save up to ${m}%` : 'Annual'; })(), active: period },
    plans: p.plans.map((pl) => {
      const v = priceFor(p, pl, period);
      const pm = showPerMonth(v.per);
      return {
        name: pl.name, tagline: pl.tagline, paid: isPaid(pl),
        price: isPaid(pl) ? money(Math.round((pm ? v.perMonth : v.amount) * 100) / 100, cur) : 'Free',
        per: isPaid(pl) && v.per ? `/${pm ? 'month' : v.per}` : '',
        note: isPaid(pl) ? `${pm ? v.billedNote : v.per === 'month' ? 'Billed monthly' : v.billedNote}${p.pricing.showAnnualSavings && period === 'annual' && v.savingsPct > 0 ? ` · Save ${v.savingsPct}%` : ''}` : '',
        trial: pl.trialDays > 0 && isPaid(pl) ? `${pl.trialDays}-day free trial` : '',
        features: pl.features.slice(0, 8), badge: pl.badge, cta: pl.ctaLabel || 'Choose', recommended: pl.highlight,
      };
    }),
    table: { enabled: p.features.enabled && p.features.rows.length > 0, columns: p.plans.map((x) => x.name), rows: p.features.rows.map((r) => ({ label: r.label, cells: p.plans.map((pl) => { const v = r.values[pl.id]; return v === true ? 'yes' : v === false || v === undefined || v === '' ? 'no' : String(v); }) })) },
    trust: {
      items: [p.trust.guaranteeDays ? `${p.trust.guaranteeDays}-day money-back guarantee` : '', ...p.trust.badges.filter((b) => !(b === 'money-back' && p.trust.guaranteeDays)).map((b) => ({ 'secure-payment': 'Secure payment', 'money-back': 'Money-back guarantee', 'cancel-anytime': 'Cancel anytime', privacy: 'Privacy protected', support: 'Human support', reviews: 'Reviewed by customers' } as Record<string, string>)[b])].filter(Boolean),
      renewal: def && p.trust.showRenewalTerms ? renewalText(p, def, period) : '',
      socialProof: p.trust.socialProof.enabled && p.trust.socialProof.verified ? p.trust.socialProof.text : '',
      testimonials: p.trust.testimonials.filter((q) => q.verified).map((q) => ({ quote: q.quote, author: q.author, role: q.role })),
    },
    checkout: {
      steps: steps.map((k, i) => ({ kind: k, label: STEP[k], fields: k === 'contact' && steps.includes('account') ? FIELDS.contact.slice(1) : FIELDS[k], cta: i === steps.length - 1 ? finalCta : 'Continue' })),
      payments: (p.checkout.expressFirst ? [...p.checkout.payments].sort((a, b) => Number(['apple-pay', 'google-pay', 'paypal'].includes(b)) - Number(['apple-pay', 'google-pay', 'paypal'].includes(a))) : p.checkout.payments).map((m) => PAY[m]),
      summary: tot && def ? [{ label: `${def.name}`, value: money(tot.subtotal, cur) }, ...(tot.discount ? [{ label: p.pricing.discount.label || 'Discount', value: `−${money(tot.discount, cur)}` }] : []), ...(tot.fees ? [{ label: 'Shipping & fees', value: money(tot.fees, cur) }] : [])] : [],
      totalLabel: def && def.trialDays > 0 ? 'Due today' : 'Total', total: tot ? money(tot.dueToday, cur) : '', progress: p.checkout.progressIndicator,
    },
    success: { title: def && def.trialDays > 0 ? 'Your trial has started' : 'Payment complete', body: `${def?.name ?? 'Your plan'} is active. A confirmation email is on its way.` },
    score: { overall: e.overall, band: band(e.overall).label, dims: DIMS.map((d) => ({ label: d.label, score: e.scores[d.id] })) },
    decisions: e.decisions.map((d) => ({ area: d.area, title: d.title, why: d.why, improvement: d.improvement, tradeoffs: d.tradeoffs, polarity: d.polarity, ethics: !!d.ethics, confidence: d.confidence, evidence: d.evidence, sources: d.sources.map((id) => sourceById(id)).filter(Boolean).map((x) => ({ title: x!.title, url: x!.url })) })),
  };
}
