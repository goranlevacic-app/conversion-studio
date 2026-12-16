// Core domain model for CTA Intelligence Lab.
// Every module (scoring, a11y, triggers, export, generator) consumes these types,
// so they are kept framework-free and serialisable (JSON round-trips cleanly).

export type Purpose =
  | 'purchase' | 'lead' | 'registration' | 'subscription' | 'download' | 'booking'
  | 'contact' | 'navigation' | 'discovery' | 'trial' | 'activation' | 'onboarding'
  | 'account' | 'confirmation' | 'destructive';

export type Platform =
  | 'desktop-web' | 'mobile-web' | 'tablet' | 'native-mobile' | 'saas' | 'ecommerce'
  | 'landing' | 'email' | 'dashboard' | 'kiosk';

export type Placement =
  | 'hero' | 'header' | 'product-card' | 'pdp' | 'pricing' | 'form' | 'modal'
  | 'sticky-footer' | 'fab' | 'sidebar' | 'inline' | 'checkout' | 'empty-state'
  | 'notification' | 'onboarding';

export type Journey =
  | 'awareness' | 'discovery' | 'consideration' | 'evaluation' | 'decision'
  | 'conversion' | 'onboarding' | 'retention' | 're-engagement';

export type Level = 'low' | 'medium' | 'high';

export type A11yNeed = 'screen-reader' | 'low-vision' | 'motor' | 'reduced-motion' | 'keyboard-only' | 'cognitive';

export interface UserProfile {
  visitor: 'first-time' | 'returning';
  experience: 'new' | 'experienced';
  auth: 'anonymous' | 'authenticated';
  intent: Level;
  familiarity: Level;
  trust: Level;
  commitment: Level; // commitment the action asks of the user
  a11yNeeds: A11yNeed[];
  input: 'touch' | 'mouse' | 'keyboard' | 'mixed';
}

export interface ContextConfig {
  purpose: Purpose;
  platform: Platform;
  placement: Placement;
  journey: Journey;
  user: UserProfile;
  competingActions: number; // other visually prominent actions in the same view
  primaryCount: number; // number of primary-styled CTAs in the same view (incl. this one)
}

export type Hierarchy = 'primary' | 'secondary' | 'tertiary' | 'destructive';
export type Variant = 'solid' | 'outline' | 'ghost' | 'text';
export type LayoutMode = 'content' | 'fixed' | 'full';
export type IconName = 'none' | 'arrow-right' | 'chevron-right' | 'cart' | 'download' | 'lock' | 'check' | 'plus' | 'calendar' | 'mail' | 'trash' | 'play' | 'star' | 'user';

export interface VisualConfig {
  hierarchy: Hierarchy;
  variant: Variant;
  layout: LayoutMode;
  width: number; // px, used when layout = fixed
  height: number; // px
  minTarget: number; // px, minimum hit area (applied as min-width/min-height)
  padX: number;
  padY: number;
  gap: number; // icon/text gap
  radius: number;
  bg: string;
  gradient: { enabled: boolean; to: string; angle: number };
  fg: string;
  borderColor: string;
  borderWidth: number;
  borderStyle: 'solid' | 'dashed' | 'none';
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  letterSpacing: number; // em
  textTransform: 'none' | 'uppercase' | 'capitalize';
  icon: IconName;
  iconPos: 'left' | 'right';
  iconSize: number;
  shadow: 'none' | 'sm' | 'md' | 'lg';
  focusColor: string;
  focusWidth: number;
  focusOffset: number;
  surfaceBg: string; // background the CTA sits on (used for contrast + prominence)
}

