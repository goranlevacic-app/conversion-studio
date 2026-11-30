import { contrast } from '../engine/color';
// Starting templates. Testimonials and social-proof numbers are deliberately placeholders:
// the scoring engine treats them as "not yet real" until the user marks them verified.
import type { Paywall, Plan, ExperienceKind } from './types';
import { defaultCTA, mergeCTA, uid } from '../engine/defaults';

export const plan = (p: Partial<Plan> & { name: string }): Plan => ({
  id: uid(), tagline: '', monthly: 0, annual: 0, lifetime: 0, trialDays: 0, features: [], highlight: false, badge: '', ctaLabel: '', compareAt: 0, priorLowest30d: 0, ...p,
});

export const PLACEHOLDER_QUOTE = { quote: 'Replace with a real quote from a customer who agreed to be featured.', author: 'Customer name', role: 'Role, company', verified: false };

export function base(kind: ExperienceKind, name: string): Paywall {
  const cta = mergeCTA(defaultCTA(), { name: 'Primary CTA', context: { purpose: 'subscription', placement: 'pricing', platform: 'saas' } });
  return {
    id: uid(), name, kind, platform: 'saas',
    copy: { eyebrow: '', headline: '', subheadline: '', valueProps: [], declineLabel: 'Not now', lossFraming: 'none' },
    plans: [],
    pricing: { model: 'subscription', currency: '€', periods: ['monthly', 'annual'], defaultPeriod: 'annual', defaultPlanId: '', showAnnualSavings: true, perDayFraming: false, taxIncluded: true, fees: 0, feesShownUpfront: true,
      discount: { enabled: false, percent: 20, label: 'Launch offer', deadline: '', deadlineIsReal: true, countdown: false } },
    features: { enabled: false, rows: [] },
    trust: { badges: ['secure-payment', 'cancel-anytime'], guaranteeDays: 0, testimonials: [], socialProof: { enabled: false, text: '', verified: false }, showRenewalTerms: true },
    checkout: { steps: [{ kind: 'account', enabled: false }, { kind: 'contact', enabled: true }, { kind: 'shipping', enabled: false }, { kind: 'billing', enabled: false }, { kind: 'payment', enabled: true }, { kind: 'review', enabled: true }],
      guestCheckout: true, accountRequired: false, payments: ['card', 'paypal', 'apple-pay', 'google-pay'], expressFirst: true, addOns: [], orderSummary: 'sticky', inlineValidation: true, progressIndicator: true, autofill: true, extraFields: 0, cancelFlow: 'one-click' },
    style: { layout: 'cards', theme: 'light', font: 'Inter, system-ui, sans-serif', accent: '#4f46e5', bg: '#f7f7fb', surface: '#ffffff', text: '#14151a', radius: 14, density: 'comfortable', animation: 'subtle', headlineSize: 34 },
    cta, segments: [], activeSegment: 'base',
  };
}

export interface PaywallTemplate { id: string; name: string; description: string; build: () => Paywall }

