// Smart CTA generator — a deterministic, rule-based natural-language parser.
// No external AI service is called. To plug in an LLM, implement GeneratorProvider
// and return the same GenerationResult shape (see README → "AI provider").

import type { CTAConfig, Platform, Placement, Purpose, Journey, Level } from './types';
import { defaultCTA, mergeCTA, uid } from './defaults';
import { bestTextOn, darken, lighten } from './color';
import { analyzeCopy } from './copy';

export interface GenerationResult {
  config: CTAConfig;
  variants: CTAConfig[];
  decisions: { area: string; decision: string; why: string }[];
  hypothesis: string;
  detected: string[];
}

export interface GeneratorProvider {
  generate(prompt: string, base?: CTAConfig): Promise<GenerationResult> | GenerationResult;
  refine(instruction: string, current: CTAConfig): Promise<{ config: CTAConfig; changes: string[] }> | { config: CTAConfig; changes: string[] };
}

const has = (s: string, ...words: (string | RegExp)[]) => words.some((w) => (typeof w === 'string' ? s.includes(w) : w.test(s)));

function detectPurpose(s: string): Purpose {
  const table: [Purpose, (string | RegExp)[]][] = [
    ['destructive', ['delete', 'remove account', 'close account', 'cancel subscription', 'deactivate', 'erase']],
    ['account', ['open a', 'open an', 'bank account', 'open account', 'create an account', 'create account']],
    ['purchase', ['buy', 'checkout', 'purchase', 'add to cart', 'order', 'pay ']],
    ['trial', ['trial', 'try free', 'try it']],
    ['subscription', ['subscribe', 'subscription', 'newsletter', 'paywall', 'premium', 'upgrade']],
    ['booking', ['book', 'reserv', 'appointment', 'schedule a']],
    ['lead', ['lead', 'demo', 'whitepaper', 'ebook', 'guide', 'quote']],
    ['download', ['download', 'install', 'get the app']],
    ['registration', ['sign up', 'signup', 'register', 'join']],
    ['contact', ['contact', 'talk to', 'support', 'call us', 'chat']],
    ['activation', ['activate', 'enable', 'turn on', 'feature']],
    ['onboarding', ['onboarding', 'setup', 'set up', 'first step']],
    ['confirmation', ['confirm', 'save changes', 'submit form']],
    ['discovery', ['explore', 'browse', 'discover', 'collection']],
    ['navigation', ['navigate', 'pricing page', 'learn more', 'see plans']],
  ];
  for (const [p, ws] of table) if (has(s, ...ws)) return p;
  return 'lead';
}

function detectPlatform(s: string): Platform {
  if (has(s, 'native', ' app', 'ios', 'android', 'mobile application', 'banking application')) return 'native-mobile';
  if (has(s, 'mobile', 'phone')) return 'mobile-web';
  if (has(s, 'tablet', 'ipad')) return 'tablet';
  if (has(s, 'email', 'newsletter campaign')) return 'email';
  if (has(s, 'kiosk')) return 'kiosk';
  if (has(s, 'dashboard', 'admin')) return 'dashboard';
  if (has(s, 'saas', 'web app')) return 'saas';
  if (has(s, 'shop', 'store', 'e-commerce', 'ecommerce')) return 'ecommerce';
  if (has(s, 'landing')) return 'landing';
  return 'desktop-web';
}

const DEFAULT_PLACEMENT: Record<Purpose, Placement> = {
  purchase: 'pdp', lead: 'form', registration: 'form', subscription: 'pricing', download: 'hero', booking: 'pdp', contact: 'form',
  navigation: 'header', discovery: 'hero', trial: 'hero', activation: 'empty-state', onboarding: 'onboarding', account: 'onboarding',
  confirmation: 'form', destructive: 'modal',
};
const DEFAULT_JOURNEY: Record<Purpose, Journey> = {
  purchase: 'decision', lead: 'consideration', registration: 'decision', subscription: 'decision', download: 'consideration', booking: 'decision',
  contact: 'evaluation', navigation: 'discovery', discovery: 'discovery', trial: 'evaluation', activation: 'onboarding', onboarding: 'onboarding',
  account: 'conversion', confirmation: 'conversion', destructive: 'retention',
};

