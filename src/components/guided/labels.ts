// Plain-language labels for guided mode.
import type { CTAConfig, Platform, Placement, Purpose } from '../../engine/types';

export const PURPOSE_LABEL: Record<Purpose, string> = {
  purchase: 'Buy something', lead: 'Get contact details (lead)', registration: 'Sign up', subscription: 'Subscribe', download: 'Download',
  booking: 'Book or reserve', contact: 'Get in touch', navigation: 'Go to another page', discovery: 'Explore products', trial: 'Start a free trial',
  activation: 'Turn on a feature', onboarding: 'Next onboarding step', account: 'Open an account', confirmation: 'Confirm or save', destructive: 'Delete something',
};
export const PLATFORM_LABEL: Record<Platform, string> = {
  'desktop-web': 'Website (desktop)', 'mobile-web': 'Website (mobile)', tablet: 'Tablet', 'native-mobile': 'Mobile app', saas: 'Web app (SaaS)',
  ecommerce: 'Online shop', landing: 'Landing page', email: 'Email', dashboard: 'Dashboard', kiosk: 'Kiosk / touch screen',
};
export const PLACEMENT_LABEL: Record<Placement, string> = {
  hero: 'Top of the page (hero)', header: 'Navigation bar', 'product-card': 'Product card', pdp: 'Product page', pricing: 'Pricing table', form: 'End of a form',
  modal: 'Pop-up window', 'sticky-footer': 'Sticky bar at the bottom', fab: 'Floating button', sidebar: 'Sidebar', inline: 'Within the content', checkout: 'Checkout',
  'empty-state': 'Empty screen', notification: 'Notification', onboarding: 'Onboarding screen',
};

/** Pick a realistic preview scenario for the CTA's context. */
export function pickScenario(c: CTAConfig): string {
  const { purpose: p, placement: pl, platform: pf } = c.context;
  if (pf === 'dashboard') return 'dashboard';
  if (pl === 'checkout' || (p === 'purchase' && pl === 'sticky-footer')) return 'mobile-checkout';
  if (pl === 'pricing') return 'pricing';
  if (pl === 'empty-state' || p === 'activation') return 'empty';
  if (p === 'account') return 'banking';
  if (p === 'purchase' || p === 'discovery') return 'ecommerce';
  if (p === 'subscription') return 'paywall';
  if (p === 'registration' || p === 'confirmation') return 'registration';
  if (p === 'lead' || p === 'download' || p === 'contact') return 'leadgen';
  if (p === 'onboarding') return 'onboarding';
  if (pl === 'modal') return 'promo';
  return 'saas';
}

export const viewportFor = (c: CTAConfig) => (['mobile-web', 'native-mobile'].includes(c.context.platform) ? 'mobile' : c.context.platform === 'tablet' ? 'tablet' : 'desktop') as 'mobile' | 'tablet' | 'desktop';