export interface InteractionConfig {
  hover: 'darken' | 'lighten' | 'lift' | 'glow' | 'none';
  pressScale: number; // 0.9 - 1
  durationMs: number;
  easing: 'ease-out' | 'ease-in-out' | 'linear' | 'spring';
  loading: 'spinner' | 'dots' | 'progress' | 'none';
  loadingLabel: string;
  successLabel: string;
  errorLabel: string;
  successBehavior: 'inline' | 'toast' | 'navigate';
  announceStatus: boolean; // aria-live announcement of loading/success/error
  preventDoubleSubmit: boolean;
  respectReducedMotion: boolean;
  focusVisible: boolean;
  disabledReason: string; // explanation shown when disabled
  confirmStep: boolean; // requires a confirmation step (e.g. destructive)
  simulatedLatencyMs: number;
  simulatedOutcome: 'success' | 'error';
}

export type Tone = 'neutral' | 'friendly' | 'formal' | 'playful' | 'urgent';

export interface CopyConfig {
  label: string;
  ariaLabel: string; // optional override, empty = use visible label
  supporting: string; // microcopy under/near the button
  valueProp: string;
  dismissLabel: string; // label of the secondary/decline option (checked for confirmshaming)
  tone: Tone;
  personalization: 'none' | 'first-person' | 'second-person' | 'name';
  urgency: 'none' | 'genuine' | 'artificial';
  urgencyText: string;
  locale: string;
  translations: Record<string, string>;
  /** The user confirmed the template's supporting line and value proposition are true for their product. */
  claimsConfirmed?: boolean;
}

export type TriggerType =
  | 'page-load' | 'time-on-page' | 'scroll-depth' | 'section-visible' | 'inactivity'
  | 'form-fields' | 'previous-action' | 'product-selected' | 'cart-items'
  | 'onboarding-step' | 'exit-intent' | 'returning-visitor' | 'auth-status' | 'custom-event';

export interface TriggerRule {
  id: string;
  type: TriggerType;
  op: 'gte' | 'lte' | 'eq' | 'is';
  value: number | string | boolean;
}

export interface TriggerConfig {
  rules: TriggerRule[];
  combinator: 'AND' | 'OR';
  delayMs: number;
  durationMs: number; // 0 = stays until dismissed / acted on
  frequencyCap: number; // max impressions per session, 0 = unlimited
  dismissible: boolean;
  dismissBehavior: 'session' | 'forever' | 'snooze';
  snoozeMs: number;
  appear: 'none' | 'fade' | 'slide-up' | 'scale';
  priority: number; // higher wins when CTAs compete
}

export interface CTAConfig {
  id: string;
  name: string;
  context: ContextConfig;
  visual: VisualConfig;
  interaction: InteractionConfig;
  copy: CopyConfig;
  trigger: TriggerConfig;
}

export type Category =
  | 'hierarchy' | 'copy' | 'context' | 'accessibility' | 'placement' | 'interaction' | 'trigger' | 'trust';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

/**
 * Evidence level, kept deliberately explicit:
 * - standard:   normative requirement (e.g. WCAG success criterion)
 * - research:   published usability / behavioural research
 * - convention: platform guideline or established design convention
 * - hypothesis: plausible, but should be validated with your own users
 */
export type Evidence = 'standard' | 'research' | 'convention' | 'hypothesis';

export interface Finding {
  ruleId: string;
  category: Category;
  severity: Severity;
  evidence: Evidence;
  title: string;
  detail: string;
  suggestion: string;
  deduction: number; // points removed from the category score (0–100 scale)
  sources: string[]; // ids from data/sources
  wcag?: string; // e.g. "2.5.8 (AA)"
  fixLabel?: string;
  fix?: (c: CTAConfig) => CTAConfig;
}

export interface Strength {
  category: Category;
  title: string;
}

export type Weights = Record<Category, number>;

export interface CategoryScore {
  category: Category;
  score: number;
  findings: Finding[];
}

export interface Evaluation {
  overall: number;
  categories: CategoryScore[];
  findings: Finding[];
  strengths: Strength[];
  conflicts: Finding[];
  weights: Weights;
  /** Template claims still unconfirmed: the design is a draft and the overall is capped at DRAFT_CAP. */
  draft?: string[];
}