function detectPlacement(s: string, purpose: Purpose, platform: Platform): Placement {
  const map: [Placement, string[]][] = [['sticky-footer', ['sticky']], ['modal', ['modal', 'popup', 'pop-up', 'dialog']], ['hero', ['hero', 'above the fold']], ['header', ['header', 'nav bar', 'navbar']], ['pricing', ['pricing']], ['product-card', ['product card']], ['pdp', ['product page', 'product detail']], ['checkout', ['checkout']], ['form', ['form']], ['empty-state', ['empty state']], ['fab', ['floating']], ['sidebar', ['sidebar']], ['notification', ['notification', 'banner']], ['onboarding', ['onboarding']]];
  for (const [p, ws] of map) if (has(s, ...ws)) return p;
  if ((platform === 'native-mobile' || platform === 'mobile-web') && ['purchase', 'booking', 'account'].includes(purpose)) return 'sticky-footer';
  return DEFAULT_PLACEMENT[purpose];
}

const INDUSTRY: { key: string; words: string[]; bg: string; why: string }[] = [
  { key: 'banking', words: ['bank', 'finance', 'fintech', 'insurance', 'invest'], bg: '#0b4fa8', why: 'A calm, saturated blue is a common convention in financial services; the colour itself is not proven to convert better.' },
  { key: 'health', words: ['health', 'clinic', 'medical', 'doctor', 'pharma'], bg: '#0f766e', why: 'Teal is a common healthcare convention and keeps strong contrast with white text.' },
  { key: 'ecommerce', words: ['shop', 'fashion', 'store', 'cart', 'product'], bg: '#111318', why: 'High-contrast dark fill stands out against varied product imagery.' },
  { key: 'saas', words: ['saas', 'software', 'b2b', 'platform', 'workspace'], bg: '#4f46e5', why: 'A brand-led accent distinct from body text and links.' },
  { key: 'travel', words: ['travel', 'hotel', 'flight', 'restaurant', 'table'], bg: '#c2410c', why: 'A warm accent contrasts with photography-heavy layouts.' },
  { key: 'media', words: ['news', 'magazine', 'paywall', 'article', 'podcast'], bg: '#9f1239', why: 'Editorial sites often use a single strong accent so the CTA stands out from text.' },
];

