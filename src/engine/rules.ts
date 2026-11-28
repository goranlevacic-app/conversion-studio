// Rule registry. Each rule is a pure function (CTA -> Finding | null), so the
// engine is extensible: push a new Rule into RULES (or call registerRule) and
// it automatically participates in scoring, recommendations and reports.

import type { CTAConfig, Finding, Placement, Platform, Purpose, Journey, Strength } from './types';
import { contrast } from './color';
import { boundaryContrast, textContrast } from './accessibility';
import { effectiveSize, platformIsTouch } from './geometry';
import { mergeCTA } from './defaults';

export type Rule = (c: CTAConfig) => Finding | Finding[] | null;

const f = (x: Finding) => x;

// ---------- Knowledge tables (conventions; documented in README) ----------

/** How well a placement suits a purpose: 2 = natural fit, 1 = workable, 0 = poor. */
export const PLACEMENT_FIT: Partial<Record<Purpose, Partial<Record<Placement, 0 | 1 | 2>>>> = {
  purchase: { pdp: 2, 'product-card': 2, checkout: 2, 'sticky-footer': 2, pricing: 1, modal: 0, hero: 1, header: 0, notification: 0, 'empty-state': 0, fab: 0 },
  lead: { hero: 2, form: 2, inline: 2, sidebar: 1, modal: 1, 'sticky-footer': 1, checkout: 0, fab: 0 },
  registration: { form: 2, hero: 2, header: 1, modal: 1, checkout: 1, 'empty-state': 1, fab: 0 },
  subscription: { pricing: 2, inline: 2, hero: 1, modal: 1, sidebar: 1, 'sticky-footer': 1, checkout: 1, fab: 0 },
  download: { hero: 2, inline: 2, pdp: 1, sidebar: 1, modal: 0, fab: 0 },
  booking: { pdp: 2, hero: 2, 'sticky-footer': 2, form: 2, sidebar: 1, modal: 0 },
  contact: { header: 1, form: 2, sidebar: 2, fab: 1, inline: 1, hero: 1, modal: 0 },
  navigation: { header: 2, hero: 1, inline: 2, 'product-card': 1, sidebar: 2, modal: 0, 'sticky-footer': 0 },
  discovery: { hero: 2, 'product-card': 2, 'empty-state': 2, inline: 2, header: 1, modal: 0 },
  trial: { hero: 2, pricing: 2, header: 2, inline: 1, 'sticky-footer': 1, modal: 1, checkout: 0 },
  activation: { 'empty-state': 2, notification: 2, onboarding: 2, inline: 2, modal: 1, sidebar: 1, hero: 0 },
  onboarding: { onboarding: 2, modal: 1, 'empty-state': 2, 'sticky-footer': 2, form: 1, hero: 0 },
  account: { form: 2, hero: 2, onboarding: 2, header: 1, 'sticky-footer': 1, modal: 1 },
  confirmation: { form: 2, modal: 2, checkout: 2, 'sticky-footer': 1, hero: 0, header: 0 },
  destructive: { modal: 2, inline: 1, form: 1, sidebar: 1, hero: 0, header: 0, 'sticky-footer': 0, fab: 0, 'product-card': 0, pricing: 0 },
};

/** Journey stages where a purpose is a natural next step. */
export const JOURNEY_FIT: Record<Purpose, Journey[]> = {
  purchase: ['decision', 'conversion', 'retention'],
  lead: ['awareness', 'discovery', 'consideration', 'evaluation'],
  registration: ['consideration', 'evaluation', 'decision', 'conversion'],
  subscription: ['consideration', 'evaluation', 'decision', 'retention', 're-engagement'],
  download: ['awareness', 'discovery', 'consideration', 'evaluation'],
  booking: ['evaluation', 'decision', 'conversion'],
  contact: ['consideration', 'evaluation', 'decision', 'retention'],
  navigation: ['awareness', 'discovery', 'consideration'],
  discovery: ['awareness', 'discovery', 'consideration', 're-engagement'],
  trial: ['consideration', 'evaluation', 'decision'],
  activation: ['onboarding', 'retention', 're-engagement'],
  onboarding: ['onboarding'],
  account: ['decision', 'conversion', 'onboarding'],
  confirmation: ['conversion', 'decision', 'onboarding', 'retention'],
  destructive: ['retention', 'onboarding', 'conversion'],
};

