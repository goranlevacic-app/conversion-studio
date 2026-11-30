// Audit an existing paywall from quick answers. The same answers drive the Figma plugin's
// "score this frame" feature (pre-filled from the selected layers). Answers are turned into a
// paywall model and scored by the normal engine. The result is only as good as the answers.
import type { Paywall, ExperienceKind, Market, PaymentMethod, StepKind } from './types';
import { base, plan, syncButtonToAccent } from './templates';
import { mergeCTA, uid } from '../engine/defaults';

export interface AuditAnswers {
  name: string;
  kind: ExperienceKind;
  device: 'desktop' | 'mobile';
  market: Market;
  currency: string;
  /** "Starter: Free, Team: 12, Business: 27" or "0, 12, 27" (monthly or one-off). */
  plans: string;
  recommended: number; // index into plans, -1 = none
  billing: 'monthly' | 'annual' | 'both' | 'one-time';
  savingsShown: boolean;
  trialDays: number;
  featureLines: 'none' | 'few' | 'many';
  comparisonTable: boolean;
  headline: string;
  benefits: number;
  ctaLabel: string;
  renewalTermsVisible: boolean;
  discount: 'none' | 'real-deadline' | 'countdown-no-deadline';
  fees: 'none' | 'upfront' | 'late';
  testimonials: 'none' | 'real' | 'unverified';
  socialProof: 'none' | 'verified' | 'unverified';
  guaranteeDays: number;
  cancelAnytimeClaim: boolean;
  cancelFlow: 'one-click' | 'multi-step' | 'contact-support';
  decline: 'neutral' | 'guilt' | 'none';
  checkoutSteps: number; // after the plan choice
  accountRequired: boolean;
  payments: PaymentMethod[];
  walletsFirst: boolean;
  preselectedAddOn: boolean;
  extraFields: number;
  inlineValidation: boolean;
  orderSummary: boolean;
  lowContrast: boolean;
}

export const DEFAULT_ANSWERS: AuditAnswers = {
  name: 'Audited paywall', kind: 'saas-paywall', device: 'desktop', market: 'global', currency: '€',
  plans: 'Starter: Free, Pro: 12, Business: 29', recommended: 1, billing: 'both', savingsShown: true, trialDays: 0,
  featureLines: 'few', comparisonTable: false, headline: '', benefits: 3, ctaLabel: 'Get started',
  renewalTermsVisible: false, discount: 'none', fees: 'none', testimonials: 'none', socialProof: 'none', guaranteeDays: 0,
  cancelAnytimeClaim: false, cancelFlow: 'one-click', decline: 'neutral', checkoutSteps: 3, accountRequired: false,
  payments: ['card'], walletsFirst: false, preselectedAddOn: false, extraFields: 0, inlineValidation: true, orderSummary: true, lowContrast: false,
};

/** Parse "Starter: Free, Team: 12" / "0; 12,50; 27" into names and prices. */
export function parsePlans(s: string): { name: string; price: number }[] {
  const parts = s.split(/[;\n]|,(?=\s*[A-Za-z€$£¥])|,(?=\s+\d)/).map((x) => x.trim()).filter(Boolean);
  return parts.slice(0, 8).map((part, i) => {
    const m = /^(.*?)[:=\-–]\s*(.+)$/.exec(part);
    const name = m ? m[1].trim() : `Plan ${i + 1}`;
    const raw = (m ? m[2] : part).trim();
    const price = /free|gratis|0(?![\d.,])/i.test(raw) && !/[1-9]/.test(raw) ? 0 : Number(raw.replace(/[^\d.,]/g, '').replace(/,(\d{1,2})$/, '.$1').replace(/,/g, '')) || 0;
    return { name: name || `Plan ${i + 1}`, price };
  });
}

const FEATURES = { none: 0, few: 4, many: 12 } as const;