export const PAYWALL_TEMPLATES: PaywallTemplate[] = [
  { id: 'saas-3tier', name: 'SaaS pricing, 3 tiers', description: 'Monthly/annual toggle, recommended middle plan, comparison table', build: () => {
    const p = base('saas-paywall', 'SaaS pricing');
    const starter = plan({ name: 'Starter', tagline: 'For individuals', monthly: 0, annual: 0, features: ['3 projects', 'Basic reports', 'Community support'], ctaLabel: 'Start for free' });
    const team = plan({ name: 'Team', tagline: 'For growing teams', monthly: 14, annual: 144, trialDays: 14, highlight: true, badge: 'Most popular', features: ['Unlimited projects', 'Automated reports', 'Integrations', 'Priority support'], ctaLabel: 'Start 14-day free trial' });
    const biz = plan({ name: 'Business', tagline: 'For larger organisations', monthly: 32, annual: 324, features: ['Everything in Team', 'SSO & audit log', 'Advanced permissions', 'Dedicated success manager'], ctaLabel: 'Talk to sales' });
    p.plans = [starter, team, biz];
    p.pricing.defaultPlanId = team.id;
    p.copy = { eyebrow: 'Pricing', headline: 'Plans that grow with your team', subheadline: 'Start free. Upgrade when you need more. Cancel anytime.', valueProps: ['No credit card for the free plan', 'Switch plans anytime'], declineLabel: 'Not now', lossFraming: 'none' };
    p.features = { enabled: true, rows: [
      { id: uid(), label: 'Projects', values: { [starter.id]: '3', [team.id]: 'Unlimited', [biz.id]: 'Unlimited' } },
      { id: uid(), label: 'Automated reports', values: { [starter.id]: false, [team.id]: true, [biz.id]: true } },
      { id: uid(), label: 'Integrations', values: { [starter.id]: false, [team.id]: true, [biz.id]: true } },
      { id: uid(), label: 'SSO & audit log', values: { [starter.id]: false, [team.id]: false, [biz.id]: true } },
      { id: uid(), label: 'Support', values: { [starter.id]: 'Community', [team.id]: 'Priority', [biz.id]: 'Dedicated' } },
    ] };
    p.trust = { badges: ['secure-payment', 'cancel-anytime', 'privacy'], guaranteeDays: 30, testimonials: [{ id: uid(), ...PLACEHOLDER_QUOTE }], socialProof: { enabled: true, text: 'Used by [your number] teams', verified: false }, showRenewalTerms: true };
    p.cta = mergeCTA(p.cta, { copy: { label: 'Start 14-day free trial', supporting: 'No credit card required · Cancel anytime' } });
    return p;
  } },
  { id: 'app-paywall', name: 'Mobile app paywall', description: 'Annual vs monthly with free trial, value list, honest renewal terms', build: () => {
    const p = base('app-paywall', 'App paywall');
    p.platform = 'native-mobile';
    const monthly = plan({ name: 'Monthly', monthly: 7.99, annual: 0, features: [], ctaLabel: 'Continue' });
    const annual = plan({ name: 'Annual', monthly: 0, annual: 59.99, trialDays: 7, highlight: true, badge: 'Best value', ctaLabel: 'Start my 7-day free trial' });
    p.plans = [annual, monthly];
    p.pricing = { ...p.pricing, defaultPlanId: annual.id, periods: ['annual'], defaultPeriod: 'annual', perDayFraming: true };
    p.copy = { eyebrow: '', headline: 'Unlock all features', subheadline: 'Plan workouts, track progress and sync across devices.', valueProps: ['Unlimited custom plans', 'Progress insights', 'Sync on all devices', 'Offline mode'], declineLabel: 'Not now', lossFraming: 'none' };
    p.trust = { badges: ['cancel-anytime', 'secure-payment'], guaranteeDays: 0, testimonials: [], socialProof: { enabled: false, text: '', verified: false }, showRenewalTerms: true };
    p.checkout = { ...p.checkout, steps: p.checkout.steps.map((s) => ({ ...s, enabled: s.kind === 'payment' })), payments: ['apple-pay', 'google-pay'], orderSummary: 'none' };
    p.style = { ...p.style, theme: 'dark', bg: '#0f1020', surface: '#1a1b33', text: '#f4f4ff', accent: '#8b7cff', radius: 18, layout: 'stacked' };
    p.cta = mergeCTA(p.cta, { visual: { bg: '#8b7cff', borderColor: '#8b7cff', fg: '#0f1020', layout: 'full', height: 54, radius: 16 }, copy: { label: 'Start my 7-day free trial', supporting: '' }, context: { platform: 'native-mobile', placement: 'sticky-footer' } });
    return p;
  } },
  { id: 'content-paywall', name: 'News / content paywall', description: 'Metered article wall with two simple options', build: () => {
    const p = base('content-paywall', 'Content paywall');
    p.platform = 'desktop-web';
    const digital = plan({ name: 'Digital', monthly: 9, annual: 90, highlight: true, badge: '', features: ['Unlimited articles', 'App access', 'Newsletter archive'], ctaLabel: 'Subscribe' });
    const plus = plan({ name: 'Digital + Print', monthly: 19, annual: 190, features: ['Everything in Digital', 'Weekend print edition'], ctaLabel: 'Subscribe' });
    p.plans = [digital, plus];
    p.pricing.defaultPlanId = digital.id;
    p.copy = { eyebrow: 'You’ve read your 3 free articles this month', headline: 'Keep reading with independent journalism', subheadline: 'Subscribe for unlimited access. Cancel anytime online.', valueProps: [], declineLabel: 'Not now', lossFraming: 'none' };
    p.style = { ...p.style, font: 'Georgia, serif', accent: '#9f1239', bg: '#fbfaf7', radius: 6, layout: 'stacked', headlineSize: 30 };
    p.cta = mergeCTA(p.cta, { visual: { bg: '#9f1239', borderColor: '#9f1239', fg: '#ffffff', radius: 6 }, copy: { label: 'Subscribe', supporting: '' } });
    return p;
  } },
  { id: 'ecom-checkout', name: 'E-commerce checkout', description: 'Guest checkout, express wallets, order summary, fees shown up front', build: () => {
    const p = base('ecommerce-checkout', 'Checkout');
    p.platform = 'mobile-web';
    const item = plan({ name: 'Merino Crew Sweater', tagline: 'Size M · Charcoal', lifetime: 89, ctaLabel: 'Pay €89.00' });
    p.plans = [item];
    p.pricing = { ...p.pricing, model: 'one-time', periods: [], defaultPlanId: item.id, fees: 0, feesShownUpfront: true };
    p.copy = { eyebrow: 'Checkout', headline: 'Almost there', subheadline: 'Free delivery in 2–3 days · Free returns within 30 days', valueProps: [], declineLabel: 'Back to bag', lossFraming: 'none' };
    p.checkout = { ...p.checkout, steps: [{ kind: 'account', enabled: false }, { kind: 'contact', enabled: true }, { kind: 'shipping', enabled: true }, { kind: 'billing', enabled: false }, { kind: 'payment', enabled: true }, { kind: 'review', enabled: true }], payments: ['apple-pay', 'google-pay', 'paypal', 'card', 'klarna'], addOns: [{ id: uid(), label: 'Gift wrapping', price: 4, preselected: false }] };
    p.trust = { badges: ['secure-payment', 'money-back'], guaranteeDays: 30, testimonials: [], socialProof: { enabled: false, text: '', verified: false }, showRenewalTerms: false };
    p.style = { ...p.style, accent: '#111318', layout: 'stacked', radius: 10 };
    p.cta = mergeCTA(p.cta, { visual: { bg: '#111318', borderColor: '#111318', fg: '#ffffff', icon: 'lock', iconPos: 'left', layout: 'full' }, copy: { label: 'Pay €89.00', supporting: 'Secure payment · You won’t be charged until you confirm' }, context: { purpose: 'purchase', placement: 'checkout', platform: 'mobile-web' } });
    return p;
  } },
  { id: 'freemium-upgrade', name: 'Freemium upgrade prompt', description: 'In-product upgrade when a limit is reached', build: () => {
    const p = base('freemium-upgrade', 'Upgrade prompt');
    const free = plan({ name: 'Free', monthly: 0, annual: 0, features: ['5 boards', '1 GB storage'], ctaLabel: 'Stay on Free' });
    const pro = plan({ name: 'Pro', monthly: 10, annual: 96, highlight: true, badge: 'Recommended', features: ['Unlimited boards', '100 GB storage', 'Version history'], ctaLabel: 'Upgrade to Pro' });
    p.plans = [free, pro];
    p.pricing = { ...p.pricing, model: 'freemium', defaultPlanId: pro.id };
    p.copy = { eyebrow: 'You’ve used 5 of 5 boards', headline: 'Need more boards?', subheadline: 'Upgrade to Pro for unlimited boards. Your existing work stays exactly where it is.', valueProps: [], declineLabel: 'Maybe later', lossFraming: 'honest' };
    p.style = { ...p.style, layout: 'cards', accent: '#0f766e' };
    p.cta = mergeCTA(p.cta, { visual: { bg: '#0f766e', borderColor: '#0f766e', fg: '#ffffff' }, copy: { label: 'Upgrade to Pro', supporting: 'Cancel anytime · Prorated billing' }, context: { purpose: 'subscription', placement: 'modal' } });
    return p;
  } },
];

export function newPaywall(templateId = 'saas-3tier'): Paywall {
  const p = (PAYWALL_TEMPLATES.find((t) => t.id === templateId) ?? PAYWALL_TEMPLATES[0]).build();
  return syncButtonToAccent(p);
}

/** Make the main button use the design's accent colour (with readable text). */
export function syncButtonToAccent(p: Paywall): Paywall {
  const fg = contrast('#ffffff', p.style.accent) >= contrast('#111111', p.style.accent) ? '#ffffff' : '#111111';
  return { ...p, cta: mergeCTA(p.cta, { visual: { bg: p.style.accent, borderColor: p.style.accent, fg, focusColor: p.style.accent, surfaceBg: p.style.surface } }) };
}

export function blankPaywall(): Paywall {
  const p = base('saas-paywall', 'Blank paywall');
  const a = plan({ name: 'Plan', monthly: 10, annual: 100, ctaLabel: 'Choose plan', features: ['Describe a benefit'] });
  p.plans = [a];
  p.pricing.defaultPlanId = a.id;
  p.copy.headline = 'Your headline';
  p.copy.subheadline = 'One sentence on the value people get.';
  return p;
}