const HIGH_COMMITMENT: Purpose[] = ['purchase', 'subscription', 'account', 'booking', 'destructive'];
const PLATFORM_PLACEMENT_BAD: Partial<Record<Platform, Placement[]>> = {
  'desktop-web': ['fab'], email: ['fab', 'sticky-footer', 'modal', 'notification', 'sidebar'], landing: ['fab'],
  kiosk: ['header', 'notification'], dashboard: ['hero'],
};

// ---------- Rules ----------

export const hierarchyRules: Rule[] = [
  (c) => {
    const v = c.visual;
    if (v.hierarchy === 'primary' && (v.variant === 'ghost' || v.variant === 'text'))
      return f({ ruleId: 'hier.weak-primary', category: 'hierarchy', severity: 'high', evidence: 'convention', title: 'Primary action uses a low-emphasis variant', detail: 'Ghost and text buttons sit at the lowest emphasis level; a primary CTA styled this way is easily overlooked.', suggestion: 'Use a filled (solid) style for the single primary action.', deduction: 30, sources: ['material-buttons'], fixLabel: 'Make it solid', fix: (x) => mergeCTA(x, { visual: { variant: 'solid' } }) });
    return null;
  },
  (c) => {
    const v = c.visual;
    if ((v.hierarchy === 'tertiary' || v.hierarchy === 'secondary') && v.variant === 'solid' && c.context.primaryCount >= 1 && c.context.competingActions > 0)
      return f({ ruleId: 'hier.secondary-solid', category: 'hierarchy', severity: 'medium', evidence: 'convention', title: `${v.hierarchy} action styled as solid`, detail: 'When a secondary action looks as heavy as the primary one, users must compare labels to find the main path.', suggestion: 'Use outline or ghost for secondary actions.', deduction: 15, sources: ['material-buttons', 'trustmary'], fixLabel: 'Use outline', fix: (x) => mergeCTA(x, { visual: { variant: 'outline' } }) });
    return null;
  },
  (c) => c.context.primaryCount > 1 && c.visual.hierarchy === 'primary'
    ? f({ ruleId: 'hier.multi-primary', category: 'hierarchy', severity: 'high', evidence: 'convention', title: `${c.context.primaryCount} primary CTAs compete in one view`, detail: 'Several equally prominent buttons dilute the visual hierarchy and increase decision effort.', suggestion: 'Keep one primary; demote the rest to secondary/tertiary.', deduction: 10 + Math.min(25, (c.context.primaryCount - 1) * 10), sources: ['trustmary', 'material-buttons'], fixLabel: 'Set 1 primary in view', fix: (x) => mergeCTA(x, { context: { primaryCount: 1 } }) })
    : null,
  (c) => c.context.competingActions >= 4
    ? f({ ruleId: 'hier.competing', category: 'hierarchy', severity: 'medium', evidence: 'hypothesis', title: `${c.context.competingActions} competing actions nearby`, detail: 'Many nearby actions raise cognitive load. Whether this hurts your conversion depends on the task — verify with testing.', suggestion: 'Remove or visually de-emphasise actions unrelated to this step.', deduction: 6 + Math.min(14, (c.context.competingActions - 3) * 3), sources: [] })
    : null,
  (c) => {
    if (c.visual.hierarchy !== 'primary' || c.visual.variant !== 'solid') return null;
    const bc = boundaryContrast(c);
    if (bc < 1.6) return f({ ruleId: 'hier.low-prominence', category: 'hierarchy', severity: 'medium', evidence: 'convention', title: 'Primary fill blends into the surface', detail: `Fill-to-surface contrast is ${bc.toFixed(2)}:1, so the button barely separates from the page.`, suggestion: 'Use a fill colour clearly distinct from the surface.', deduction: 18, sources: ['trustmary', 'wcag-non-text'] });
    return null;
  },
  (c) => {
    const s = effectiveSize(c);
    if (c.visual.hierarchy === 'primary' && s.height < 40 && !['header', 'product-card', 'notification'].includes(c.context.placement))
      return f({ ruleId: 'hier.small', category: 'hierarchy', severity: 'low', evidence: 'hypothesis', title: 'Primary CTA is compact for its placement', detail: `At ${Math.round(s.height)}px tall it may lose prominence against surrounding content.`, suggestion: 'Try 44–56px height for primary CTAs in open layouts.', deduction: 8, sources: [], fixLabel: 'Set height 48px', fix: (x) => mergeCTA(x, { visual: { height: 48 } }) });
    return null;
  },
  (c) => c.visual.hierarchy === 'destructive' && c.context.purpose !== 'destructive'
    ? f({ ruleId: 'hier.destructive-style', category: 'hierarchy', severity: 'high', evidence: 'convention', title: 'Destructive style on a non-destructive action', detail: 'Red/destructive styling signals danger; using it for positive actions confuses users.', suggestion: 'Use primary style.', deduction: 25, sources: ['apple-hig-buttons'], fixLabel: 'Use primary style', fix: (x) => mergeCTA(x, { visual: { hierarchy: 'primary' } }) })
    : null,
];