const LABELS: Record<Purpose, { label: string; alt: string[]; support: string; value: string }> = {
  account: { label: 'Open my account', alt: ['Open an account', 'Get started in 5 minutes', 'Check eligibility'], support: 'Takes about 5 minutes · Have your ID ready', value: 'A personal account with no monthly fee' },
  purchase: { label: 'Add to cart', alt: ['Buy now', 'Add to bag', 'Reserve in store'], support: 'Free returns within 30 days', value: 'In stock · Ships in 1–2 days' },
  trial: { label: 'Start my free trial', alt: ['Start free trial', 'Try it free for 14 days', 'See it in action'], support: 'No credit card required · Cancel anytime', value: 'Full access for 14 days' },
  subscription: { label: 'Subscribe for €9/month', alt: ['Subscribe now', 'Start reading', 'See plans'], support: 'Cancel anytime in two clicks', value: 'Unlimited access to every article' },
  booking: { label: 'Book a table', alt: ['Check availability', 'Reserve now', 'Book my table'], support: 'Free cancellation up to 24h before', value: 'Instant confirmation' },
  lead: { label: 'Get the free guide', alt: ['Send me the guide', 'Download the guide', 'Request a demo'], support: 'We’ll email it within 5 minutes. No spam.', value: '24-page practical checklist' },
  download: { label: 'Download the app', alt: ['Download PDF (2 MB)', 'Get it free', 'Install now'], support: 'Free · iOS and Android', value: 'Works offline' },
  registration: { label: 'Create account', alt: ['Create my account', 'Join for free', 'Sign up with email'], support: 'Free forever plan available', value: 'Save your progress across devices' },
  contact: { label: 'Talk to sales', alt: ['Book a call', 'Send message', 'Chat with us'], support: 'We reply within one business day', value: 'Get a tailored quote' },
  activation: { label: 'Turn on alerts', alt: ['Enable notifications', 'Connect calendar', 'Try this feature'], support: 'You can turn this off anytime in Settings', value: 'Never miss a payment' },
  onboarding: { label: 'Continue', alt: ['Set up my profile', 'Invite your team', 'Skip for now'], support: 'Step 2 of 4', value: 'Personalised in under a minute' },
  confirmation: { label: 'Save changes', alt: ['Confirm booking', 'Apply changes', 'Confirm'], support: '', value: '' },
  destructive: { label: 'Delete account', alt: ['Delete my account', 'Deactivate instead', 'Delete permanently'], support: 'This permanently removes your data after 30 days.', value: '' },
  discovery: { label: 'Explore the collection', alt: ['Shop new arrivals', 'Browse all', 'Find my style'], support: '', value: 'New pieces every week' },
  navigation: { label: 'View pricing', alt: ['See all plans', 'Compare plans', 'See features'], support: '', value: '' },
};

