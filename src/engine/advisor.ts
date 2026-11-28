// Contextual recommendation engine: answers What / Why / Who / Where / When / How / Next
// from the current configuration. Statements are tagged with their evidence level.

import type { CTAConfig, Evidence, Purpose } from './types';
import { PLACEMENT_FIT, JOURNEY_FIT } from './rules';
import { platformIsTouch } from './geometry';

export interface Answer { q: 'What' | 'Why' | 'Who' | 'Where' | 'When' | 'How' | 'Next'; text: string; evidence: Evidence; sources: string[] }

const NEXT: Record<Purpose, string> = {
  purchase: 'Show order confirmation with order number, delivery estimate and a clear path to track or edit the order; send a confirmation email.',
  lead: 'Confirm submission inline, set expectations (“We’ll email the guide within 5 minutes”), and avoid asking for more data immediately.',
  registration: 'Land the user in the product with one clear first task; verify email in the background rather than blocking.',
  subscription: 'Confirm plan, price, renewal date and how to cancel; send a receipt.',
  download: 'Start the download immediately, show file name/size, and offer a fallback link if it doesn’t start.',
  booking: 'Show booking details (date, time, location), add-to-calendar and how to reschedule/cancel.',
  contact: 'Confirm the message was sent and state expected response time and channel.',
  navigation: 'Load the destination fast and keep the user’s place (scroll/filter state) for the back button.',
  discovery: 'Show results immediately with easy filtering; preserve the path back.',
  trial: 'Drop users into a pre-populated workspace with a guided first action; tell them when the trial ends.',
  activation: 'Confirm the feature is on, show its first value moment, and show where to turn it off.',
  onboarding: 'Advance to the next step with visible progress; let users skip and return.',
  account: 'Confirm account creation and guide the first essential step (e.g. identity verification for banking).',
  confirmation: 'Show a success state that summarises what was confirmed and offers undo where possible.',
  destructive: 'Confirm what was deleted; offer undo for a short window or explain that it is permanent.',
};

export function advise(c: CTAConfig): Answer[] {
  const { context: x, copy, visual: v } = c;
  const u = x.user;
  const goodPlaces = Object.entries(PLACEMENT_FIT[x.purpose] || {}).filter(([, s]) => s === 2).map(([k]) => k);
  const stageOk = JOURNEY_FIT[x.purpose].includes(x.journey);
  const touch = platformIsTouch(c);
  const out: Answer[] = [];

  const lowCommitAlt = u.intent === 'low' && ['purchase', 'subscription', 'account', 'booking'].includes(x.purpose);
  out.push({ q: 'What', evidence: lowCommitAlt ? 'hypothesis' : 'convention', sources: lowCommitAlt ? ['trustmary'] : ['material-buttons'],
    text: x.purpose === 'destructive'
      ? 'A destructive-role button that names the object, plus a neutral cancel; never the default focused action.'
      : lowCommitAlt
        ? `A low-commitment primary (e.g. “Save for later”, “Compare plans”, “Try free”) with the ${x.purpose} action as secondary. Low-intent users rarely take big steps.`
        : `One solid primary ${x.purpose} CTA${x.competingActions ? `, with other actions demoted to outline/ghost` : ''}.` });

  out.push({ q: 'Why', evidence: copy.valueProp ? 'convention' : 'hypothesis', sources: ['trustmary'],
    text: copy.valueProp ? `Lead with the benefit: “${copy.valueProp}”. Keep it next to the button so users see the value at the moment they decide.` : 'No value proposition set. State in one line what the user gains, and what it costs them (time, money, data).' });

  out.push({ q: 'Who', evidence: 'convention', sources: [],
    text: `${u.visitor === 'first-time' ? 'First-time' : 'Returning'}, ${u.auth} ${u.experience} users with ${u.intent} intent and ${u.trust} trust${u.a11yNeeds.length ? `; design for ${u.a11yNeeds.join(', ')}` : ''}. ${u.auth === 'authenticated' ? 'Use what you know about them (state, history) rather than generic prompts.' : 'Assume no prior context: explain the action plainly.'} Targeting is based on behaviour and context, not demographics.` });

  out.push({ q: 'Where', evidence: 'convention', sources: x.purpose === 'purchase' ? ['baymard-checkout'] : [],
    text: `${goodPlaces.includes(x.placement) ? `“${x.placement}” fits.` : `Consider ${goodPlaces.slice(0, 3).join(', ') || 'an in-flow placement'} instead of “${x.placement}”.`} ${touch ? 'On touch, keep the primary CTA within thumb reach (lower half / sticky footer on long pages).' : 'On desktop, place it where the eye lands after reading the value proposition, typically right after or beside it.'}` });

  out.push({ q: 'When', evidence: ['modal', 'notification'].includes(x.placement) ? 'research' : 'hypothesis', sources: ['nng-popups'],
    text: ['modal', 'notification'].includes(x.placement)
      ? 'Only after the user has had a chance to get value (e.g. 50% scroll, a completed step), never during a critical task, at most once per session.'
      : stageOk ? 'Visible on load. This action matches the current journey stage.' : `This is early or late for ${x.purpose}. Show a stage-appropriate step first, then reveal this CTA after a qualifying action (e.g. product selected, form started).` });

  out.push({ q: 'How', evidence: 'standard', sources: ['wcag-target-min', 'wcag-contrast', 'apple-hig-a11y', 'material-a11y'],
    text: `≥4.5:1 label contrast, ${touch ? '≥44–48px' : '≥24px (44px preferred)'} target, visible focus ring, ${v.hierarchy === 'destructive' ? 'destructive role with confirmation' : 'feedback within ~100 ms'}, loading state if it takes over 1 s, and results announced via aria-live.` });

  out.push({ q: 'Next', evidence: 'convention', sources: x.purpose === 'purchase' ? ['baymard-checkout'] : ['wcag-status'], text: NEXT[x.purpose] });
  return out;
}