export const contextRules: Rule[] = [
  (c) => !JOURNEY_FIT[c.context.purpose].includes(c.context.journey)
    ? f({ ruleId: 'ctx.journey', category: 'context', severity: HIGH_COMMITMENT.includes(c.context.purpose) ? 'high' : 'medium', evidence: 'hypothesis', title: `“${c.context.purpose}” CTA at the ${c.context.journey} stage`, detail: `This action usually fits ${JOURNEY_FIT[c.context.purpose].join(', ')}. Asking for it at ${c.context.journey} may be premature, or too late.`, suggestion: 'Offer a lower-commitment step that matches the stage, and test it.', deduction: HIGH_COMMITMENT.includes(c.context.purpose) ? 30 : 18, sources: ['nng-get-started'] })
    : null,
  (c) => c.context.user.intent === 'low' && c.context.user.commitment === 'high'
    ? f({ ruleId: 'ctx.intent-commit', category: 'context', severity: 'high', evidence: 'hypothesis', title: 'High-commitment ask for low-intent users', detail: 'Users who are still browsing are less likely to take a big step. A smaller step (save, compare, try) may suit them better.', suggestion: 'Offer a low-commitment primary or a secondary path.', deduction: 25, sources: ['trustmary'] })
    : null,
  (c) => c.context.purpose === 'destructive' && c.visual.hierarchy !== 'destructive'
    ? f({ ruleId: 'ctx.destructive-style', category: 'context', severity: 'high', evidence: 'convention', title: 'Destructive action not styled as destructive', detail: 'Platform guidelines give irreversible actions a distinct destructive role so they aren’t confused with routine actions.', suggestion: 'Use the destructive style and require confirmation.', deduction: 25, sources: ['apple-hig-buttons'], fixLabel: 'Use destructive style', fix: (x) => mergeCTA(x, { visual: { hierarchy: 'destructive', bg: '#c62828', borderColor: '#c62828', fg: '#ffffff', gradient: { ...x.visual.gradient, enabled: false } } }) })
    : null,
  (c) => c.context.purpose === 'destructive' && !c.interaction.confirmStep
    ? f({ ruleId: 'ctx.destructive-confirm', category: 'context', severity: 'critical', evidence: 'convention', title: 'Irreversible action without a confirmation step', detail: 'A single click on an irreversible action risks errors. Offer undo or confirmation.', suggestion: 'Add a confirmation step that names the object, or support undo.', deduction: 35, sources: ['apple-hig-buttons'], fixLabel: 'Require confirmation', fix: (x) => mergeCTA(x, { interaction: { confirmStep: true } }) })
    : null,
  (c) => c.context.user.auth === 'authenticated' && (c.context.purpose === 'registration' || c.context.purpose === 'account')
    ? f({ ruleId: 'ctx.auth-reg', category: 'context', severity: 'high', evidence: 'convention', title: 'Sign-up CTA shown to signed-in users', detail: 'Authenticated users already have an account; this CTA is irrelevant to them.', suggestion: 'Add an auth-status = anonymous trigger condition.', deduction: 30, sources: [], fixLabel: 'Show to anonymous only', fix: (x) => mergeCTA(x, { trigger: { rules: [...x.trigger.rules.filter((r) => r.type !== 'auth-status'), { id: 'auth', type: 'auth-status', op: 'is', value: 'anonymous' }], combinator: 'AND' } }) })
    : null,
  (c) => c.context.platform === 'email' && (c.interaction.loading !== 'none' || c.interaction.hover !== 'none')
    ? f({ ruleId: 'ctx.email', category: 'context', severity: 'low', evidence: 'convention', title: 'Email clients ignore interactive states', detail: 'Most email clients strip scripts and many ignore :hover. Loading/success states happen on the landing page, not in the email.', suggestion: 'Use a table-based “bulletproof” button and design the landing page as the post-click step.', deduction: 6, sources: [] })
    : null,
  (c) => c.context.user.visitor === 'returning' && c.context.user.auth === 'authenticated' && c.copy.personalization === 'none'
    ? f({ ruleId: 'ctx.personalise', category: 'context', severity: 'low', evidence: 'hypothesis', title: 'Known user, generic message', detail: 'For returning signed-in users, referencing their state (e.g. “Resume your order”) may be more relevant. Test it.', suggestion: 'Try a contextual label that reflects what the user did before.', deduction: 6, sources: [] })
    : null,
  (c) => c.context.user.a11yNeeds.includes('cognitive') && (c.copy.urgency !== 'none' || analyzeLen(c) > 4)
    ? f({ ruleId: 'ctx.cognitive', category: 'context', severity: 'medium', evidence: 'convention', title: 'Audience with cognitive-access needs', detail: 'Plain, short, pressure-free copy is easier to process.', suggestion: 'Remove urgency and keep the label to 2–4 plain words.', deduction: 12, sources: ['nng-ui-copy'] })
    : null,
];

