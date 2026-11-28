import type { TriggerConfig, TriggerRule, TriggerType } from './types';

/** Simulated session signals that trigger rules are evaluated against. */
export interface SessionState {
  timeOnPageS: number;
  scrollDepth: number; // 0-100
  sectionVisible: boolean;
  inactiveS: number;
  formFields: number;
  previousActions: string[];
  productSelected: boolean;
  cartItems: number;
  onboardingStep: number;
  exitIntent: boolean;
  returning: boolean;
  auth: 'anonymous' | 'authenticated';
  customEvents: string[];
  pageLoaded: boolean;
}

export const initialSession = (): SessionState => ({
  timeOnPageS: 0, scrollDepth: 0, sectionVisible: false, inactiveS: 0, formFields: 0, previousActions: [],
  productSelected: false, cartItems: 0, onboardingStep: 0, exitIntent: false, returning: false, auth: 'anonymous',
  customEvents: [], pageLoaded: true,
});

export const TRIGGER_META: Record<TriggerType, { label: string; kind: 'number' | 'bool' | 'text' | 'auth'; unit?: string; default: TriggerRule['value']; op: TriggerRule['op'] }> = {
  'page-load': { label: 'Initial page load', kind: 'bool', default: true, op: 'is' },
  'time-on-page': { label: 'Time on page', kind: 'number', unit: 's', default: 15, op: 'gte' },
  'scroll-depth': { label: 'Scroll depth', kind: 'number', unit: '%', default: 50, op: 'gte' },
  'section-visible': { label: 'Section visible', kind: 'bool', default: true, op: 'is' },
  inactivity: { label: 'User inactivity', kind: 'number', unit: 's', default: 30, op: 'gte' },
  'form-fields': { label: 'Completed form fields', kind: 'number', unit: 'fields', default: 2, op: 'gte' },
  'previous-action': { label: 'Previous user action', kind: 'text', default: 'viewed-pricing', op: 'is' },
  'product-selected': { label: 'Product selected', kind: 'bool', default: true, op: 'is' },
  'cart-items': { label: 'Cart items', kind: 'number', unit: 'items', default: 1, op: 'gte' },
  'onboarding-step': { label: 'Onboarding step completed', kind: 'number', unit: 'step', default: 1, op: 'gte' },
  'exit-intent': { label: 'Exit intent (pointer)', kind: 'bool', default: true, op: 'is' },
  'returning-visitor': { label: 'Returning visitor', kind: 'bool', default: true, op: 'is' },
  'auth-status': { label: 'Authentication status', kind: 'auth', default: 'anonymous', op: 'is' },
  'custom-event': { label: 'Custom app event', kind: 'text', default: 'feature_used', op: 'is' },
};

const cmp = (a: number, op: TriggerRule['op'], b: number) => (op === 'gte' ? a >= b : op === 'lte' ? a <= b : a === b);

export function ruleMatches(r: TriggerRule, s: SessionState): boolean {
  const n = Number(r.value);
  switch (r.type) {
    case 'page-load': return s.pageLoaded === Boolean(r.value);
    case 'time-on-page': return cmp(s.timeOnPageS, r.op, n);
    case 'scroll-depth': return cmp(s.scrollDepth, r.op, n);
    case 'section-visible': return s.sectionVisible === Boolean(r.value);
    case 'inactivity': return cmp(s.inactiveS, r.op, n);
    case 'form-fields': return cmp(s.formFields, r.op, n);
    case 'previous-action': return s.previousActions.includes(String(r.value));
    case 'product-selected': return s.productSelected === Boolean(r.value);
    case 'cart-items': return cmp(s.cartItems, r.op, n);
    case 'onboarding-step': return cmp(s.onboardingStep, r.op, n);
    case 'exit-intent': return s.exitIntent === Boolean(r.value);
    case 'returning-visitor': return s.returning === Boolean(r.value);
    case 'auth-status': return s.auth === r.value;
    case 'custom-event': return s.customEvents.includes(String(r.value));
  }
}

