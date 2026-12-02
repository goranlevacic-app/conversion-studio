// Paywall & checkout experience model. Framework-free and JSON-serialisable.
import type { CTAConfig, Platform } from '../engine/types';

export type ExperienceKind = 'saas-paywall' | 'app-paywall' | 'content-paywall' | 'ecommerce-checkout' | 'freemium-upgrade';
export type Period = 'monthly' | 'annual';
export type PricingModel = 'subscription' | 'freemium' | 'lifetime' | 'one-time';

export interface Plan {
  id: string;
  name: string;
  tagline: string;
  monthly: number; // price per month when billed monthly (0 = free)
  annual: number; // price per YEAR when billed annually
  lifetime: number; // one-off price (lifetime / one-time models)
  trialDays: number;
  features: string[];
  highlight: boolean; // visually recommended
  badge: string; // e.g. "Most popular"
  ctaLabel: string;
  compareAt: number; // reference ("was") price per period shown struck through; 0 = none
  priorLowest30d: number; // lowest price in the previous 30 days (EU price-reduction rule); 0 = unknown
}

export interface Pricing {
  model: PricingModel;
  currency: string; // display symbol of the base price book, e.g. '€'
  periods: Period[];
  defaultPeriod: Period;
  defaultPlanId: string;
  showAnnualSavings: boolean;
  perDayFraming: boolean; // "€0.27/day"
  taxIncluded: boolean;
  fees: number; // extra fees (shipping, service) added at checkout
  feesShownUpfront: boolean;
  discount: { enabled: boolean; percent: number; label: string; deadline: string; deadlineIsReal: boolean; countdown: boolean };
}

export interface FeatureRow { id: string; label: string; values: Record<string, boolean | string> }

export type BadgeKind = 'secure-payment' | 'money-back' | 'cancel-anytime' | 'privacy' | 'support' | 'reviews';
export interface Testimonial { id: string; quote: string; author: string; role: string; verified: boolean }

export interface Trust {
  badges: BadgeKind[];
  guaranteeDays: number;
  testimonials: Testimonial[];
  socialProof: { enabled: boolean; text: string; verified: boolean };
  showRenewalTerms: boolean;
}

export type StepKind = 'account' | 'contact' | 'shipping' | 'billing' | 'payment' | 'review';
export type PaymentMethod = 'card' | 'paypal' | 'apple-pay' | 'google-pay' | 'sepa' | 'klarna';

export interface Checkout {
  steps: { kind: StepKind; enabled: boolean }[];
  guestCheckout: boolean;
  accountRequired: boolean;
  payments: PaymentMethod[];
  expressFirst: boolean; // wallet buttons above the form
  addOns: { id: string; label: string; price: number; preselected: boolean }[];
  orderSummary: 'sticky' | 'collapsed' | 'none';
  inlineValidation: boolean;
  progressIndicator: boolean;
  autofill: boolean;
  extraFields: number; // optional fields beyond the essentials (e.g. phone, company, how did you hear)
  cancelFlow: 'one-click' | 'contact-support' | 'multi-step';
  /** EU: electronic withdrawal function (Art. 11a CRD) offered after purchase. */
  withdrawalButton?: boolean;
}

export interface Copy {
  eyebrow: string;
  headline: string;
  subheadline: string;
  valueProps: string[];
  declineLabel: string;
  lossFraming: 'none' | 'honest' | 'pressure';
}

export interface Style {
  layout: 'cards' | 'stacked' | 'table';
  theme: 'light' | 'dark';
  font: string;
  accent: string;
  bg: string;
  surface: string;
  text: string;
  radius: number;
  density: 'compact' | 'comfortable' | 'spacious';
  animation: 'none' | 'subtle' | 'lively';
  headlineSize: number;
}

export type Channel = 'any' | 'organic' | 'paid-search' | 'paid-social' | 'email' | 'referral' | 'app-store' | 'direct';
export interface Segment {
  id: string;
  name: string;
  channel: Channel;
  visitor: 'any' | 'new' | 'returning';
  intent: 'any' | 'low' | 'medium' | 'high';
  device: 'any' | 'mobile' | 'desktop';
  overrides: { headline?: string; subheadline?: string; defaultPlanId?: string; defaultPeriod?: Period; discountPercent?: number; trialDays?: number };
}

export interface Paywall {
  /** The project this design belongs to (missing = the first project). */
  projectId?: string;
  id: string;
  name: string;
  kind: ExperienceKind;
  platform: Platform;
  copy: Copy;
  plans: Plan[];
  pricing: Pricing;
  features: { enabled: boolean; rows: FeatureRow[] };
  trust: Trust;
  checkout: Checkout;
  style: Style;
  cta: CTAConfig;
  segments: Segment[];
  activeSegment: string; // segment id or 'base'
  /** Where the experience is sold; selects which consumer rules the ethics check cites. */
  market?: Market;
  /** Real-world results entered or imported by the user. Never generated. */
  measured?: Measured;
  /** Extra price books per country/region. The base price book is `plans` + `pricing`. */
  regions?: Region[];
  /** Marketing strategy notes: personas, value proposition, economics, funnel counts. Typed by the user. */
  strategy?: import('./strategy').Strategy;
  /** Set when the design was created by analysing a live page, pasted HTML or a Figma frame. */
  live?: import('../live/analyze').LiveReport;
}

export type Rounding = 'charm' | 'round' | 'exact';
export interface Region {
  id: string;
  name: string; // e.g. "United States"
  code: string; // ISO 4217, e.g. "USD"
  symbol: string; // e.g. "$"
  decimals: 0 | 2;
  market: Market;
  taxIncluded: boolean;
  rounding: Rounding;
  rate: number | null; // 1 base unit = rate × region unit; entered by the user, never fetched
  prices: Record<string, { monthly: number; annual: number; lifetime: number }>; // by plan id
}

export type Market = 'global' | 'eu' | 'uk' | 'us' | 'us-ca';
export const MARKET_LABEL: Record<Market, string> = { global: 'Global (no specific market)', eu: 'European Union', uk: 'United Kingdom', us: 'United States (federal)', 'us-ca': 'United States: California' };

export interface Measured {
  visitors: number;
  conversions: number; // purchases or trial starts, as defined by `metric`
  metric: string; // e.g. "Trial starts", "Purchases"
  source: string; // e.g. "Stripe export", "GA4", "Manual"
  period: string; // free text, e.g. "1–30 Nov 2026"
  updatedAt: number;
}