const analyzeLen = (c: CTAConfig) => c.copy.label.trim().split(/\s+/).filter(Boolean).length;

export const placementRules: Rule[] = [
  (c) => {
    const fit = PLACEMENT_FIT[c.context.purpose]?.[c.context.placement];
    if (fit === 0) return f({ ruleId: 'place.fit', category: 'placement', severity: 'high', evidence: 'convention', title: `${c.context.placement} is an unusual place for a ${c.context.purpose} CTA`, detail: 'Users look for this action where they make the related decision.', suggestion: `Consider ${Object.entries(PLACEMENT_FIT[c.context.purpose] || {}).filter(([, v]) => v === 2).map(([k]) => k).slice(0, 3).join(', ')}.`, deduction: 35, sources: ['baymard-checkout'] });
    if (fit === undefined) return f({ ruleId: 'place.fit-unknown', category: 'placement', severity: 'low', evidence: 'hypothesis', title: 'Uncommon placement for this purpose', detail: 'No established convention for this combination; validate with users.', suggestion: 'Test against a conventional placement.', deduction: 10, sources: [] });
    return null;
  },
  (c) => (PLATFORM_PLACEMENT_BAD[c.context.platform] || []).includes(c.context.placement)
    ? f({ ruleId: 'place.platform', category: 'placement', severity: 'medium', evidence: 'convention', title: `${c.context.placement} doesn’t suit ${c.context.platform}`, detail: c.context.platform === 'email' ? 'Email has no persistent or overlay UI.' : 'This pattern is a mobile/app convention and feels out of place here.', suggestion: 'Use an in-flow placement.', deduction: 20, sources: ['material-buttons'] })
    : null,
  (c) => c.context.placement === 'sticky-footer' && !platformIsTouch(c)
    ? f({ ruleId: 'place.sticky-desktop', category: 'placement', severity: 'low', evidence: 'hypothesis', title: 'Sticky footer on a pointer device', detail: 'Sticky bottom bars mainly help thumb reach on phones; on desktop they take up permanent space.', suggestion: 'Consider a sticky sidebar summary or an in-flow CTA on desktop.', deduction: 8, sources: [] })
    : null,
  (c) => c.context.placement === 'checkout' && c.visual.layout !== 'full' && platformIsTouch(c)
    ? f({ ruleId: 'place.checkout-full', category: 'placement', severity: 'low', evidence: 'convention', title: 'Checkout CTA not full-width on touch', detail: 'Full-width primary buttons are a common mobile checkout convention for reach and prominence.', suggestion: 'Use full width on small viewports.', deduction: 6, sources: ['baymard-checkout'], fixLabel: 'Use full width', fix: (x) => mergeCTA(x, { visual: { layout: 'full' } }) })
    : null,
  (c) => c.context.placement === 'fab' && c.copy.label.trim().split(/\s+/).length > 2
    ? f({ ruleId: 'place.fab-label', category: 'placement', severity: 'low', evidence: 'convention', title: 'Long label on a floating action button', detail: 'FABs are for a single, frequent action with a short (extended) label.', suggestion: 'Shorten to 1–2 words.', deduction: 6, sources: ['material-buttons'] })
    : null,
];