export function conditionsMet(t: TriggerConfig, s: SessionState): boolean {
  if (!t.rules.length) return true;
  return t.combinator === 'AND' ? t.rules.every((r) => ruleMatches(r, s)) : t.rules.some((r) => ruleMatches(r, s));
}

/** Display controller: delay, duration, frequency cap, dismissal, snooze. Pure reducer. */
export interface DisplayState {
  phase: 'waiting' | 'pending' | 'visible' | 'expired' | 'dismissed' | 'capped' | 'converted';
  impressions: number;
  matchedAtS: number | null;
  shownAtS: number | null;
  dismissedAtS: number | null;
  log: { t: number; msg: string }[];
}

export const initialDisplay = (): DisplayState => ({ phase: 'waiting', impressions: 0, matchedAtS: null, shownAtS: null, dismissedAtS: null, log: [] });

/** Advance the display state for the current session clock `now` (seconds). */
export function stepDisplay(d: DisplayState, t: TriggerConfig, s: SessionState, now: number): DisplayState {
  const met = conditionsMet(t, s);
  const log = (msg: string) => [...d.log, { t: now, msg }].slice(-40);
  switch (d.phase) {
    case 'waiting':
      if (!met) return d;
      if (t.frequencyCap > 0 && d.impressions >= t.frequencyCap) return { ...d, phase: 'capped', log: log(`Frequency cap (${t.frequencyCap}) reached`) };
      return { ...d, phase: 'pending', matchedAtS: now, log: log(`Conditions met${t.delayMs ? `, waiting ${t.delayMs / 1000}s delay` : ''}`) };
    case 'pending':
      if (!met) return { ...d, phase: 'waiting', matchedAtS: null, log: log('Conditions no longer met') };
      if (now - (d.matchedAtS ?? now) >= t.delayMs / 1000) return { ...d, phase: 'visible', shownAtS: now, impressions: d.impressions + 1, log: log(`CTA shown (impression ${d.impressions + 1})`) };
      return d;
    case 'visible':
      if (t.durationMs > 0 && now - (d.shownAtS ?? now) >= t.durationMs / 1000) return { ...d, phase: 'expired', dismissedAtS: now, log: log(`Auto-hidden after ${t.durationMs / 1000}s`) };
      return d;
    case 'expired':
    case 'dismissed':
      if (d.phase === 'dismissed' && t.dismissBehavior !== 'snooze') return d;
      if (now - (d.dismissedAtS ?? now) >= (d.phase === 'expired' ? 5 : t.snoozeMs / 1000)) {
        if (t.frequencyCap > 0 && d.impressions >= t.frequencyCap) return { ...d, phase: 'capped', log: log(`Frequency cap (${t.frequencyCap}) reached`) };
        return { ...d, phase: 'waiting', log: log('Eligible to reappear') };
      }
      return d;
    default:
      return d;
  }
}

export function dismiss(d: DisplayState, t: TriggerConfig, now: number): DisplayState {
  const how = t.dismissBehavior === 'forever' ? 'dismissed permanently' : t.dismissBehavior === 'snooze' ? `snoozed for ${t.snoozeMs / 1000}s` : 'dismissed for this session';
  return { ...d, phase: 'dismissed', dismissedAtS: now, log: [...d.log, { t: now, msg: `User ${how}` }].slice(-40) };
}

export function convert(d: DisplayState, now: number): DisplayState {
  return { ...d, phase: 'converted', log: [...d.log, { t: now, msg: 'User activated the CTA' }].slice(-40) };
}

export function describeRule(r: TriggerRule): string {
  const m = TRIGGER_META[r.type];
  if (m.kind === 'bool') return `${m.label}${r.value ? '' : ' (false)'}`;
  if (m.kind === 'auth') return `User is ${r.value}`;
  if (m.kind === 'text') return `${m.label}: “${r.value}”`;
  return `${m.label} ${r.op === 'gte' ? '≥' : r.op === 'lte' ? '≤' : '='} ${r.value}${m.unit === '%' ? '%' : ' ' + (m.unit ?? '')}`;
}
