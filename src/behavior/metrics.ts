import type { BEvent, Session } from './types';
import { timeSummary, wilson, mean, sd, medianCI, type CI } from './bstats';

/** Active (tab-visible) milliseconds between two event timestamps. */
export function activeBetween(events: BEvent[], a: number, b: number): number {
  let hidden = 0, from: number | null = null;
  for (const e of events) {
    if (e.type === 'tab-hidden') from = e.t;
    if (e.type === 'tab-visible' && from !== null) {
      const s = Math.max(a, from), f = Math.min(b, e.t);
      if (f > s) hidden += f - s;
      from = null;
    }
  }
  return Math.max(0, b - a - hidden);
}

const first = (ev: BEvent[], type: BEvent['type'] | BEvent['type'][], after = -Infinity) =>
  ev.find((e) => (Array.isArray(type) ? type.includes(e.type) : e.type === type) && e.t >= after);

export interface SessionMetrics {
  timeToVisible: number; // ms from task start to CTA ≥50% in viewport
  timeToFirstInteraction: number; // from exposure
  timeToHover: number; // from exposure (pointer devices)
  timeToActivate: number; // exposure → activation
  interactionDuration: number; // pointer down → activation
  hesitationMs: number; // Σ pauses ≥2s while CTA visible, before activation (proxy)
  hesitationEpisodes: number; // hover-leave cycles + approaches before activation (proxy)
  timeToComplete: number; // activation → completion
  abandonTime: number; // start → abandon
  errors: { nearMiss: number; repeat: number; other: number; validation: number; actionError: number; total: number };
  deadClicks: number;
  reversals: number;
  activated: boolean;
  completed: boolean;
  abandoned: boolean;
  exposed: boolean;
}

export function sessionMetrics(s: Session): SessionMetrics {
  const ev = s.events;
  const vis = first(ev, 'cta-visible');
  const exp = vis?.t ?? NaN;
  const act = first(ev, 'cta-activate');
  const comp = first(ev, 'complete');
  const ab = first(ev, 'abandon');
  const fi = isFinite(exp) ? first(ev, ['cta-enter', 'cta-focus', 'cta-down', 'cta-activate'], exp) : undefined;
  const hov = isFinite(exp) ? first(ev, 'cta-enter', exp) : undefined;
  const actT = act?.t ?? Infinity;
  const downs = ev.filter((e) => e.type === 'cta-down' && e.t <= actT);
  const lastDown = downs[downs.length - 1];
  const pre = ev.filter((e) => e.t <= actT && e.t >= (isFinite(exp) ? exp : 0));
  const count = (t: BEvent['type']) => ev.filter((e) => e.type === t).length;
  const errors = { nearMiss: count('near-miss'), repeat: count('cta-repeat'), other: count('other-action'), validation: count('validation-error'), actionError: count('action-error'), total: 0 };
  errors.total = errors.nearMiss + errors.repeat + errors.other + errors.validation + errors.actionError;
  const ab2 = (x?: BEvent, y?: BEvent) => (x && y ? activeBetween(ev, x.t, y.t) : NaN);
  const start = ev[0];
  return {
    timeToVisible: vis && start ? activeBetween(ev, 0, vis.t) : NaN,
    timeToFirstInteraction: ab2(vis, fi),
    timeToHover: ab2(vis, hov),
    timeToActivate: ab2(vis, act),
    interactionDuration: act && lastDown && act.t - lastDown.t < 5000 ? act.t - lastDown.t : NaN,
    hesitationMs: pre.filter((e) => e.type === 'idle').reduce((x, e) => x + (e.d ?? 0), 0),
    hesitationEpisodes: pre.filter((e) => e.type === 'cta-leave' || e.type === 'cta-approach').length,
    timeToComplete: ab2(act, comp),
    abandonTime: ab ? activeBetween(ev, 0, ab.t) : NaN,
    errors,
    deadClicks: count('dead-click'),
    reversals: count('confirm-cancel') + count('flow-cancel') + count('flow-back'),
    activated: !!act,
    completed: s.outcome === 'completed',
    abandoned: s.outcome === 'abandoned' || s.outcome === 'reversed',
    exposed: !!vis,
  };
}

export interface Aggregate {
  n: number;
  participants: number;
  timeToActivate: CI;
  timeToComplete: CI;
  timeToVisible: CI;
  timeToHover: CI;
  hesitation: CI;
  completion: CI;
  abandonment: CI;
  activation: CI;
  errorSessions: CI; // share of sessions with ≥1 error
  errorsPerSession: number;
  reversals: number;
  funnel: { exposed: number; hovered: number; activated: number; completed: number };
  survey: Record<'clarity' | 'confidence' | 'understoodNext' | 'trust' | 'ease', { mean: number; sd: number; n: number }>;
  raw: { timeToActivate: number[]; timeToComplete: number[] };
}

export function aggregate(sessions: Session[]): Aggregate {
  const ms = sessions.map(sessionMetrics);
  const pick = (f: (m: SessionMetrics) => number) => ms.map(f).filter((x) => isFinite(x));
  const n = sessions.length;
  const q = (k: 'clarity' | 'confidence' | 'understoodNext' | 'trust' | 'ease') => {
    const v = sessions.map((s) => s.survey?.[k]).filter((x): x is number => typeof x === 'number');
    return { mean: mean(v), sd: sd(v), n: v.length };
  };
  const tA = pick((m) => m.timeToActivate), tC = pick((m) => m.timeToComplete);
  return {
    n,
    participants: new Set(sessions.map((s) => s.participant)).size,
    timeToActivate: timeSummary(tA),
    timeToComplete: timeSummary(tC),
    timeToVisible: timeSummary(pick((m) => m.timeToVisible)),
    timeToHover: timeSummary(pick((m) => m.timeToHover)),
    hesitation: medianCI(pick((m) => (m.activated ? m.hesitationMs : NaN))),
    completion: wilson(ms.filter((m) => m.completed).length, n),
    abandonment: wilson(ms.filter((m) => m.abandoned).length, n),
    activation: wilson(ms.filter((m) => m.activated).length, n),
    errorSessions: wilson(ms.filter((m) => m.errors.total > 0).length, n),
    errorsPerSession: n ? ms.reduce((s, m) => s + m.errors.total, 0) / n : NaN,
    reversals: ms.reduce((s, m) => s + m.reversals, 0),
    funnel: { exposed: ms.filter((m) => m.exposed).length, hovered: ms.filter((m) => isFinite(m.timeToHover)).length, activated: ms.filter((m) => m.activated).length, completed: ms.filter((m) => m.completed).length },
    survey: { clarity: q('clarity'), confidence: q('confidence'), understoodNext: q('understoodNext'), trust: q('trust'), ease: q('ease') },
    raw: { timeToActivate: tA, timeToComplete: tC },
  };
}