export const interactionRules: Rule[] = [
  (c) => c.interaction.durationMs > 400
    ? f({ ruleId: 'ix.slow', category: 'interaction', severity: 'medium', evidence: 'convention', title: `Transitions are slow (${c.interaction.durationMs}ms)`, detail: 'Feedback that takes longer than ~0.1 s stops feeling instantaneous; small-component transitions are usually kept short.', suggestion: 'Use 100–250ms for hover/press feedback.', deduction: 15, sources: ['nng-response-times', 'material-motion'], fixLabel: 'Set 160ms', fix: (x) => mergeCTA(x, { interaction: { durationMs: 160 } }) })
    : null,
  (c) => c.interaction.hover === 'none' && c.interaction.pressScale >= 1 && c.context.platform !== 'email'
    ? f({ ruleId: 'ix.no-feedback', category: 'interaction', severity: 'medium', evidence: 'research', title: 'No hover or press feedback', detail: 'Without immediate feedback users can’t tell the click registered.', suggestion: 'Add a subtle colour change or press scale.', deduction: 15, sources: ['nng-response-times'], fixLabel: 'Add hover + press', fix: (x) => mergeCTA(x, { interaction: { hover: 'darken', pressScale: 0.97 } }) })
    : null,
  (c) => c.interaction.loading === 'none' && c.interaction.simulatedLatencyMs > 1000 && c.context.platform !== 'email'
    ? f({ ruleId: 'ix.no-loading', category: 'interaction', severity: 'high', evidence: 'research', title: 'No loading state for a slow action', detail: `The action takes ~${(c.interaction.simulatedLatencyMs / 1000).toFixed(1)}s. Past 1 s users notice the delay; feedback keeps them oriented.`, suggestion: 'Show a spinner or progress label while processing.', deduction: 22, sources: ['nng-response-times'], fixLabel: 'Add spinner', fix: (x) => mergeCTA(x, { interaction: { loading: 'spinner' } }) })
    : null,
  (c) => ['purchase', 'subscription', 'booking', 'confirmation', 'lead', 'registration', 'account'].includes(c.context.purpose) && !c.interaction.preventDoubleSubmit
    ? f({ ruleId: 'ix.double', category: 'interaction', severity: 'high', evidence: 'convention', title: 'Double submission is possible', detail: 'Repeated clicks while processing can create duplicate orders or bookings.', suggestion: 'Ignore clicks while aria-busy.', deduction: 20, sources: ['baymard-checkout'], fixLabel: 'Prevent double submit', fix: (x) => mergeCTA(x, { interaction: { preventDoubleSubmit: true } }) })
    : null,
  (c) => !c.interaction.errorLabel.trim()
    ? f({ ruleId: 'ix.error', category: 'interaction', severity: 'medium', evidence: 'convention', title: 'No error state message', detail: 'If the action fails, users need to know what happened and what to do.', suggestion: 'Define an error message with a recovery step.', deduction: 12, sources: ['wcag-status'], fixLabel: 'Add error message', fix: (x) => mergeCTA(x, { interaction: { errorLabel: 'That didn’t work — please try again' } }) })
    : null,
  (c) => !c.interaction.successLabel.trim() && c.interaction.successBehavior !== 'navigate'
    ? f({ ruleId: 'ix.success', category: 'interaction', severity: 'medium', evidence: 'convention', title: 'No success confirmation', detail: 'Users need confirmation that the action completed.', suggestion: 'Add a success message or navigate to a confirmation view.', deduction: 12, sources: ['wcag-status'], fixLabel: 'Add success message', fix: (x) => mergeCTA(x, { interaction: { successLabel: 'Done' } }) })
    : null,
  (c) => c.interaction.pressScale < 0.92
    ? f({ ruleId: 'ix.press', category: 'interaction', severity: 'low', evidence: 'hypothesis', title: 'Exaggerated press animation', detail: 'Large scale changes can feel jumpy and shift layout perception.', suggestion: 'Use a press scale of 0.96–0.98.', deduction: 5, sources: [], fixLabel: 'Set 0.97', fix: (x) => mergeCTA(x, { interaction: { pressScale: 0.97 } }) })
    : null,
];