export function answersToPaywall(a: AuditAnswers): Paywall {
  const p = base(a.kind, a.name || 'Audited paywall');
  p.market = a.market;
  p.platform = a.device === 'mobile' ? 'mobile-web' : a.kind === 'ecommerce-checkout' ? 'ecommerce' : 'saas';
  p.pricing.currency = a.currency || '€';
  const list = parsePlans(a.plans);
  p.pricing.model = a.billing === 'one-time' ? 'one-time' : list.some((x) => x.price === 0) ? 'freemium' : 'subscription';
  p.pricing.periods = a.billing === 'both' ? ['monthly', 'annual'] : a.billing === 'annual' ? ['annual'] : ['monthly'];
  p.pricing.defaultPeriod = a.billing === 'annual' || a.billing === 'both' ? 'annual' : 'monthly';
  p.pricing.showAnnualSavings = a.savingsShown;
  const nFeat = FEATURES[a.featureLines];
  p.plans = (list.length ? list : [{ name: 'Plan', price: 10 }]).map((x, i) => plan({
    name: x.name,
    monthly: a.billing === 'one-time' || a.billing === 'annual' ? 0 : x.price,
    // Unknown annual prices are assumed to equal 10× monthly (≈17% saving) only when savings are shown; otherwise 12×.
    annual: a.billing === 'both' ? Math.round(x.price * (a.savingsShown ? 10 : 12) * 100) / 100 : a.billing === 'annual' ? x.price : 0,
    lifetime: a.billing === 'one-time' ? x.price : 0,
    trialDays: x.price > 0 ? a.trialDays : 0,
    highlight: i === a.recommended,
    badge: i === a.recommended ? 'Recommended' : '',
    ctaLabel: x.price > 0 ? (a.trialDays > 0 ? `Start ${a.trialDays}-day free trial` : a.ctaLabel || 'Continue') : 'Start for free',
    features: Array.from({ length: nFeat }, (_, k) => `Feature ${k + 1}`),
  }));
  p.pricing.defaultPlanId = p.plans[Math.max(0, a.recommended)]?.id ?? p.plans[0].id;
  p.features = a.comparisonTable ? { enabled: true, rows: Array.from({ length: Math.max(4, nFeat) }, (_, k) => ({ id: uid(), label: `Feature ${k + 1}`, values: Object.fromEntries(p.plans.map((pl, j) => [pl.id, k <= j * 2 + 1])) })) } : { enabled: false, rows: [] };
  p.copy.headline = a.headline || 'Choose your plan';
  p.copy.valueProps = Array.from({ length: Math.max(0, Math.min(10, a.benefits)) }, (_, k) => `Benefit ${k + 1}`);
  p.copy.declineLabel = a.decline === 'none' ? '' : a.decline === 'guilt' ? 'No thanks, I prefer to pay more' : 'Not now';
  p.trust.showRenewalTerms = a.renewalTermsVisible;
  p.pricing.discount = { enabled: a.discount !== 'none', percent: 20, label: 'Offer', deadline: '', deadlineIsReal: a.discount === 'real-deadline', countdown: a.discount === 'countdown-no-deadline' };
  p.pricing.fees = a.fees === 'none' ? 0 : 5;
  p.pricing.feesShownUpfront = a.fees !== 'late';
  p.trust.testimonials = a.testimonials === 'none' ? [] : [{ id: uid(), quote: 'Customer quote', author: 'Customer', role: '', verified: a.testimonials === 'real' }];
  p.trust.socialProof = { enabled: a.socialProof !== 'none', text: 'Used by many teams', verified: a.socialProof === 'verified' };
  p.trust.guaranteeDays = a.guaranteeDays;
  p.trust.badges = ['secure-payment', ...(a.cancelAnytimeClaim ? ['cancel-anytime' as const] : [])];
  p.checkout.cancelFlow = a.cancelFlow;
  // Map a step count onto the standard step kinds.
  const order: StepKind[] = ['contact', 'payment', 'review', 'billing', 'shipping', 'account'];
  const n = Math.max(1, Math.min(6, a.checkoutSteps));
  const on = new Set(order.slice(0, n));
  if (a.accountRequired) on.add('account');
  p.checkout.steps = (['account', 'contact', 'shipping', 'billing', 'payment', 'review'] as StepKind[]).map((k) => ({ kind: k, enabled: on.has(k) }));
  p.checkout.accountRequired = a.accountRequired;
  p.checkout.guestCheckout = !a.accountRequired;
  p.checkout.payments = a.payments.length ? a.payments : ['card'];
  p.checkout.expressFirst = a.walletsFirst;
  p.checkout.addOns = a.preselectedAddOn ? [{ id: uid(), label: 'Add-on', price: 3, preselected: true }] : [];
  p.checkout.extraFields = a.extraFields;
  p.checkout.inlineValidation = a.inlineValidation;
  p.checkout.orderSummary = a.orderSummary ? 'collapsed' : 'none';
  p.style.layout = a.device === 'mobile' ? 'stacked' : 'cards';
  if (a.lowContrast) p.style.text = '#9a9aa2';
  p.cta = mergeCTA(p.cta, { copy: { label: a.ctaLabel || 'Continue' }, context: { platform: p.platform } });
  return syncButtonToAccent(p);
}
