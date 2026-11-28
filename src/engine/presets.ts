import type { CTAConfig } from './types';
import { defaultCTA, mergeCTA, uid, type DeepPartial } from './defaults';

export interface Preset { id: string; name: string; description: string; patch: DeepPartial<CTAConfig>; builtIn?: boolean }

export const BUILT_IN_PRESETS: Preset[] = [
  { id: 'saas-trial', name: 'SaaS free trial (hero)', description: 'Landing hero, first-person, no-card reassurance', builtIn: true, patch: {} },
  { id: 'ecom-add', name: 'E-commerce add to cart', description: 'Product page, dark fill, cart icon', builtIn: true, patch: {
    context: { purpose: 'purchase', platform: 'ecommerce', placement: 'pdp', journey: 'decision', user: { visitor: 'first-time', experience: 'new', auth: 'anonymous', intent: 'high', familiarity: 'medium', trust: 'medium', commitment: 'high', a11yNeeds: [], input: 'mixed' } },
    visual: { bg: '#111318', borderColor: '#111318', fg: '#ffffff', icon: 'cart', iconPos: 'left', radius: 6, layout: 'full', focusColor: '#2853e0' },
    copy: { label: 'Add to cart', supporting: 'Free returns within 30 days · Ships in 1–2 days', valueProp: 'In stock', personalization: 'none', tone: 'neutral', translations: { de: 'In den Warenkorb', fr: 'Ajouter au panier', es: 'Añadir al carrito', hr: 'Dodaj u košaricu' } },
    interaction: { loadingLabel: 'Adding…', successLabel: 'Added to cart', successBehavior: 'toast', simulatedLatencyMs: 700 },
  } },
  { id: 'mobile-checkout', name: 'Mobile checkout (sticky)', description: 'Full-width sticky pay button', builtIn: true, patch: {
    context: { purpose: 'purchase', platform: 'mobile-web', placement: 'sticky-footer', journey: 'conversion', user: { visitor: 'returning', experience: 'experienced', auth: 'authenticated', intent: 'high', familiarity: 'high', trust: 'high', commitment: 'high', a11yNeeds: [], input: 'touch' } },
    visual: { layout: 'full', height: 52, minTarget: 48, bg: '#15803d', borderColor: '#15803d', fg: '#ffffff', icon: 'lock', iconPos: 'left', radius: 12, focusColor: '#0b4a24' },
    copy: { label: 'Pay €84.90', supporting: 'Secure payment · You can review before we charge', personalization: 'none', tone: 'neutral', valueProp: '' },
    interaction: { loadingLabel: 'Processing payment…', successLabel: 'Payment complete', successBehavior: 'navigate', simulatedLatencyMs: 2200 },
    trigger: { rules: [{ id: 'r1', type: 'cart-items', op: 'gte', value: 1 }] },
  } },
  { id: 'newsletter-modal', name: 'Newsletter modal (respectful)', description: 'Scroll-triggered, capped, dismissible', builtIn: true, patch: {
    context: { purpose: 'subscription', platform: 'desktop-web', placement: 'modal', journey: 'consideration', user: { visitor: 'first-time', experience: 'new', auth: 'anonymous', intent: 'low', familiarity: 'low', trust: 'medium', commitment: 'low', a11yNeeds: [], input: 'mouse' } },
    visual: { bg: '#9f1239', borderColor: '#9f1239', fg: '#ffffff', icon: 'mail', iconPos: 'left' },
    copy: { label: 'Get the weekly digest', supporting: 'One email every Friday. Unsubscribe in one click.', valueProp: 'The 5 best reads of the week', dismissLabel: 'No thanks', personalization: 'none' },
    trigger: { rules: [{ id: 'r1', type: 'scroll-depth', op: 'gte', value: 60 }, { id: 'r2', type: 'auth-status', op: 'is', value: 'anonymous' }], combinator: 'AND', frequencyCap: 1, dismissible: true, appear: 'scale', priority: 2 },
  } },
  { id: 'dark-pattern', name: '⚠ Anti-pattern demo', description: 'Fake urgency, confirmshaming, page-load popup', builtIn: true, patch: {
    context: { purpose: 'subscription', platform: 'mobile-web', placement: 'modal', journey: 'awareness', user: { visitor: 'first-time', experience: 'new', auth: 'anonymous', intent: 'low', familiarity: 'low', trust: 'low', commitment: 'high', a11yNeeds: [], input: 'touch' }, primaryCount: 3, competingActions: 5 },
    visual: { bg: '#ff9f1c', borderColor: '#ff9f1c', fg: '#ffffff', height: 30, minTarget: 20, padY: 4, padX: 10, fontSize: 13, textTransform: 'uppercase', icon: 'none', focusWidth: 0 },
    copy: { label: 'SUBMIT!', supporting: '', valueProp: '', dismissLabel: "No, I don't want to save money", urgency: 'artificial', urgencyText: 'Offer ends in 04:59!', tone: 'urgent', personalization: 'none' },
    interaction: { focusVisible: false, loading: 'none', announceStatus: false, preventDoubleSubmit: false, durationMs: 600, respectReducedMotion: false, hover: 'none', pressScale: 1 },
    trigger: { rules: [{ id: 'r1', type: 'page-load', op: 'is', value: true }], dismissible: false, frequencyCap: 0, delayMs: 0, appear: 'slide-up' },
  } },
  { id: 'destructive', name: 'Delete project (destructive)', description: 'Confirmation, names the object', builtIn: true, patch: {
    context: { purpose: 'destructive', platform: 'saas', placement: 'modal', journey: 'retention', user: { visitor: 'returning', experience: 'experienced', auth: 'authenticated', intent: 'high', familiarity: 'high', trust: 'high', commitment: 'high', a11yNeeds: [], input: 'mouse' } },
    visual: { hierarchy: 'destructive', bg: '#b42318', borderColor: '#b42318', fg: '#ffffff', icon: 'trash', iconPos: 'left', focusColor: '#7a1410' },
    copy: { label: 'Delete project', supporting: 'This permanently deletes 24 files. This can’t be undone.', valueProp: '', dismissLabel: 'Cancel', personalization: 'none', tone: 'neutral' },
    interaction: { confirmStep: true, loadingLabel: 'Deleting…', successLabel: 'Project deleted' },
    trigger: { dismissible: true, frequencyCap: 1, rules: [{ id: 'r1', type: 'previous-action', op: 'is', value: 'clicked-delete' }] },
  } },
];

export function fromPreset(p: Preset, name?: string): CTAConfig {
  const c = mergeCTA(defaultCTA(), p.patch);
  c.id = uid();
  c.name = name ?? p.name;
  return c;
}