export const triggerRules: Rule[] = [
  (c) => {
    const onLoad = c.trigger.rules.some((r) => r.type === 'page-load') || c.trigger.rules.length === 0;
    if (['modal', 'notification'].includes(c.context.placement) && onLoad && c.trigger.delayMs < 5000)
      return f({ ruleId: 'trg.premature', category: 'trigger', severity: 'high', evidence: 'research', title: 'Overlay appears before users can get value', detail: 'NN/g advises against prompting before users have seen the content; Google also treats content-obscuring promotional dialogs as intrusive.', suggestion: 'Trigger after engagement (scroll depth, time on page) or keep it inline.', deduction: 35, sources: ['nng-popups', 'google-interstitials'], fixLabel: 'Trigger at 50% scroll', fix: (x) => mergeCTA(x, { trigger: { rules: [{ id: 'sd', type: 'scroll-depth', op: 'gte', value: 50 }], combinator: 'AND', delayMs: 0 } }) });
    return null;
  },
  (c) => ['modal', 'notification'].includes(c.context.placement) && !c.trigger.dismissible
    ? f({ ruleId: 'trg.not-dismissible', category: 'trigger', severity: 'critical', evidence: 'research', title: 'Overlay cannot be dismissed', detail: 'Forcing interaction with an overlay blocks the task and frustrates users.', suggestion: 'Provide a visible close control and Esc to dismiss.', deduction: 40, sources: ['nng-overlay', 'nng-popups'], fixLabel: 'Make dismissible', fix: (x) => mergeCTA(x, { trigger: { dismissible: true } }) })
    : null,
  (c) => ['modal', 'notification'].includes(c.context.placement) && c.trigger.frequencyCap === 0
    ? f({ ruleId: 'trg.no-cap', category: 'trigger', severity: 'medium', evidence: 'convention', title: 'No frequency cap', detail: 'Repeated prompts become nagging, a recognised deceptive pattern.', suggestion: 'Cap to 1 impression per session.', deduction: 18, sources: ['deceptive-design', 'nng-overlay'], fixLabel: 'Cap at 1/session', fix: (x) => mergeCTA(x, { trigger: { frequencyCap: 1 } }) })
    : null,
  (c) => c.trigger.rules.some((r) => r.type === 'exit-intent') && platformIsTouch(c)
    ? f({ ruleId: 'trg.exit-touch', category: 'trigger', severity: 'high', evidence: 'convention', title: 'Exit intent on touch devices', detail: 'Exit intent relies on the pointer leaving the viewport, so it won’t fire reliably on touch devices. Proxies like fast upward scrolls misfire.', suggestion: 'Use scroll depth or inactivity on touch.', deduction: 25, sources: [], fixLabel: 'Use inactivity instead', fix: (x) => mergeCTA(x, { trigger: { rules: x.trigger.rules.map((r) => (r.type === 'exit-intent' ? { ...r, type: 'inactivity', op: 'gte', value: 30 } : r)) } }) })
    : null,
  (c) => c.trigger.rules.some((r) => r.type === 'inactivity' && Number(r.value) < 10)
    ? f({ ruleId: 'trg.inactivity-short', category: 'trigger', severity: 'medium', evidence: 'hypothesis', title: 'Inactivity threshold is very short', detail: 'Users reading content are “inactive”. A short threshold interrupts reading.', suggestion: 'Use ≥30s inactivity.', deduction: 14, sources: ['nng-popups'] })
    : null,
  (c) => {
    const auth = c.trigger.rules.filter((r) => r.type === 'auth-status').map((r) => r.value);
    if (c.trigger.combinator === 'AND' && auth.includes('anonymous') && auth.includes('authenticated'))
      return f({ ruleId: 'trg.contradiction', category: 'trigger', severity: 'critical', evidence: 'standard', title: 'Contradictory trigger conditions', detail: 'Requires a user to be both anonymous AND authenticated, so it will never show.', suggestion: 'Remove one condition or switch to OR.', deduction: 50, sources: [], fixLabel: 'Switch to OR', fix: (x) => mergeCTA(x, { trigger: { combinator: 'OR' } }) });
    return null;
  },
  (c) => c.trigger.rules.some((r) => r.type === 'scroll-depth' && Number(r.value) > 80) && ['hero', 'header', 'pdp'].includes(c.context.placement)
    ? f({ ruleId: 'trg.scroll-hero', category: 'trigger', severity: 'medium', evidence: 'convention', title: 'Above-the-fold CTA gated behind deep scroll', detail: 'A hero/header CTA shown only after 80%+ scroll will be missed by most visitors.', suggestion: 'Show in-flow CTAs on load.', deduction: 18, sources: [] })
    : null,
  (c) => c.trigger.priority <= 0 && ['modal', 'notification'].includes(c.context.placement)
    ? f({ ruleId: 'trg.priority', category: 'trigger', severity: 'low', evidence: 'convention', title: 'Overlay has no priority set', detail: 'Without priority, several overlays (cookie banner, chat, promo) may stack.', suggestion: 'Set a priority and show one overlay at a time.', deduction: 5, sources: ['nng-overlay'] })
    : null,
  (c) => c.trigger.delayMs > 30000 && !['modal', 'notification'].includes(c.context.placement)
    ? f({ ruleId: 'trg.delay-inflow', category: 'trigger', severity: 'medium', evidence: 'hypothesis', title: 'In-flow CTA delayed by over 30s', detail: 'Delaying a non-intrusive CTA mostly hides it from people ready to act.', suggestion: 'Show in-flow CTAs immediately.', deduction: 12, sources: [], fixLabel: 'Remove delay', fix: (x) => mergeCTA(x, { trigger: { delayMs: 0 } }) })
    : null,
];