export function generate(prompt: string): GenerationResult {
  const s = ' ' + prompt.toLowerCase() + ' ';
  const detected: string[] = [];
  const purpose = detectPurpose(s); detected.push(`purpose: ${purpose}`);
  const platform = detectPlatform(s); detected.push(`platform: ${platform}`);
  const placement = detectPlacement(s, purpose, platform); detected.push(`placement: ${placement}`);
  const journey: Journey = has(s, 'first-time', 'first time', 'new user', 'new visitor') && purpose === 'account' ? 'decision' : DEFAULT_JOURNEY[purpose];
  const firstTime = has(s, 'first-time', 'first time', 'new user', 'new visitor', 'newcomer');
  const returning = has(s, 'returning', 'existing customer', 'loyal');
  const authed = has(s, 'logged in', 'signed in', 'existing customer', 'authenticated');
  const lowTrust = has(s, 'skeptic', 'low trust', 'cautious', 'bank', 'finance', 'health') || firstTime;
  const intent: Level = has(s, 'high intent', 'ready to buy', 'checkout') ? 'high' : has(s, 'browsing', 'low intent', 'just looking') ? 'low' : 'medium';
  const commitment: Level = ['purchase', 'subscription', 'account', 'destructive', 'booking'].includes(purpose) ? 'high' : ['trial', 'registration', 'lead'].includes(purpose) ? 'medium' : 'low';
  const a11y: CTAConfig['context']['user']['a11yNeeds'] = [];
  if (has(s, 'older', 'senior', 'elderly', 'low vision')) a11y.push('low-vision', 'motor');
  if (has(s, 'screen reader', 'blind')) a11y.push('screen-reader');
  if (has(s, 'cognitive', 'plain language')) a11y.push('cognitive');
  if (firstTime) detected.push('audience: first-time');
  if (returning) detected.push('audience: returning');
  if (authed) detected.push('auth: authenticated');
  if (a11y.length) detected.push(`a11y: ${a11y.join(', ')}`);

  const ind = INDUSTRY.find((i) => has(s, ...i.words));
  if (ind) detected.push(`industry: ${ind.key}`);
  const touch = ['native-mobile', 'mobile-web', 'tablet', 'kiosk'].includes(platform);
  const bg = purpose === 'destructive' ? '#c62828' : ind?.bg ?? '#2853e0';
  const height = platform === 'kiosk' ? 64 : touch ? 52 : 48;
  const minTarget = platform === 'kiosk' ? 60 : platform === 'native-mobile' ? 48 : touch ? 44 : 44;
  const fontSize = a11y.includes('low-vision') ? 18 : platform === 'kiosk' ? 20 : 16;
  const lab = LABELS[purpose];
  const personalization = has(s, 'formal', 'bank', 'legal', 'enterprise') ? 'none' : 'first-person';
  const label = personalization === 'none' && /\bmy\b/i.test(lab.label) ? lab.alt[0] : lab.label;

  const overlay = ['modal', 'notification'].includes(placement);
  const base = defaultCTA();
  const config = mergeCTA(base, {
    name: 'Generated',
    context: { purpose, platform, placement, journey, competingActions: overlay ? 1 : 1, primaryCount: 1,
      user: { visitor: returning ? 'returning' : 'first-time', experience: firstTime ? 'new' : 'experienced', auth: authed ? 'authenticated' : 'anonymous', intent, familiarity: firstTime ? 'low' : 'medium', trust: lowTrust ? 'low' : 'medium', commitment, a11yNeeds: Array.from(new Set(a11y)), input: touch ? 'touch' : 'mixed' } },
    visual: { hierarchy: purpose === 'destructive' ? 'destructive' : 'primary', variant: 'solid', layout: touch && ['sticky-footer', 'checkout', 'form', 'onboarding'].includes(placement) ? 'full' : 'content', height, minTarget, fontSize, padX: 24, padY: 12, radius: ind?.key === 'banking' ? 8 : 10, bg, borderColor: bg, fg: bestTextOn(bg), focusColor: darken(bg, 0.25), icon: purpose === 'destructive' ? 'trash' : purpose === 'purchase' ? 'cart' : purpose === 'download' ? 'download' : purpose === 'account' ? 'lock' : 'arrow-right', iconPos: ['destructive', 'purchase', 'download', 'account'].includes(purpose) ? 'left' : 'right', gradient: { enabled: false, to: lighten(bg, 0.2), angle: 135 } },
    interaction: { loading: platform === 'email' ? 'none' : 'spinner', hover: platform === 'email' ? 'none' : 'darken', confirmStep: purpose === 'destructive', loadingLabel: purpose === 'account' ? 'Setting up your application…' : 'Working on it…', successLabel: purpose === 'account' ? 'Application started' : 'Done', errorLabel: 'That didn’t work. Check your connection and try again.', announceStatus: true, preventDoubleSubmit: true, respectReducedMotion: true, focusVisible: true, disabledReason: ['form', 'checkout'].includes(placement) ? 'Complete the required fields to continue' : '' },
    copy: { label, supporting: lab.support, valueProp: lab.value, tone: personalization === 'none' ? 'formal' : 'friendly', personalization, urgency: 'none', urgencyText: '', dismissLabel: overlay ? 'No thanks' : 'Maybe later' },
    trigger: overlay
      ? { rules: [{ id: uid(), type: 'scroll-depth', op: 'gte', value: 50 }, ...(authed ? [] : [{ id: uid(), type: 'auth-status' as const, op: 'is' as const, value: 'anonymous' }])], combinator: 'AND', delayMs: 0, durationMs: 0, frequencyCap: 1, dismissible: true, dismissBehavior: 'session', snoozeMs: 60000, appear: 'fade', priority: 2 }
      : { rules: [{ id: uid(), type: 'page-load', op: 'is', value: true }], combinator: 'AND', delayMs: 0, durationMs: 0, frequencyCap: 0, dismissible: false, dismissBehavior: 'session', snoozeMs: 60000, appear: 'none', priority: 1 },
  });
  config.id = uid();

  const variants = lab.alt.filter((a) => a.toLowerCase() !== label.toLowerCase()).slice(0, 2).map((alt, i) => { const v = mergeCTA(config, { name: `Alt ${String.fromCharCode(66 + i)}: “${alt}”`, copy: { label: alt } }); v.id = uid(); return v; });
  const decisions = [
    { area: 'Copy', decision: `“${label}”`, why: `Verb-led and specific to ${purpose} (NN/g UI copy guidance).${personalization === 'first-person' ? ' First-person phrasing is a hypothesis to test, not a proven win.' : ' Neutral, formal phrasing fits the stated context.'}` },
    { area: 'Supporting text', decision: lab.support || '—', why: lowTrust ? 'First-time/low-trust users benefit from knowing effort, cost and reversibility up front (hypothesis — validate).' : 'Sets expectations about what happens next.' },
    { area: 'Visual', decision: `Solid ${purpose === 'destructive' ? 'destructive' : 'primary'} · ${bg} · ${fontSize}px/600`, why: ind?.why ?? 'High-emphasis filled style for the single primary action (Material emphasis levels).' },
    { area: 'Dimensions', decision: `${height}px tall, ≥${minTarget}px target${touch ? ', full-width on small screens' : ''}`, why: touch ? 'Meets Apple HIG 44pt / Material 48dp touch guidance and WCAG 2.5.8.' : 'Exceeds WCAG 2.5.8 (24px) and approaches 2.5.5 (44px).' },
    { area: 'Placement', decision: placement, why: touch && placement === 'sticky-footer' ? 'Sticky bottom keeps the action in thumb reach on long mobile forms.' : `Conventional location for ${purpose} actions.` },
    { area: 'Trigger', decision: overlay ? 'After 50% scroll, once per session, dismissible' : 'Visible on load', why: overlay ? 'NN/g: don’t interrupt before users can get value.' : 'In-flow CTAs should be available as soon as users are ready.' },
    { area: 'Interaction', decision: 'Spinner + status announcement, double-submit protection', why: 'NN/g response-time limits; WCAG 4.1.3 status messages.' },
    { area: 'Accessibility', decision: `Contrast-checked text (${bestTextOn(bg)}), 3px focus ring, reduced-motion respected`, why: 'WCAG 2.2 AA baseline.' },
  ];
  const hypothesis = `If we change the ${placement} CTA for ${firstTime ? 'first-time ' : ''}${platform} users from a generic label to “${label}” with supporting text “${lab.support}”, then the ${purpose} completion rate will increase, because users can predict the outcome and effort before tapping.`;
  return { config, variants, decisions, hypothesis, detected };
}

