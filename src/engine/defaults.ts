import type { CTAConfig, Weights } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10);

export const DEFAULT_WEIGHTS: Weights = {
  hierarchy: 15, copy: 15, context: 15, accessibility: 15,
  placement: 10, interaction: 10, trigger: 10, trust: 10,
};

export function defaultCTA(): CTAConfig {
  return {
    id: uid(),
    name: 'Variant A',
    context: {
      purpose: 'trial', platform: 'landing', placement: 'hero', journey: 'consideration',
      user: { visitor: 'first-time', experience: 'new', auth: 'anonymous', intent: 'medium', familiarity: 'low', trust: 'medium', commitment: 'low', a11yNeeds: [], input: 'mixed' },
      competingActions: 1, primaryCount: 1,
    },
    visual: {
      hierarchy: 'primary', variant: 'solid', layout: 'content', width: 220, height: 48, minTarget: 44,
      padX: 24, padY: 12, gap: 8, radius: 10, bg: '#2853e0', gradient: { enabled: false, to: '#6a3df0', angle: 135 },
      fg: '#ffffff', borderColor: '#2853e0', borderWidth: 0, borderStyle: 'solid',
      fontFamily: 'Inter, system-ui, sans-serif', fontSize: 16, fontWeight: 600, letterSpacing: 0, textTransform: 'none',
      icon: 'arrow-right', iconPos: 'right', iconSize: 18, shadow: 'sm',
      focusColor: '#1f42b5', focusWidth: 3, focusOffset: 2, surfaceBg: '#ffffff',
    },
    interaction: {
      hover: 'darken', pressScale: 0.97, durationMs: 160, easing: 'ease-out', loading: 'spinner',
      loadingLabel: 'Starting your trial…', successLabel: 'Trial started', errorLabel: 'Something went wrong — try again',
      successBehavior: 'inline', announceStatus: true, preventDoubleSubmit: true, respectReducedMotion: true,
      focusVisible: true, disabledReason: '', confirmStep: false, simulatedLatencyMs: 1200, simulatedOutcome: 'success',
    },
    copy: {
      label: 'Start my free trial', ariaLabel: '', supporting: 'No credit card required · Cancel anytime',
      valueProp: 'Full access to every feature for 14 days', dismissLabel: 'Maybe later', tone: 'friendly',
      personalization: 'first-person', urgency: 'none', urgencyText: '', locale: 'en',
      translations: { de: 'Kostenlos testen', fr: 'Commencer mon essai gratuit', es: 'Empezar mi prueba gratis', hr: 'Započni besplatno probno razdoblje' },
    },
    trigger: {
      rules: [{ id: uid(), type: 'page-load', op: 'is', value: true }], combinator: 'AND',
      delayMs: 0, durationMs: 0, frequencyCap: 0, dismissible: false, dismissBehavior: 'session', snoozeMs: 60000,
      appear: 'fade', priority: 1,
    },
  };
}

export function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

/** Deep-merge a partial patch into a CTA (used by presets & generator). */
export function mergeCTA(base: CTAConfig, patch: DeepPartial<CTAConfig>): CTAConfig {
  const out: any = clone(base);
  const walk = (t: any, p: any) => {
    for (const k of Object.keys(p)) {
      const v = p[k];
      if (v && typeof v === 'object' && !Array.isArray(v) && t[k] && typeof t[k] === 'object') walk(t[k], v);
      else t[k] = clone(v);
    }
  };
  walk(out, patch);
  return out;
}

export type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends any[] ? T[K] : DeepPartial<T[K]>) : T[K] };