export const trustRules: Rule[] = [
  (c) => c.copy.urgency === 'artificial'
    ? f({ ruleId: 'trust.fake-urgency', category: 'trust', severity: 'critical', evidence: 'research', title: 'Artificial urgency / scarcity', detail: 'Fake countdowns and false scarcity are documented deceptive patterns (FTC 2022; Mathur et al. 2019). They erode trust and can create legal risk.', suggestion: 'Only state deadlines or stock levels that are real and verifiable.', deduction: 45, sources: ['ftc-dark-patterns', 'mathur-2019', 'deceptive-design'], fixLabel: 'Remove urgency', fix: (x) => mergeCTA(x, { copy: { urgency: 'none', urgencyText: '' } }) })
    : null,
  (c) => {
    const shame = [/i don'?t want/i, /i prefer (to )?(pay|miss|stay)/i, /i hate/i, /i like paying/i, /i don'?t care/i, /(stay|remain) (uninformed|broke)/i].some((r) => r.test(c.copy.dismissLabel));
    return shame ? f({ ruleId: 'trust.confirmshaming', category: 'trust', severity: 'high', evidence: 'research', title: 'Decline option uses confirmshaming', detail: `“${c.copy.dismissLabel}” guilt-trips users into accepting. It’s a recognised deceptive pattern.`, suggestion: 'Use a neutral decline such as “No thanks” or “Not now”.', deduction: 35, sources: ['deceptive-design', 'mathur-2019'], fixLabel: 'Use “No thanks”', fix: (x) => mergeCTA(x, { copy: { dismissLabel: 'No thanks' } }) }) : null;
  },
  (c) => (c.context.user.trust === 'low' || c.context.user.visitor === 'first-time') && HIGH_COMMITMENT.includes(c.context.purpose) && c.context.purpose !== 'destructive' && !c.copy.supporting.trim()
    ? f({ ruleId: 'trust.reassure', category: 'trust', severity: 'medium', evidence: 'hypothesis', title: 'No reassurance for a low-trust, high-commitment step', detail: 'First-time or low-trust users asked to pay or share data may hesitate. Trustmary recommends placing CTAs near social proof; Baymard documents checkout trust concerns.', suggestion: 'Add supporting text (security, cancellation, what happens next) or nearby social proof.', deduction: 18, sources: ['trustmary', 'baymard-checkout'], fixLabel: 'Add reassurance', fix: (x) => mergeCTA(x, { copy: { supporting: x.context.purpose === 'purchase' ? 'Secure checkout · Free returns within 30 days' : 'Cancel anytime · No hidden fees' } }) })
    : null,
  (c) => ['trial', 'subscription'].includes(c.context.purpose) && /free/i.test(c.copy.label) && !/card|cancel|no charge/i.test(c.copy.supporting)
    ? f({ ruleId: 'trust.free-terms', category: 'trust', severity: 'medium', evidence: 'convention', title: '“Free” without stating the terms', detail: 'If a free trial needs a card or auto-renews, hiding that is a recognised trust problem (FTC on hidden subscription terms).', suggestion: 'Say whether a card is needed and how to cancel.', deduction: 14, sources: ['ftc-dark-patterns'], fixLabel: 'Add terms line', fix: (x) => mergeCTA(x, { copy: { supporting: 'No credit card required · Cancel anytime' } }) })
    : null,
  (c) => c.copy.urgency === 'genuine' && !c.copy.urgencyText.trim()
    ? f({ ruleId: 'trust.urgency-vague', category: 'trust', severity: 'low', evidence: 'convention', title: 'Urgency without a concrete reason', detail: 'Genuine urgency is more credible when specific (“Sale ends 30 Nov”).', suggestion: 'State the real deadline or limit.', deduction: 6, sources: ['ftc-dark-patterns'] })
    : null,
  (c) => !c.copy.valueProp.trim() && ['lead', 'trial', 'subscription', 'registration', 'download'].includes(c.context.purpose)
    ? f({ ruleId: 'trust.value', category: 'trust', severity: 'medium', evidence: 'convention', title: 'No value proposition', detail: 'Users weigh what they get against what they give. State the benefit.', suggestion: 'Add a one-line benefit near the CTA.', deduction: 14, sources: ['trustmary'] })
    : null,
];