/** Apply a natural-language refinement to an existing config. Returns the list of changes made. */
export function refine(instruction: string, cur: CTAConfig): { config: CTAConfig; changes: string[] } {
  const s = instruction.toLowerCase();
  let c = cur;
  const changes: string[] = [];
  const apply = (patch: Parameters<typeof mergeCTA>[1], msg: string) => { c = mergeCTA(c, patch); changes.push(msg); };
  const COLORS: Record<string, string> = { red: '#c62828', green: '#15803d', blue: '#2853e0', purple: '#6d28d9', orange: '#c2410c', black: '#111318', teal: '#0f766e', pink: '#be185d', navy: '#1e3a8a', yellow: '#facc15', gray: '#4b5563', grey: '#4b5563' };
  for (const [name, hex] of Object.entries(COLORS)) if (new RegExp(`\\b${name}\\b`).test(s)) apply({ visual: { bg: hex, borderColor: hex, fg: bestTextOn(hex), focusColor: darken(hex, 0.3) } }, `Colour → ${name} (${hex}), text set to ${bestTextOn(hex)} for contrast`);
  if (has(s, 'bigger', 'larger', 'more prominent')) apply({ visual: { height: c.visual.height + 8, fontSize: c.visual.fontSize + 2, padX: c.visual.padX + 4 } }, 'Increased size');
  if (has(s, 'smaller', 'compact')) apply({ visual: { height: Math.max(36, c.visual.height - 8), fontSize: Math.max(13, c.visual.fontSize - 2), padX: Math.max(12, c.visual.padX - 4) } }, 'Reduced size (target size still enforced by checks)');
  if (has(s, 'round', 'pill')) apply({ visual: { radius: 999 } }, 'Pill shape');
  if (has(s, 'square', 'sharp')) apply({ visual: { radius: 2 } }, 'Square corners');
  if (has(s, 'outline')) apply({ visual: { variant: 'outline', borderWidth: 2, fg: c.visual.bg, borderColor: c.visual.bg } }, 'Outline variant');
  if (has(s, 'solid', 'filled')) apply({ visual: { variant: 'solid', fg: bestTextOn(c.visual.bg) } }, 'Solid variant');
  if (has(s, 'gradient')) apply({ visual: { gradient: { enabled: true, to: lighten(c.visual.bg, 0.25), angle: 135 } } }, 'Gradient fill');
  if (has(s, 'no icon', 'remove icon', 'without icon')) apply({ visual: { icon: 'none' } }, 'Removed icon');
  else if (has(s, 'icon', 'arrow')) apply({ visual: { icon: 'arrow-right', iconPos: 'right' } }, 'Added arrow icon');
  if (has(s, 'full width', 'full-width')) apply({ visual: { layout: 'full' } }, 'Full width');
  if (has(s, 'shadow', 'elevat')) apply({ visual: { shadow: 'md' } }, 'Added elevation');
  if (has(s, 'shorter', 'concise')) { const a = analyzeCopy(c).alternatives.sort((x, y) => x.length - y.length)[0]; if (a) apply({ copy: { label: a } }, `Shorter label → “${a}”`); }
  if (has(s, 'friendl', 'casual', 'warmer')) apply({ copy: { tone: 'friendly', personalization: 'first-person' } }, 'Friendlier tone (first-person)');
  if (has(s, 'formal', 'professional')) apply({ copy: { tone: 'formal', personalization: 'none', label: c.copy.label.replace(/\bmy\b/i, 'your') } }, 'More formal tone');
  if (has(s, 'urgent', 'urgency', 'scarcity')) apply({ copy: { urgency: 'genuine', tone: 'urgent' } }, 'Marked as genuine urgency. Add a real deadline in “Urgency text”; fake urgency is flagged as a dark pattern');
  if (has(s, 'returning')) apply({ context: { user: { ...c.context.user, visitor: 'returning', familiarity: 'high' } } }, 'Audience → returning visitors');
  if (has(s, 'mobile')) apply({ context: { platform: 'mobile-web', user: { ...c.context.user, input: 'touch' } }, visual: { minTarget: 44, height: Math.max(48, c.visual.height) } }, 'Platform → mobile web');
  if (has(s, 'sticky')) apply({ context: { placement: 'sticky-footer' } }, 'Placement → sticky footer');
  if (has(s, 'modal', 'popup')) apply({ context: { placement: 'modal' }, trigger: { dismissible: true, frequencyCap: 1 } }, 'Placement → modal (dismissible, 1/session)');
  if (has(s, 'accessible', 'accessibility', 'a11y')) apply({ visual: { minTarget: 48, focusWidth: 3, fg: bestTextOn(c.visual.bg) }, interaction: { announceStatus: true, respectReducedMotion: true, focusVisible: true } }, 'Strengthened accessibility defaults');
  const labelMatch = instruction.match(/(?:label|say|text)\s*(?:to|:)?\s*["“']([^"”']+)["”']/i);
  if (labelMatch) apply({ copy: { label: labelMatch[1] } }, `Label → “${labelMatch[1]}”`);
  if (!changes.length) changes.push('No recognised instruction. Try: “make it bigger”, “green”, “pill shape”, “outline”, “friendlier”, “shorter label”, “full width”, “for returning users”, “label to \"Book now\"”.');
  return { config: c, changes };
}

export const ruleBasedProvider: GeneratorProvider = { generate: (p) => generate(p), refine: (i, c) => refine(i, c) };
