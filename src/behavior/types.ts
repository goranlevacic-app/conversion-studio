// Behavioral testing domain model. Everything here is either MEASURED (events from
// real participants), REPORTED (participant answers), CALCULATED (published formula
// applied to known inputs), HEURISTIC (rule-based design assessment) or SIMULATED.

export type DataKind = 'measured' | 'reported' | 'calculated' | 'heuristic' | 'simulated';

export type EventType =
  | 'task-start' | 'stage-ready'
  | 'cta-visible' | 'cta-hidden'
  | 'pointer' // sampled pointer position (behavioural proxy only)
  | 'scroll'
  | 'cta-enter' | 'cta-leave' // pointer entered/left CTA bounds
  | 'cta-approach' // pointer came within the approach radius without entering
  | 'cta-focus' | 'cta-blur'
  | 'cta-down' | 'cta-activate' | 'cta-repeat' // repeat = click while busy / after activation
  | 'near-miss' // click just outside the CTA bounds
  | 'other-action' // click on a competing action
  | 'dead-click'
  | 'confirm-open' | 'confirm-cancel'
  | 'loading' | 'action-error'
  | 'flow-step' | 'field-focus' | 'field-input' | 'validation-error' | 'flow-back' | 'flow-cancel'
  | 'complete' | 'abandon'
  | 'tab-hidden' | 'tab-visible'
  | 'idle'; // pointer/keyboard idle while CTA visible (>= pause threshold)

export interface BEvent {
  t: number; // ms since task start (performance.now based)
  type: EventType;
  x?: number; // stage-relative px
  y?: number;
  d?: number; // duration (idle) or step index
  note?: string;
}

export interface Rect { x: number; y: number; w: number; h: number }

export interface DeviceInfo {
  input: 'mouse' | 'touch' | 'pen' | 'keyboard' | 'unknown';
  coarse: boolean;
  viewportW: number;
  viewportH: number;
}

export interface SurveyAnswers {
  clarity?: number; // 1–7
  confidence?: number;
  hesitation?: string; // optional free text (participant warned not to include personal data)
  understoodNext?: number;
  trust?: number;
  ease?: number;
}

export type Outcome = 'completed' | 'abandoned' | 'reversed' | 'interrupted';

export interface Session {
  id: string; // random, anonymous
  studyId: string;
  participant: string; // anonymous participant code (P-xxxx)
  variantId: string;
  variantName: string;
  order: number; // position within a within-subject sequence (0-based)
  startedAt: number; // epoch ms (for retention only)
  durationMs: number;
  hiddenMs: number; // time the tab was hidden (excluded from timings)
  outcome: Outcome;
  events: BEvent[];
  ctaRect: Rect | null; // last known CTA rect (stage coords)
  stage: { w: number; h: number };
  device: DeviceInfo;
  survey?: SurveyAnswers;
  flags: string[]; // e.g. 'tab-hidden', 'pointer-sampling-off'
}

export interface FlowConfig {
  steps: number; // completion steps after activation
  fieldsPerStep: number;
  requireAccount: boolean; // adds an account step
  validation: boolean; // enforce required/format validation
}

export interface Study {
  id: string;
  name: string;
  task: string;
  scenario: string;
  variantIds: string[];
  design: 'between' | 'within';
  flow: FlowConfig;
  consent: string;
  retentionDays: number;
  survey: boolean;
  recordPointer: boolean;
  createdAt: number;
}