/** Extension point: user-defined rules appended at runtime. */
export const CUSTOM_RULES: Rule[] = [];
export const registerRule = (r: Rule) => CUSTOM_RULES.push(r);

export function strengthsOf(c: CTAConfig, findingsByCat: Record<string, number>): Strength[] {
  const s: Strength[] = [];
  const tc = textContrast(c);
  if (tc >= 7) s.push({ category: 'accessibility', title: `Excellent label contrast (${tc.toFixed(1)}:1, AAA)` });
  else if (tc >= 4.5) s.push({ category: 'accessibility', title: `Label contrast meets AA (${tc.toFixed(1)}:1)` });
  const sz = effectiveSize(c);
  if (Math.min(sz.width, sz.height) >= 44) s.push({ category: 'accessibility', title: 'Comfortable 44px+ touch target' });
  if (c.interaction.announceStatus && c.interaction.loading !== 'none') s.push({ category: 'interaction', title: 'Loading and result states are announced' });
  if (c.copy.urgency === 'none' && !/i don'?t/i.test(c.copy.dismissLabel)) s.push({ category: 'trust', title: 'No pressure tactics' });
  if (c.copy.supporting.trim()) s.push({ category: 'trust', title: 'Supporting microcopy reduces uncertainty' });
  if (PLACEMENT_FIT[c.context.purpose]?.[c.context.placement] === 2) s.push({ category: 'placement', title: `${c.context.placement} is a natural place for this action` });
  if (JOURNEY_FIT[c.context.purpose].includes(c.context.journey)) s.push({ category: 'context', title: `Fits the ${c.context.journey} stage` });
  if (c.visual.hierarchy === 'primary' && c.visual.variant === 'solid' && c.context.primaryCount === 1 && contrast(c.visual.bg, c.visual.surfaceBg) >= 3) s.push({ category: 'hierarchy', title: 'Single, clearly dominant primary action' });
  if (!findingsByCat.copy) s.push({ category: 'copy', title: 'Clear, specific, verb-led label' });
  return s;
}
