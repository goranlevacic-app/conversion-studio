// Decision scoring for paywall & checkout experiences.
//
// Every significant decision becomes a "Decision" with a signed impact on one or more
// dimensions, an explanation, the principles behind it, an improvement, trade-offs and a
// confidence level. Dimension score = 65 + Σ impacts (clamped 0–100). Higher = better handled.
// scores.conversion is an internal composite kept for compatibility. It is never shown: a single
// "conversion" number reads as a forecast. The UI shows quality by area instead (Phase 0).

import type { Paywall } from './types';
import type { Evidence } from '../engine/types';
import { evaluate } from '../engine/scoring';
import { contrast } from '../engine/color';
import { analyzeCopy } from '../engine/copy';
import { isPaid, priceFor, enabledSteps } from './model';
import { detectDecoy } from './principles';
import { uid } from '../engine/defaults';
import { applyRegion, endings } from './regions';

const ctaOnPaywall = <T extends { copy: object }>(c: T): T => ({ ...c, copy: { ...c.copy, claimsConfirmed: true } });

export type Dim =
  | 'conversion' | 'hierarchy' | 'cognitive' | 'complexity' | 'accessibility' | 'trust' | 'pricing'
  | 'value' | 'cta' | 'emotion' | 'friction' | 'mobile' | 'checkout' | 'abandonment';

export const DIMS: { id: Dim; label: string; short: string; help: string }[] = [
  { id: 'hierarchy', label: 'Visual hierarchy', short: 'Hierarchy', help: 'Is it obvious what to look at first and which option is recommended?' },
  { id: 'cognitive', label: 'Cognitive load', short: 'Cognitive load', help: 'How much reading, comparing and remembering the page demands. Higher score = lighter load.' },
  { id: 'complexity', label: 'Decision complexity', short: 'Decision', help: 'Number and similarity of options, defaults and recommendations. Higher score = simpler decision.' },
  { id: 'accessibility', label: 'Accessibility', short: 'Accessibility', help: 'Contrast, targets, motion, labels: can everyone use it?' },
  { id: 'trust', label: 'Trust & credibility', short: 'Trust', help: 'Transparent terms, real proof, guarantees, absence of deceptive patterns.' },
  { id: 'pricing', label: 'Pricing psychology', short: 'Pricing', help: 'Anchors, framing, savings, discounts, used honestly.' },
  { id: 'value', label: 'Perceived value', short: 'Value', help: 'How clearly the benefits justify the price.' },
  { id: 'cta', label: 'CTA effectiveness', short: 'CTA', help: 'Clarity, prominence and accessibility of the primary action.' },
  { id: 'emotion', label: 'Emotional engagement', short: 'Emotion', help: 'Benefit-led, human, reassuring tone and visuals.' },
  { id: 'friction', label: 'Interaction friction', short: 'Friction', help: 'Effort to act: fields, validation, autofill. Higher score = less friction.' },
  { id: 'mobile', label: 'Mobile usability', short: 'Mobile', help: 'Layout, targets and payment options on small screens.' },
  { id: 'checkout', label: 'Checkout efficiency', short: 'Checkout', help: 'Steps, payment methods, summary, progress.' },
  { id: 'abandonment', label: 'Abandonment risk', short: 'Abandonment', help: 'Known abandonment causes: hidden costs, forced accounts, long flows. Higher score = lower risk.' },
];

export interface Decision {
  id: string;
  area: 'Plans' | 'Pricing' | 'Copy' | 'Trust' | 'CTA' | 'Checkout' | 'Style' | 'Audience';
  polarity: 'positive' | 'negative';
  impacts: Partial<Record<Dim, number>>;
  title: string;
  why: string;
  principles: string[]; // principle names
  sources: string[];
  improvement: string;
  tradeoffs: string;
  confidence: 'low' | 'medium' | 'high';
  evidence: Evidence;
  ethics?: boolean; // deceptive / non-compliant pattern
  fixLabel?: string;
  fix?: (p: Paywall) => Paywall;
}

export interface PaywallEvaluation {
  overall: number;
  /** Template placeholders still to fill in: the design is a draft, and the overall is capped at DRAFT_CAP. */
  draft?: string[];
  scores: Record<Dim, number>;
  decisions: Decision[];
  ethics: Decision[];
}

const SHAME = [/i don'?t want/i, /i prefer (to )?(pay|miss|stay)/i, /i hate/i, /i like paying/i, /i don'?t care/i, /no,? i('| wi)ll (stay|pay|miss)/i, /(stay|remain) (uninformed|broke|behind)/i];

type D = Omit<Decision, 'id'>;
const d = (x: D): Decision => ({ id: x.title, ...x });
const pos = (x: Omit<D, 'polarity'>) => d({ ...x, polarity: 'positive' });
const neg = (x: Omit<D, 'polarity'>) => d({ ...x, polarity: 'negative' });

export function decisions(p: Paywall): Decision[] {
  const out: Decision[] = [];
  const plans = p.plans;
  const paid = plans.filter(isPaid);
  const n = plans.length;
  const mobile = ['mobile-web', 'native-mobile'].includes(p.platform);
  const subscription = p.pricing.model === 'subscription' || p.pricing.model === 'freemium';
  const isCheckout = p.kind === 'ecommerce-checkout';
  const steps = enabledSteps(p);

  // ---------------- Plans & choice
  if (!isCheckout) {
    if (n >= 2 && n <= 3) out.push(pos({ area: 'Plans', impacts: { complexity: 12, cognitive: 6 }, title: `${n} plans: a manageable choice`, why: 'A small, differentiated set keeps comparison effort low while still offering a reference point.', principles: ['Hick’s Law', 'Choice overload'], sources: ['hick-1952', 'chernev-2015'], improvement: 'Keep plans clearly differentiated by who they’re for.', tradeoffs: 'Fewer plans can leave edge-case customers without a fit.', confidence: 'medium', evidence: 'research' }));
    if (n >= 5) out.push(neg({ area: 'Plans', impacts: { complexity: -20, cognitive: -12, mobile: -6 }, title: `${n} plans to compare`, why: 'Many similar options increase comparison effort and can lead to deferral, especially when preferences are uncertain.', principles: ['Hick’s Law', 'Choice overload'], sources: ['chernev-2015', 'scheibehenne-2010'], improvement: 'Reduce to 2–4 plans; move niche options to “Contact sales” or add-ons.', tradeoffs: 'Some customers lose an exact fit. Watch for downgrades or support requests.', confidence: 'medium', evidence: 'research', fixLabel: 'Keep first 3 plans', fix: (x) => ({ ...x, plans: x.plans.slice(0, 3) }) }));
    if (n === 1 && !isCheckout) out.push(neg({ area: 'Pricing', impacts: { pricing: -5 }, title: 'Single plan, no reference point', why: 'With one option, people judge the price against outside references you don’t control.', principles: ['Anchoring'], sources: ['tversky-1974'], improvement: 'Show billing alternatives (monthly vs annual) or a free/higher tier if genuinely offered.', tradeoffs: 'A second option adds a decision; one plan is simplest when the audience is homogeneous.', confidence: 'low', evidence: 'hypothesis' }));
    const hl = plans.filter((x) => x.highlight).length;
    if (n > 1 && hl === 1) out.push(pos({ area: 'Plans', impacts: { hierarchy: 12, complexity: 8 }, title: 'One clearly recommended plan', why: 'A recommended default reduces decision effort and signals what most customers choose.', principles: ['Defaults & choice architecture', 'Visual hierarchy'], sources: ['johnson-2012', 'material-buttons'], improvement: 'Recommend the plan most customers would choose for themselves, not just the priciest.', tradeoffs: 'A strong recommendation can feel pushy if it doesn’t match the visitor’s needs.', confidence: 'medium', evidence: 'research' }));
    if (n > 1 && hl === 0) out.push(neg({ area: 'Plans', impacts: { hierarchy: -10, complexity: -6 }, title: 'No plan is recommended', why: 'Without a recommendation people must compare everything themselves.', principles: ['Defaults & choice architecture'], sources: ['johnson-2012'], improvement: 'Highlight the plan that suits most customers.', tradeoffs: 'If segments differ a lot, a single recommendation may misfit some. Consider audience overrides.', confidence: 'medium', evidence: 'convention', fixLabel: 'Recommend default plan', fix: (x) => ({ ...x, plans: x.plans.map((pl) => ({ ...pl, highlight: pl.id === (x.pricing.defaultPlanId || x.plans[0].id) })) }) }));
    if (hl > 1) out.push(neg({ area: 'Plans', impacts: { hierarchy: -12, complexity: -6 }, title: `${hl} plans highlighted`, why: 'When several options are emphasised, none stands out.', principles: ['Visual hierarchy'], sources: ['material-buttons'], improvement: 'Highlight one plan only.', tradeoffs: 'None significant.', confidence: 'high', evidence: 'convention', fixLabel: 'Keep one highlight', fix: (x) => { let seen = false; return { ...x, plans: x.plans.map((pl) => { const h = pl.highlight && !seen; if (h) seen = true; return { ...pl, highlight: h }; }) }; } }));
    const prices = paid.map((x) => x.monthly || x.annual / 12 || x.lifetime).sort((a, b) => a - b);
    if (prices.length >= 2 && prices[prices.length - 1] / prices[0] >= 1.8) out.push(pos({ area: 'Pricing', impacts: { pricing: 8 }, title: 'A higher tier acts as a genuine anchor', why: 'Seeing a premium option first-hand makes mid-tier prices easier to judge.', principles: ['Anchoring'], sources: ['tversky-1974'], improvement: 'Make sure the top tier is a real, purchasable offer.', tradeoffs: 'An expensive anchor can scare away price-sensitive visitors if it dominates the layout.', confidence: 'medium', evidence: 'research' }));
    const decoy = detectDecoy(p);
    if (decoy) out.push(neg({ area: 'Plans', impacts: { trust: -4, complexity: -4 }, title: `“${decoy.decoy}” may act as a decoy`, why: `It costs nearly as much as “${decoy.target}” but includes less. Decoys can shift choices, but evidence in realistic settings is weak, and fake options feel manipulative.`, principles: ['Decoy effect'], sources: ['huber-1982', 'frederick-2014'], improvement: 'Only keep plans that are the best choice for some real customer. Otherwise remove or reprice.', tradeoffs: 'Removing it changes your anchor structure.', confidence: 'low', evidence: 'hypothesis' }));
    const maxF = Math.max(0, ...plans.map((x) => x.features.length));
    const rows = p.features.enabled ? p.features.rows.length : 0;
    if (rows > 12 || maxF > 10) out.push(neg({ area: 'Plans', impacts: { cognitive: -10, mobile: -4 }, title: `Long feature lists (${Math.max(rows, maxF)} lines)`, why: 'Many lines to compare increase reading load. Differences get lost among shared features.', principles: ['Choice overload', 'Cognitive load'], sources: ['chernev-2015', 'sweller-1988'], improvement: 'Show only differentiating features; collapse the rest behind “Compare all features”.', tradeoffs: 'Detail-seekers need the full list, so keep it reachable.', confidence: 'medium', evidence: 'research' }));
    if (paid.length && paid.every((x) => x.features.length >= 3 || rows >= 3)) out.push(pos({ area: 'Plans', impacts: { value: 6 }, title: 'Each paid plan lists what’s included', why: 'Concrete inclusions let people judge value without guessing.', principles: ['Perceived value'], sources: ['nng-ui-copy'], improvement: 'Lead with outcomes, not internal feature names.', tradeoffs: 'None significant.', confidence: 'medium', evidence: 'convention' }));
    if (p.features.enabled && mobile && n >= 3) out.push(neg({ area: 'Style', impacts: { mobile: -8 }, title: 'Wide comparison table on mobile', why: `${n}-column tables force horizontal scrolling or tiny text on phones.`, principles: ['Mobile usability'], sources: ['wcag-reflow'], improvement: 'Use per-plan feature lists on mobile and keep the table for larger screens.', tradeoffs: 'Side-by-side comparison is harder on mobile.', confidence: 'medium', evidence: 'convention' }));
  }

  // ---------------- Pricing presentation
  const annualOffered = p.pricing.periods.includes('annual') && paid.some((x) => x.annual > 0);
  if (annualOffered && p.pricing.showAnnualSavings) {
    const sv = paid.map((x) => priceFor(p, x, 'annual').savingsPct).filter((s) => s !== 0);
    if (sv.some((s) => s < 0)) out.push(neg({ area: 'Pricing', ethics: true, impacts: { trust: -20, pricing: -10 }, title: 'Annual “savings” claimed but annual costs more', why: 'At least one plan is more expensive per month when billed annually, so a savings claim would be false.', principles: ['Price framing'], sources: ['ftc-dark-patterns'], improvement: 'Fix the annual price or remove the savings label.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard', fixLabel: 'Hide savings label', fix: (x) => ({ ...x, pricing: { ...x.pricing, showAnnualSavings: false } }) }));
    else if (sv.some((s) => s > 0)) out.push(pos({ area: 'Pricing', impacts: { value: 8, pricing: 6 }, title: `Annual saving stated (up to ${Math.max(...sv)}%)`, why: 'Making the saving explicit helps people evaluate the commitment.', principles: ['Price framing', 'Perceived value'], sources: ['gourville-1998'], improvement: 'Show both the per-month equivalent and the annual total.', tradeoffs: 'Pushing annual plans raises upfront cost and refund requests if value isn’t proven yet.', confidence: 'medium', evidence: 'convention' }));
  }
  if (p.pricing.perDayFraming) out.push(pos({ area: 'Pricing', impacts: { pricing: 4, value: 3, trust: -2 }, title: 'Per-day price framing', why: 'Small daily amounts can make ongoing costs feel more manageable.', principles: ['Price framing'], sources: ['gourville-1998'], improvement: 'Keep the full billed amount equally visible (the preview always shows it).', tradeoffs: 'Can feel like spin if the total is hard to find; avoid for large one-off purchases.', confidence: 'low', evidence: 'research' }));
  const disc = p.pricing.discount;
  if (disc.enabled) {
    if (disc.countdown && !disc.deadlineIsReal) out.push(neg({ area: 'Pricing', ethics: true, impacts: { trust: -30, pricing: -10, emotion: -4 }, title: 'Countdown without a real deadline', why: 'Fake timers are a documented deceptive pattern (false urgency) and expose you to regulatory risk.', principles: ['Loss aversion (misuse)'], sources: ['ftc-dark-patterns', 'mathur-2019'], improvement: 'Only show a countdown for a real, enforced deadline, or remove it.', tradeoffs: 'Less pressure means a little less short-term urgency.', confidence: 'high', evidence: 'research', fixLabel: 'Remove countdown', fix: (x) => ({ ...x, pricing: { ...x.pricing, discount: { ...x.pricing.discount, countdown: false } } }) }));
    else if (disc.deadline && disc.deadlineIsReal) out.push(pos({ area: 'Pricing', impacts: { pricing: 5, emotion: 3 }, title: 'Real, dated offer', why: 'A genuine deadline helps people prioritise without misleading them.', principles: ['Price framing'], sources: ['ftc-dark-patterns'], improvement: 'State the end date plainly (“ends 30 Nov”).', tradeoffs: 'Discounts can anchor customers to the lower price at renewal.', confidence: 'medium', evidence: 'convention' }));
  }
  for (const pl of plans) {
    if (pl.compareAt > 0 && pl.priorLowest30d > 0 && pl.priorLowest30d < pl.compareAt) out.push(neg({ area: 'Pricing', ethics: true, impacts: { trust: -18, pricing: -8 }, title: `“${pl.name}”: reference price above the 30-day low`, why: `The struck-through price (${p.pricing.currency}${pl.compareAt}) is higher than the lowest price in the last 30 days (${p.pricing.currency}${pl.priorLowest30d}). For goods sold in the EU, the prior price must be that 30-day low; elsewhere it is likely misleading.`, principles: ['Anchoring (misuse)'], sources: ['eu-pid-6a'], improvement: `Use ${p.pricing.currency}${pl.priorLowest30d} as the reference price.`, tradeoffs: 'The discount looks smaller but is honest.', confidence: 'high', evidence: 'standard', fixLabel: 'Use 30-day low', fix: (x) => ({ ...x, plans: x.plans.map((y) => (y.id === pl.id ? { ...y, compareAt: y.priorLowest30d } : y)) }) }));
    else if (pl.compareAt > 0 && !pl.priorLowest30d) out.push(neg({ area: 'Pricing', impacts: { trust: -5 }, title: `“${pl.name}”: reference price not documented`, why: 'A struck-through price needs a verifiable basis (for goods in the EU: the lowest price in the prior 30 days).', principles: ['Anchoring'], sources: ['eu-pid-6a'], improvement: 'Enter the lowest price of the previous 30 days so the tool can check it.', tradeoffs: 'None.', confidence: 'medium', evidence: 'standard' }));
  }
  const fees = p.pricing.fees > 0;
  if (fees && !p.pricing.feesShownUpfront) out.push(neg({ area: 'Pricing', ethics: true, impacts: { abandonment: -25, trust: -12, checkout: -8 }, title: 'Extra fees appear late', why: 'Unexpected extra costs are the most-cited reason for abandoning checkout in Baymard’s surveys, and drip pricing is widely treated as deceptive.', principles: ['Risk perception & trust'], sources: ['baymard-abandon', 'baymard-reduce'], improvement: 'Show fees (shipping, service, tax) next to the price from the start.', tradeoffs: 'The headline price looks higher, but it’s the real one.', confidence: 'high', evidence: 'research', fixLabel: 'Show fees up front', fix: (x) => ({ ...x, pricing: { ...x.pricing, feesShownUpfront: true } }) }));
  else out.push(pos({ area: 'Pricing', impacts: { abandonment: 10, checkout: 5, trust: 4 }, title: fees ? 'Fees shown up front' : 'No surprise costs', why: 'Price transparency removes the most common abandonment reason.', principles: ['Risk perception & trust'], sources: ['baymard-abandon'], improvement: p.pricing.taxIncluded ? 'Keep stating “incl. VAT” where relevant.' : 'State whether tax is included.', tradeoffs: 'None.', confidence: 'high', evidence: 'research' }));

  // ---------------- Trials & renewal
  const trial = plans.some((x) => x.trialDays > 0 && isPaid(x));
  if (trial && !p.trust.showRenewalTerms) out.push(neg({ area: 'Trust', ethics: true, impacts: { trust: -28, abandonment: -4 }, title: 'Free trial without renewal terms', why: 'Not disclosing that a trial converts to a paid subscription is a core concern of negative-option and auto-renewal rules (e.g. many US state laws, EU consumer law), even after the FTC “click-to-cancel” rule was vacated.', principles: ['Risk perception & trust'], sources: ['ftc-c2c-vacated', 'ftc-dark-patterns'], improvement: 'Show the price, renewal date and how to cancel next to the trial CTA.', tradeoffs: 'Some people decide not to start the trial. They would likely have churned or disputed the charge anyway.', confidence: 'high', evidence: 'standard', fixLabel: 'Show renewal terms', fix: (x) => ({ ...x, trust: { ...x.trust, showRenewalTerms: true } }) }));
  if (subscription && paid.length && p.trust.showRenewalTerms) out.push(pos({ area: 'Trust', impacts: { trust: 10, value: 2 }, title: 'Renewal terms are clear', why: 'Knowing exactly what happens after the trial or period lowers perceived risk.', principles: ['Risk perception & trust'], sources: ['pavlou-2003', 'ftc-c2c-vacated'], improvement: 'Offer a reminder before the trial ends.', tradeoffs: 'Reminders reduce accidental renewals, which is honest revenue loss.', confidence: 'medium', evidence: 'research' }));
  if (trial) out.push(pos({ area: 'Pricing', impacts: { value: 6, abandonment: 4 }, title: 'Free trial lowers the risk of trying', why: 'People can experience the value before paying.', principles: ['Risk perception & trust'], sources: ['pavlou-2003'], improvement: 'Make clear whether a card is required.', tradeoffs: 'Card-free trials attract less-committed users; card-required trials convert better but start fewer.', confidence: 'low', evidence: 'hypothesis' }));

  // ---------------- Trust signals
  if (p.trust.guaranteeDays > 0) out.push(pos({ area: 'Trust', impacts: { trust: 8, abandonment: 4 }, title: `${p.trust.guaranteeDays}-day money-back guarantee`, why: 'Guarantees reduce the perceived risk of a wrong decision.', principles: ['Risk perception & trust'], sources: ['pavlou-2003'], improvement: 'Explain how to claim it in one sentence.', tradeoffs: 'Expect some refund requests, so budget for them.', confidence: 'medium', evidence: 'research' }));
  if (p.trust.badges.includes('cancel-anytime')) {
    if (p.checkout.cancelFlow === 'one-click') out.push(pos({ area: 'Trust', impacts: { trust: 8 }, title: '“Cancel anytime”, backed by an easy cancel flow', why: 'A promise that matches reality builds credibility.', principles: ['Risk perception & trust'], sources: ['ftc-c2c-vacated'], improvement: 'Link to the cancellation page from the paywall footer.', tradeoffs: 'None.', confidence: 'medium', evidence: 'convention' }));
    else out.push(neg({ area: 'Trust', ethics: true, impacts: { trust: -22 }, title: '“Cancel anytime” but cancelling is hard', why: `Cancellation requires ${p.checkout.cancelFlow === 'contact-support' ? 'contacting support' : 'several steps'}. Asymmetric sign-up vs cancel is a recognised deceptive pattern (“roach motel”) and targeted by auto-renewal laws.`, principles: ['Risk perception & trust (misuse)'], sources: ['deceptive-design', 'ftc-c2c-vacated'], improvement: 'Make cancelling as easy as subscribing, or don’t make the promise.', tradeoffs: 'Easier cancellation may raise churn, but it removes disputes and regulatory risk.', confidence: 'high', evidence: 'research', fixLabel: 'Set one-click cancel', fix: (x) => ({ ...x, checkout: { ...x.checkout, cancelFlow: 'one-click' } }) }));
  }
  if (paid.length && p.trust.badges.includes('secure-payment')) out.push(pos({ area: 'Trust', impacts: { trust: 5, abandonment: 3 }, title: 'Secure-payment reassurance', why: 'Payment security concerns are a common checkout hesitation.', principles: ['Risk perception & trust'], sources: ['baymard-reduce'], improvement: 'Place it next to the payment fields, not only in the footer.', tradeoffs: 'Too many badges add clutter.', confidence: 'medium', evidence: 'research' }));
  if (p.trust.badges.length > 5) out.push(neg({ area: 'Trust', impacts: { cognitive: -5, hierarchy: -3 }, title: `${p.trust.badges.length} trust badges`, why: 'Too many badges compete for attention and can look defensive.', principles: ['Cognitive load'], sources: ['sweller-1988'], improvement: 'Keep the 2–3 most relevant to the moment.', tradeoffs: 'None significant.', confidence: 'low', evidence: 'hypothesis' }));
  // Untouched template placeholders are drafts: exports leave out anything unverified, so they can't be
  // published. They're listed as "To fill in" with no score penalty. Edited-but-unverified text is an ethics issue.
  const draftT = p.trust.testimonials.filter(isPlaceholderQuote);
  if (draftT.length) out.push(neg({ area: 'Trust', impacts: {}, title: `To fill in: ${draftT.length} placeholder testimonial${draftT.length === 1 ? '' : 's'}`, why: 'Template text, shown with a “To fill in” tag in the preview and left out of every export until you replace it with a real quote and mark it verified.', principles: ['Social proof'], sources: ['ftc-465'], improvement: 'Add a real quote from a customer who agreed to be featured and mark it verified, or remove it.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard', fixLabel: 'Remove placeholder', fix: (x) => ({ ...x, trust: { ...x.trust, testimonials: x.trust.testimonials.filter((t) => !isPlaceholderQuote(t)) } }) }));
  const fakeT = p.trust.testimonials.filter((t) => !t.verified && !isPlaceholderQuote(t));
  if (fakeT.length) out.push(neg({ area: 'Trust', ethics: true, impacts: { trust: -14 }, title: `${fakeT.length} testimonial(s) not verified`, why: 'Placeholder or unverified testimonials must not be published. Fake reviews are deceptive and illegal in many markets.', principles: ['Social proof (misuse)'], sources: ['ftc-dark-patterns', 'deceptive-design'], improvement: 'Replace with real quotes from customers who agreed to be featured, then mark them verified.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard', fixLabel: 'Remove unverified', fix: (x) => ({ ...x, trust: { ...x.trust, testimonials: x.trust.testimonials.filter((t) => t.verified) } }) }));
  if (p.trust.testimonials.some((t) => t.verified)) out.push(pos({ area: 'Trust', impacts: { trust: 8, emotion: 6 }, title: 'Real customer testimonials', why: 'Attributable quotes from similar customers reduce uncertainty.', principles: ['Social proof'], sources: ['goldstein-2008'], improvement: 'Pick quotes that address the main objection (price, effort, results).', tradeoffs: 'Testimonials add length; keep one or two.', confidence: 'medium', evidence: 'research' }));
  const draftProof = p.trust.socialProof.enabled && isPlaceholderProof(p.trust.socialProof);
  if (draftProof) out.push(neg({ area: 'Trust', impacts: {}, title: 'To fill in: social-proof number', why: `“${p.trust.socialProof.text}” is template text. It’s left out of every export until you enter a real, current figure and mark it verified.`, principles: ['Social proof'], sources: ['ftc-465'], improvement: 'Enter your real number and mark it verified, or turn it off.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard', fixLabel: 'Turn off claim', fix: (x) => ({ ...x, trust: { ...x.trust, socialProof: { ...x.trust.socialProof, enabled: false } } }) }));
  if (p.trust.socialProof.enabled && !p.trust.socialProof.verified && !draftProof) out.push(neg({ area: 'Trust', ethics: true, impacts: { trust: -12 }, title: 'Social-proof claim not verified', why: `“${p.trust.socialProof.text}” must be a real, current figure.`, principles: ['Social proof (misuse)'], sources: ['ftc-dark-patterns'], improvement: 'Enter your real number and mark it verified, or turn it off.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard', fixLabel: 'Turn off claim', fix: (x) => ({ ...x, trust: { ...x.trust, socialProof: { ...x.trust.socialProof, enabled: false } } }) }));
  if (p.trust.socialProof.enabled && p.trust.socialProof.verified) out.push(pos({ area: 'Trust', impacts: { trust: 6, emotion: 3 }, title: 'Verified social proof', why: 'Knowing others like you use it reduces uncertainty.', principles: ['Social proof'], sources: ['goldstein-2008'], improvement: 'Make the reference group specific (“2,300 design teams”).', tradeoffs: 'Small numbers can backfire for new products.', confidence: 'medium', evidence: 'research' }));

  // ---------------- Copy
  const hw = p.copy.headline.trim().split(/\s+/).filter(Boolean).length;
  if (hw >= 2 && hw <= 10) out.push(pos({ area: 'Copy', impacts: { value: 4, hierarchy: 4 }, title: 'Concise headline', why: 'A short benefit-led headline sets the frame for the decision.', principles: ['Processing fluency'], sources: ['reber-2004'], improvement: 'Name the outcome the customer gets.', tradeoffs: 'Very short headlines can be vague; test variants.', confidence: 'low', evidence: 'convention' }));
  if (hw > 14) out.push(neg({ area: 'Copy', impacts: { cognitive: -6, hierarchy: -3 }, title: `Long headline (${hw} words)`, why: 'Long headlines are skimmed and dilute the key message.', principles: ['Cognitive load'], sources: ['nng-ui-copy'], improvement: 'Cut to ≤10 words; move detail to the subheadline.', tradeoffs: 'Less room for nuance.', confidence: 'medium', evidence: 'convention' }));
  const vp = p.copy.valueProps.length;
  if (vp >= 2 && vp <= 5) out.push(pos({ area: 'Copy', impacts: { value: 8, emotion: 3 }, title: `${vp} clear value points`, why: 'A short list of benefits answers “what do I get?” quickly.', principles: ['Perceived value'], sources: ['nng-ui-copy'], improvement: 'Order by what matters most to this audience.', tradeoffs: 'None significant.', confidence: 'medium', evidence: 'convention' }));
  if (vp > 7) out.push(neg({ area: 'Copy', impacts: { cognitive: -6 }, title: `${vp} value points`, why: 'Long benefit lists get skimmed.', principles: ['Cognitive load'], sources: ['sweller-1988'], improvement: 'Keep the top 3–5.', tradeoffs: 'Some readers want detail; link to more.', confidence: 'low', evidence: 'convention' }));
  if (!isCheckout && vp === 0 && Math.max(0, ...plans.map((x) => x.features.length)) === 0) out.push(neg({ area: 'Copy', impacts: { value: -14 }, title: 'No benefits stated', why: 'People can’t judge value without knowing what they get.', principles: ['Perceived value'], sources: ['trustmary'], improvement: 'Add 3–5 concrete benefits.', tradeoffs: 'None.', confidence: 'high', evidence: 'convention' }));
  if (SHAME.some((r) => r.test(p.copy.declineLabel))) out.push(neg({ area: 'Copy', ethics: true, impacts: { trust: -22, emotion: -6 }, title: 'Decline option uses confirmshaming', why: `“${p.copy.declineLabel}” guilt-trips people into accepting.`, principles: ['Loss aversion (misuse)'], sources: ['deceptive-design', 'mathur-2019'], improvement: 'Use a neutral label like “Not now”.', tradeoffs: 'None.', confidence: 'high', evidence: 'research', fixLabel: 'Use “Not now”', fix: (x) => ({ ...x, copy: { ...x.copy, declineLabel: 'Not now' } }) }));
  else if (!p.copy.declineLabel.trim() && ['app-paywall', 'freemium-upgrade', 'content-paywall'].includes(p.kind)) out.push(neg({ area: 'Copy', ethics: true, impacts: { trust: -12, friction: -6 }, title: 'No way to decline', why: 'Paywalls and upgrade prompts that can’t be dismissed feel like a trap and frustrate people who aren’t ready.', principles: ['Risk perception & trust'], sources: ['nng-popups'], improvement: 'Add a clear, neutral “Not now”.', tradeoffs: 'Some people will leave. They weren’t going to buy under pressure anyway.', confidence: 'medium', evidence: 'research', fixLabel: 'Add “Not now”', fix: (x) => ({ ...x, copy: { ...x.copy, declineLabel: 'Not now' } }) }));
  if (p.copy.lossFraming === 'pressure') out.push(neg({ area: 'Copy', ethics: true, impacts: { trust: -16, emotion: -4 }, title: 'Pressure through loss threats', why: 'Threatening losses to force a decision exploits loss aversion and damages trust.', principles: ['Loss aversion (misuse)'], sources: ['kahneman-1979', 'ftc-dark-patterns'], improvement: 'Reassure honestly about what users keep instead.', tradeoffs: 'None.', confidence: 'medium', evidence: 'research', fixLabel: 'Use honest framing', fix: (x) => ({ ...x, copy: { ...x.copy, lossFraming: 'honest' } }) }));
  if (p.copy.lossFraming === 'honest') out.push(pos({ area: 'Copy', impacts: { emotion: 5, trust: 3 }, title: 'Honest reassurance about what users keep', why: 'Addressing the fear of losing work or data removes a barrier without pressure.', principles: ['Loss aversion'], sources: ['kahneman-1979'], improvement: 'Be specific (“Your 5 boards stay as they are”).', tradeoffs: 'None.', confidence: 'low', evidence: 'hypothesis' }));
  if (/\b(you|your)\b/i.test(p.copy.headline + ' ' + p.copy.subheadline)) out.push(pos({ area: 'Copy', impacts: { emotion: 4 }, title: 'Customer-centred language', why: 'Speaking to “you” and outcomes feels more relevant than talking about the product.', principles: ['Perceived value'], sources: ['nng-ui-copy'], improvement: 'Connect to the visitor’s goal.', tradeoffs: 'None.', confidence: 'low', evidence: 'convention' }));

  // ---------------- CTA
  // The paywall has its own draft check (placeholders); the button's template claims aren't shown on a paywall.
  const ce = evaluate(ctaOnPaywall(p.cta));
  out.push((ce.overall >= 80 ? pos : neg)({ area: 'CTA', impacts: { cta: Math.round((ce.overall - 75) / 1.5) }, title: `Primary CTA scores ${ce.overall}/100`, why: ce.findings.length ? `Top issue: ${ce.findings[0].title}.` : 'Clear, prominent and accessible.', principles: ['Fitts’s Law', 'Visual hierarchy'], sources: ['nng-fitts', 'wcag-target-min'], improvement: ce.findings[0]?.suggestion ?? 'Keep it verb-led and specific.', tradeoffs: 'See the CTA studio for details.', confidence: 'medium', evidence: 'convention' }));
  const generic = plans.filter((x) => x.ctaLabel && analyzeCopy({ ...p.cta, copy: { ...p.cta.copy, label: x.ctaLabel } }).generic);
  if (generic.length) out.push(neg({ area: 'CTA', impacts: { cta: -8 }, title: `Generic plan button(s): ${generic.map((x) => `“${x.ctaLabel}”`).join(', ')}`, why: 'Labels like “Continue” don’t say what happens.', principles: ['Recognition over recall'], sources: ['nng-ui-copy'], improvement: 'Say the outcome (“Start free trial”, “Subscribe for €9/month”).', tradeoffs: 'Longer labels need more width on mobile.', confidence: 'medium', evidence: 'research' }));
  if (trial && plans.some((x) => x.trialDays > 0 && /trial/i.test(x.ctaLabel))) out.push(pos({ area: 'CTA', impacts: { cta: 4, value: 2 }, title: 'CTA names the trial', why: 'People know they’re starting a trial, not paying now.', principles: ['Recognition over recall'], sources: ['nng-ui-copy'], improvement: 'Add the length (“7-day”).', tradeoffs: 'None.', confidence: 'medium', evidence: 'convention' }));

  // ---------------- Style & accessibility
  const s = p.style;
  const tcBg = contrast(s.text, s.bg), tcSurf = contrast(s.text, s.surface);
  const minTc = Math.min(tcBg, tcSurf);
  if (minTc >= 4.5) out.push(pos({ area: 'Style', impacts: { accessibility: 10 }, title: `Readable text (${minTc.toFixed(1)}:1)`, why: 'Body text meets WCAG AA contrast on both background and cards.', principles: ['Accessibility'], sources: ['wcag-contrast'], improvement: 'Keep muted text at ≥4.5:1 too.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard' }));
  else out.push(neg({ area: 'Style', impacts: { accessibility: -30, cognitive: -5 }, title: `Low text contrast (${minTc.toFixed(1)}:1)`, why: 'Text below 4.5:1 is hard to read for many people and fails WCAG AA.', principles: ['Accessibility'], sources: ['wcag-contrast'], improvement: 'Darken text or lighten backgrounds.', tradeoffs: 'May need brand review.', confidence: 'high', evidence: 'standard', fixLabel: 'Fix text colour', fix: (x) => ({ ...x, style: { ...x.style, text: x.style.theme === 'dark' ? '#f4f4ff' : '#14151a' } }) }));
  const acc = contrast(s.accent, s.surface);
  if (acc < 3) out.push(neg({ area: 'Style', impacts: { accessibility: -8, hierarchy: -6 }, title: `Accent blends into cards (${acc.toFixed(1)}:1)`, why: 'Highlight borders and badges need 3:1 to be perceivable.', principles: ['Accessibility'], sources: ['wcag-non-text'], improvement: 'Use a stronger accent colour.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard' }));
  const a11yFails = evaluate(ctaOnPaywall(p.cta)).categories.find((c) => c.category === 'accessibility')!.score;
  if (a11yFails >= 90) out.push(pos({ area: 'CTA', impacts: { accessibility: 8 }, title: 'Accessible primary button', why: 'The CTA passes contrast, target size, focus and status checks.', principles: ['Accessibility'], sources: ['wcag-target-min', 'wcag-focus-visible'], improvement: 'Re-check after brand colour changes.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard' }));
  if (a11yFails < 80) out.push(neg({ area: 'CTA', impacts: { accessibility: -12 }, title: 'CTA accessibility issues', why: 'The primary button has accessibility findings (contrast, target, focus or status).', principles: ['Accessibility'], sources: ['wcag-new-22'], improvement: 'Open the CTA studio Review step and apply the fixes.', tradeoffs: 'None.', confidence: 'high', evidence: 'standard' }));
  if (s.animation === 'lively') out.push(neg({ area: 'Style', impacts: { cognitive: -3, accessibility: p.cta.interaction.respectReducedMotion ? -1 : -6, emotion: 4 }, title: 'Lively animation', why: 'Motion adds energy but competes with reading and can affect people with vestibular disorders.', principles: ['Cognitive load', 'Accessibility'], sources: ['wcag-animation'], improvement: 'Use subtle motion and honour prefers-reduced-motion.', tradeoffs: 'Less visual excitement.', confidence: 'medium', evidence: 'standard' }));
  if (s.animation === 'subtle') out.push(pos({ area: 'Style', impacts: { emotion: 3 }, title: 'Subtle, purposeful motion', why: 'Small transitions confirm actions without distracting.', principles: ['Feedback'], sources: ['material-motion'], improvement: 'Keep durations around 150–250ms.', tradeoffs: 'None.', confidence: 'low', evidence: 'convention' }));
  if (mobile && s.layout === 'cards' && n >= 3) out.push(neg({ area: 'Style', impacts: { mobile: -10 }, title: `${n} full plan cards on a phone`, why: 'On a phone the cards stack into a long scroll. The recommended plan and the comparison can end up far below the first screen.', principles: ['Mobile usability', 'Cognitive load'], sources: ['wcag-reflow', 'nng-progressive'], improvement: 'Use the compact list layout on mobile, with the recommended plan pre-selected.', tradeoffs: 'Less detail per plan at first glance.', confidence: 'medium', evidence: 'convention', fixLabel: 'Use list layout', fix: (x) => ({ ...x, style: { ...x.style, layout: 'stacked' } }) }));
  if (mobile && (s.layout === 'stacked' || n <= 2)) out.push(pos({ area: 'Style', impacts: { mobile: 8 }, title: 'Layout fits a phone', why: 'Options stack vertically and stay readable.', principles: ['Mobile usability'], sources: ['wcag-reflow'], improvement: 'Keep the primary CTA in thumb reach.', tradeoffs: 'None.', confidence: 'medium', evidence: 'convention' }));
  if (mobile && (p.cta.visual.layout === 'full' || p.cta.context.placement === 'sticky-footer')) out.push(pos({ area: 'CTA', impacts: { mobile: 5 }, title: 'Thumb-friendly CTA', why: 'A full-width or sticky button is easy to reach on phones.', principles: ['Fitts’s Law'], sources: ['nng-fitts'], improvement: 'Keep at least 48px tall.', tradeoffs: 'Sticky bars cover some content.', confidence: 'medium', evidence: 'convention' }));

  // ---------------- Checkout
  const ck = p.checkout;
  if (paid.length) {
    if (steps.length <= 3) out.push(pos({ area: 'Checkout', impacts: { checkout: 10, abandonment: 6, friction: 4 }, title: `Short checkout (${steps.length} step${steps.length > 1 ? 's' : ''})`, why: 'Fewer steps mean fewer chances to drop out.', principles: ['Decision fatigue'], sources: ['baymard-reduce'], improvement: 'Keep a review step for higher-value purchases.', tradeoffs: 'Too few steps can cram fields together.', confidence: 'medium', evidence: 'research' }));
    if (steps.length >= 5) out.push(neg({ area: 'Checkout', impacts: { checkout: -14, abandonment: -10, friction: -6 }, title: `Long checkout (${steps.length} steps)`, why: 'A long or complicated checkout is a frequently cited reason for abandonment.', principles: ['Decision fatigue'], sources: ['baymard-abandon'], improvement: 'Merge contact and billing; skip shipping for digital goods.', tradeoffs: 'Merged steps are denser.', confidence: 'high', evidence: 'research' }));
    if (ck.accountRequired || (steps.includes('account') && !ck.guestCheckout)) out.push(neg({ area: 'Checkout', impacts: { abandonment: -20, friction: -12, checkout: -8 }, title: 'Account creation required', why: 'Forced account creation is one of the most common addressable abandonment causes in Baymard’s research.', principles: ['Risk perception & trust'], sources: ['baymard-reduce', 'baymard-abandon'], improvement: 'Offer guest checkout and invite account creation after purchase.', tradeoffs: 'Fewer accounts at first; recover with a post-purchase prompt.', confidence: 'high', evidence: 'research', fixLabel: 'Enable guest checkout', fix: (x) => ({ ...x, checkout: { ...x.checkout, accountRequired: false, guestCheckout: true, steps: x.checkout.steps.map((st) => (st.kind === 'account' ? { ...st, enabled: false } : st)) } }) }));
    else if (ck.guestCheckout) out.push(pos({ area: 'Checkout', impacts: { abandonment: 8, friction: 4 }, title: 'Guest checkout available', why: 'People can buy without committing to an account.', principles: ['Risk perception & trust'], sources: ['baymard-reduce'], improvement: 'Offer “Save my details” on the confirmation page.', tradeoffs: 'Fewer registered users.', confidence: 'high', evidence: 'research' }));
    const pm = ck.payments.length;
    if (pm >= 2 && pm <= 6) out.push(pos({ area: 'Checkout', impacts: { checkout: 6, abandonment: 4 }, title: `${pm} payment methods`, why: 'Offering people’s preferred method avoids a reason to leave.', principles: ['Risk perception & trust'], sources: ['baymard-reduce'], improvement: 'Show the methods your audience uses most first.', tradeoffs: 'Each method adds fees and maintenance.', confidence: 'medium', evidence: 'research' }));
    if (pm === 1) out.push(neg({ area: 'Checkout', impacts: { checkout: -8, abandonment: -6 }, title: 'Only one payment method', why: 'People without that method can’t pay.', principles: ['Risk perception & trust'], sources: ['baymard-reduce'], improvement: 'Add a wallet (Apple/Google Pay) or PayPal.', tradeoffs: 'Integration effort and fees.', confidence: 'medium', evidence: 'research' }));
    if (pm > 6) out.push(neg({ area: 'Checkout', impacts: { cognitive: -4 }, title: `${pm} payment methods`, why: 'A long list of methods adds scanning effort.', principles: ['Hick’s Law'], sources: ['hick-1952'], improvement: 'Show the top 3–4; collapse the rest.', tradeoffs: 'None significant.', confidence: 'low', evidence: 'hypothesis' }));
    if (mobile && ck.expressFirst && ck.payments.some((x) => x === 'apple-pay' || x === 'google-pay')) out.push(pos({ area: 'Checkout', impacts: { mobile: 10, friction: 8, checkout: 6 }, title: 'Express wallets first on mobile', why: 'Wallets skip typing card and address details on small screens.', principles: ['Fitts’s Law', 'Decision fatigue'], sources: ['baymard-reduce'], improvement: 'Keep a clear card option below.', tradeoffs: 'Wallet availability varies by device and region.', confidence: 'medium', evidence: 'research' }));
    if (ck.addOns.some((a) => a.preselected)) out.push(neg({ area: 'Checkout', ethics: true, impacts: { trust: -24, abandonment: -6 }, title: 'Paid add-on pre-selected', why: 'Adding paid extras by default (“sneak into basket”) is a documented deceptive pattern and unlawful in the EU for additional payments.', principles: ['Defaults (misuse)'], sources: ['deceptive-design', 'mathur-2019'], improvement: 'Let customers opt in.', tradeoffs: 'Lower add-on uptake, but genuine.', confidence: 'high', evidence: 'research', fixLabel: 'Un-select add-ons', fix: (x) => ({ ...x, checkout: { ...x.checkout, addOns: x.checkout.addOns.map((a) => ({ ...a, preselected: false })) } }) }));
    if (ck.orderSummary !== 'none') out.push(pos({ area: 'Checkout', impacts: { checkout: 5, trust: 3 }, title: 'Order summary visible', why: 'Seeing exactly what you pay for reassures and prevents mistakes.', principles: ['Risk perception & trust'], sources: ['baymard-checkout'], improvement: 'Include fees, discounts and renewal date.', tradeoffs: 'Takes space on mobile (collapsed works well).', confidence: 'medium', evidence: 'research' }));
    else if (isCheckout) out.push(neg({ area: 'Checkout', impacts: { checkout: -6, trust: -4 }, title: 'No order summary', why: 'People want to confirm what they’re paying for.', principles: ['Risk perception & trust'], sources: ['baymard-checkout'], improvement: 'Add a collapsible summary.', tradeoffs: 'None.', confidence: 'medium', evidence: 'research', fixLabel: 'Add summary', fix: (x) => ({ ...x, checkout: { ...x.checkout, orderSummary: 'collapsed' } }) }));
    if (ck.inlineValidation) out.push(pos({ area: 'Checkout', impacts: { friction: 6, checkout: 3 }, title: 'Inline validation', why: 'Errors are caught while typing instead of after submitting.', principles: ['Feedback'], sources: ['baymard-checkout'], improvement: 'Validate on blur, not on every keystroke.', tradeoffs: 'Too-early errors annoy, so time them well.', confidence: 'medium', evidence: 'research' }));
    if (ck.autofill) out.push(pos({ area: 'Checkout', impacts: { friction: 6, mobile: 3 }, title: 'Autofill-friendly fields', why: 'Browser autofill removes most typing.', principles: ['Fitts’s Law'], sources: ['baymard-checkout'], improvement: 'Use correct autocomplete attributes.', tradeoffs: 'None.', confidence: 'medium', evidence: 'convention' }));
    if (ck.extraFields > 2) out.push(neg({ area: 'Checkout', impacts: { friction: -8, checkout: -6, abandonment: -4 }, title: `${ck.extraFields} optional extra fields`, why: 'Every extra field adds effort and makes the form look longer.', principles: ['Decision fatigue', 'Cognitive load'], sources: ['baymard-checkout'], improvement: 'Remove or collapse fields you don’t need for the order.', tradeoffs: 'Less marketing data.', confidence: 'medium', evidence: 'research', fixLabel: 'Remove extra fields', fix: (x) => ({ ...x, checkout: { ...x.checkout, extraFields: 0 } }) }));
    if (ck.progressIndicator && steps.length >= 3) out.push(pos({ area: 'Checkout', impacts: { checkout: 4 }, title: 'Progress indicator', why: 'Knowing how many steps remain reduces uncertainty.', principles: ['Feedback'], sources: ['baymard-checkout'], improvement: 'Name the steps.', tradeoffs: 'None.', confidence: 'low', evidence: 'convention' }));
  }

  // ---------------- Audience
  if (p.segments.length) out.push(pos({ area: 'Audience', impacts: { emotion: 3, value: 2 }, title: `${p.segments.length} audience variation(s) defined`, why: 'Tailoring the message to channel, intent or device can improve relevance.', principles: ['Perceived value'], sources: ['trustmary'], improvement: 'Test each variation against the base experience.', tradeoffs: 'More variants to maintain and test; keep prices consistent across segments.', confidence: 'low', evidence: 'hypothesis' }));
  // ---------------- Market-specific obligations
  if (p.market === 'eu' && paid.length) {
    if (p.checkout.withdrawalButton) out.push(pos({ area: 'Checkout', impacts: { trust: 4 }, title: 'EU withdrawal function offered', why: 'Since 19 June 2026, online contracts with an EU statutory withdrawal right need an electronic withdrawal function, and withdrawing must be no harder than signing up.', principles: ['Risk perception & trust'], sources: ['eu-withdrawal'], improvement: 'Label it clearly (for example “Withdraw from contract”) and keep it available for the whole 14 days.', tradeoffs: 'None; it is a legal requirement where the right applies.', confidence: 'high', evidence: 'standard' }));
    else out.push(neg({ area: 'Checkout', impacts: { trust: -8 }, title: 'No EU withdrawal function', why: 'Since 19 June 2026, traders selling online to EU consumers must offer an electronic withdrawal function where a statutory right of withdrawal applies (new Art. 11a of the Consumer Rights Directive).', principles: ['Risk perception & trust'], sources: ['eu-withdrawal', 'eu-crd'], improvement: 'Add a clearly labelled withdrawal function in the account area and confirmation email, as easy to use as the purchase itself.', tradeoffs: 'Some exceptions apply (e.g. digital content started with consent); check with counsel.', confidence: 'medium', evidence: 'standard', fixLabel: 'Mark withdrawal function as added', fix: (x) => ({ ...x, checkout: { ...x.checkout, withdrawalButton: true } }) }));
  }
  // ---------------- Price endings (base price book)
  const heads = paid.map((pl) => pl.monthly || pl.lifetime || pl.annual / 12);
  const en = endings(paid.map((pl) => pl.monthly || pl.lifetime || pl.annual));
  if (en.includes('nine') && en.includes('zero')) out.push(neg({ area: 'Pricing', impacts: { pricing: -3 }, title: 'Mixed price endings', why: 'Some prices end in 9 and others are round. Endings carry meaning: 9-endings read as a deal, round numbers as quality or simplicity. Mixing them blurs the message.', principles: ['Price framing'], sources: ['thomas-morwitz-2005', 'schindler-kibarian-2001'], improvement: 'Pick one style for all plans in a price book.', tradeoffs: 'Round prices can feel slightly higher when the left digit changes (3.00 vs 2.99).', confidence: 'low', evidence: 'research' }));
  else if (en.length && en.every((x) => x === 'nine') && Math.max(0, ...heads) >= 20) out.push(pos({ area: 'Pricing', impacts: { pricing: 2 }, title: 'Just-below prices (…9)', why: 'Prices just below a round number can feel lower, mostly when the left-most digit changes.', principles: ['Price framing'], sources: ['thomas-morwitz-2005', 'schindler-kibarian-2001'], improvement: 'Use them where the left digit actually drops (29 vs 30).', tradeoffs: '9-endings also signal “discount”, which can weaken a premium, quality-first position.', confidence: 'low', evidence: 'research' }));

  // ---------------- Regional price books
  for (const r of p.regions ?? []) {
    const rp = applyRegion(p, r.id);
    const missing = rp.plans.filter((pl, i) => isPaid(p.plans[i]) && !isPaid(pl));
    if (missing.length) out.push(neg({ area: 'Pricing', impacts: { pricing: -6, trust: -2 }, title: `${r.name}: no price for ${missing.map((x) => x.name).join(', ')}`, why: 'Visitors in this region would see a paid plan without a price.', principles: ['Risk perception & trust'], sources: ['eu-pid-98'], improvement: 'Enter the exchange rate and convert, or type the regional prices.', tradeoffs: 'None.', confidence: 'high', evidence: 'convention' }));
    if (!r.taxIncluded && r.market === 'eu') out.push(neg({ area: 'Pricing', impacts: { trust: -10, abandonment: -4 }, title: `${r.name}: prices shown without VAT`, why: 'For EU consumers the selling price must be the final price, including VAT and all other taxes (Price Indication Directive 98/6/EC).', principles: ['Risk perception & trust'], sources: ['eu-pid-98'], improvement: 'Show VAT-inclusive prices for consumers; offer net prices only to business buyers.', tradeoffs: 'Prices look higher than a net-price competitor’s ad, but they are the real ones.', confidence: 'high', evidence: 'standard', fixLabel: 'Show VAT-inclusive prices', fix: (x) => ({ ...x, regions: x.regions?.map((y) => (y.id === r.id ? { ...y, taxIncluded: true } : y)) }) }));
    if (!missing.length && p.pricing.periods.includes('annual')) {
      const drift = p.plans.map((pl, i) => (isPaid(pl) && pl.monthly && pl.annual ? Math.abs(priceFor(p, pl, 'annual').savingsPct - priceFor(rp, rp.plans[i], 'annual').savingsPct) : 0));
      if (Math.max(0, ...drift) > 5) out.push(neg({ area: 'Pricing', impacts: { pricing: -3, trust: -2 }, title: `${r.name}: annual saving differs from base`, why: `Rounding made the annual saving differ by up to ${Math.max(...drift)} points from the base price book, so the “save” message isn’t consistent across regions.`, principles: ['Price framing'], sources: ['gourville-1998'], improvement: 'Adjust the regional annual prices so savings match.', tradeoffs: 'Exact parity may need less tidy price points.', confidence: 'medium', evidence: 'convention' }));
      const en2 = endings(rp.plans.filter(isPaid).map((pl) => pl.monthly || pl.lifetime || pl.annual));
      if (en2.includes('nine') && en2.includes('zero')) out.push(neg({ area: 'Pricing', impacts: { pricing: -2 }, title: `${r.name}: mixed price endings`, why: 'Some regional prices end in 9 and others are round, which blurs the price message.', principles: ['Price framing'], sources: ['schindler-kibarian-2001'], improvement: 'Use one rounding style for the region.', tradeoffs: 'None significant.', confidence: 'low', evidence: 'research' }));
    }
  }
  return applyMarket(out, p).map((x, i) => ({ ...x, id: `${x.area}-${i}-${uid().slice(0, 4)}` }));
}

const WEIGHTS: Record<Exclude<Dim, 'conversion'>, number> = { hierarchy: 1, cognitive: 1, complexity: 1, accessibility: 1.2, trust: 1.3, pricing: 1, value: 1.2, cta: 1, emotion: 0.7, friction: 1, mobile: 0.9, checkout: 1, abandonment: 1.1 };

export function evaluatePaywall(p: Paywall): PaywallEvaluation {
  const ds = decisions(p);
  const scores = Object.fromEntries(DIMS.map((x) => [x.id, 65])) as Record<Dim, number>;
  for (const dec of ds) for (const [k, v] of Object.entries(dec.impacts) as [Dim, number][]) scores[k] += v;
  for (const k of Object.keys(scores) as Dim[]) scores[k] = Math.max(0, Math.min(100, Math.round(scores[k])));
  const conv = (scores.value * 0.2 + scores.pricing * 0.12 + scores.trust * 0.16 + scores.cta * 0.1 + scores.friction * 0.12 + scores.checkout * 0.1 + scores.abandonment * 0.12 + scores.complexity * 0.08);
  const ethics = ds.filter((x) => x.ethics);
  // Deceptive patterns never earn conversion credit in this model.
  scores.conversion = Math.round(ethics.length ? Math.min(conv, 60) : conv);
  const tw = Object.values(WEIGHTS).reduce((a, b) => a + b, 0);
  let overall = Object.entries(WEIGHTS).reduce((s, [k, w]) => s + scores[k as Dim] * w, 0) / tw;
  if (ethics.length) overall = Math.min(overall, 59);
  // A design with template placeholders isn't ready to publish, so it can't be “Strong” yet.
  const draft = ds.filter((x) => x.title.startsWith('To fill in')).map((x) => x.title.replace(/^To fill in: /, ''));
  if (draft.length) overall = Math.min(overall, DRAFT_CAP);
  return { overall: Math.round(overall), scores, decisions: ds.sort((a, b) => (a.ethics === b.ethics ? 0 : a.ethics ? -1 : 1)), ethics, ...(draft.length ? { draft } : {}) };
}

export function fixAll(p: Paywall): { paywall: Paywall; applied: number } {
  let cur = p, applied = 0;
  for (let pass = 0; pass < 3; pass++) {
    const fx = decisions(cur).filter((x) => x.polarity === 'negative' && x.fix);
    if (!fx.length) break;
    for (const f of fx) { cur = f.fix!(cur); applied++; }
  }
  return { paywall: cur, applied };
}

/** The most a design with template placeholders can score (it is a draft until they're filled in). */
export const DRAFT_CAP = 75;
export const band = (v: number, draft = false) => draft ? { label: 'Draft', tone: 'ok' as const } : (v >= 80 ? { label: 'Strong', tone: 'good' as const } : v >= 65 ? { label: 'Good, with gaps', tone: 'ok' as const } : v >= 50 ? { label: 'Needs work', tone: 'warn' as const } : { label: 'Significant issues', tone: 'bad' as const });

/** Template placeholders: never published (exports drop unverified items), so treated as "to fill in". */
export const isPlaceholderQuote = (t: { quote: string; author: string; verified: boolean }) => !t.verified && (/^replace with/i.test(t.quote.trim()) || t.author.trim() === 'Customer name');
export const isPlaceholderProof = (sp: { text: string; verified: boolean }) => !sp.verified && /\[[^\]]+\]/.test(sp.text);

/** The deceptive-pattern checks run on every evaluation. A check fails when a matching ethics decision exists;
 *  it is "to fill in" when only a template placeholder matches `pending`. */
export const ETHICS_CHECKS: { id: string; label: string; match: RegExp; explain: string; pending?: RegExp }[] = [
  { id: 'urgency', label: 'No fake urgency', match: /Countdown without a real deadline/, explain: 'Timers and deadlines are real and enforced.' },
  { id: 'reference', label: 'Honest reference prices', match: /reference price above|“savings” claimed/, explain: 'Struck-through prices and savings are truthful (EU: lowest price in prior 30 days).' },
  { id: 'drip', label: 'No hidden costs', match: /fees appear late/, explain: 'All fees are visible before checkout.' },
  { id: 'renewal', label: 'Clear renewal terms', match: /trial without renewal terms/, explain: 'Trials state the price and renewal date.' },
  { id: 'cancel', label: 'Easy cancellation', match: /cancelling is hard/, explain: '“Cancel anytime” is backed by an easy cancel flow.' },
  { id: 'reviews', label: 'Real testimonials', match: /testimonial\(s\) not verified/, pending: /^To fill in: .*testimonial/, explain: 'Every quote is from a real, consenting customer.' },
  { id: 'proof', label: 'Verified social proof', match: /Social-proof claim not verified/, pending: /^To fill in: social-proof/, explain: 'Numbers are current and true.' },
  { id: 'shame', label: 'Neutral decline option', match: /confirmshaming|No way to decline/, explain: 'People can say no without guilt-tripping.' },
  { id: 'pressure', label: 'No loss threats', match: /Pressure through loss threats/, explain: 'No threats of losing access, work or data to force a decision.' },
  { id: 'sneak', label: 'Opt-in extras only', match: /add-on pre-selected/, explain: 'Paid extras are never pre-selected.' },
];

export function ethicsChecklist(e: PaywallEvaluation) {
  return ETHICS_CHECKS.map((c) => {
    const hit = e.ethics.find((d) => c.match.test(d.title));
    const todo = !hit && c.pending ? e.decisions.find((d) => c.pending!.test(d.title)) : undefined;
    return { ...c, pass: !hit, decision: hit ?? todo, pending: !!todo };
  });
}


// ---------------------------------------------------------------- market-specific legal context
// Each note is factual context for the selected market, with its source. Not legal advice.
type MarketKey = 'global' | 'eu' | 'uk' | 'us' | 'us-ca';
const MARKET_NOTES: Record<string, Partial<Record<MarketKey, { text: string; sources: string[] }>>> = {
  reference: {
    eu: { text: 'EU: for goods, an announced price reduction must use the lowest price of the prior 30 days as the reference (Price Indication Directive Art. 6a).', sources: ['eu-pid-6a'] },
    uk: { text: 'UK: misleading price comparisons can be a misleading action under the DMCC Act, enforced directly by the CMA since 6 April 2025.', sources: ['uk-dmcc-ucp'] },
    us: { text: 'US: the FTC Guides Against Deceptive Pricing expect a former price to be one the item was genuinely offered at for a reasonably substantial period.', sources: ['ftc-233'] },
    'us-ca': { text: 'US: the FTC Guides Against Deceptive Pricing expect a former price to be one the item was genuinely offered at for a reasonably substantial period.', sources: ['ftc-233'] },
  },
  drip: {
    uk: { text: 'UK: drip pricing of mandatory fees is banned under the DMCC Act since 6 April 2025.', sources: ['uk-dmcc-banned'] },
    'us-ca': { text: 'California: SB 478 (since 1 July 2024) requires listed prices to include all mandatory fees, except government taxes and reasonable shipping costs for physical goods.', sources: ['ca-sb478'] },
    eu: { text: 'EU: consumers must be told the total price, including taxes and any extra charges, before they are bound (Consumer Rights Directive).', sources: ['eu-crd'] },
  },
  renewal: {
    'us-ca': { text: 'California: the Automatic Renewal Law, as amended by AB 2863 (in effect 1 July 2025), covers free-to-pay conversions and requires clear terms and express affirmative consent.', sources: ['ca-arl'] },
    uk: { text: 'UK: the DMCC subscription regime, expected in force January 2027, adds key pre-contract information and renewal reminders.', sources: ['uk-dmcc-subs'] },
    eu: { text: 'EU: price, duration and termination conditions are required pre-contract information under the Consumer Rights Directive.', sources: ['eu-crd'] },
  },
  cancel: {
    'us-ca': { text: 'California: the amended Automatic Renewal Law requires an easy online way to cancel when people signed up online.', sources: ['ca-arl'] },
    eu: { text: 'EU: since 19 June 2026 an electronic withdrawal function is required for the 14-day withdrawal right, and withdrawing must be no harder than signing up.', sources: ['eu-withdrawal'] },
    uk: { text: 'UK: the DMCC subscription regime, expected in force January 2027, requires a straightforward way to end a subscription.', sources: ['uk-dmcc-subs'] },
  },
  reviews: {
    uk: { text: 'UK: fake reviews, and reviews hiding that they were incentivised, are banned under the DMCC Act since 6 April 2025.', sources: ['uk-dmcc-banned'] },
    us: { text: 'US: the FTC rule on consumer reviews and testimonials (16 CFR 465, since 21 October 2024) bans fake or false testimonials.', sources: ['ftc-465'] },
    'us-ca': { text: 'US: the FTC rule on consumer reviews and testimonials (16 CFR 465, since 21 October 2024) bans fake or false testimonials.', sources: ['ftc-465'] },
    eu: { text: 'EU: the Unfair Commercial Practices blacklist, as amended by Directive 2019/2161, bans fake consumer reviews.', sources: ['eu-pid-6a'] },
  },
};

export function applyMarket(ds: Decision[], p: Paywall): Decision[] {
  const m = (p.market ?? 'global') as MarketKey;
  if (m === 'global') return ds;
  return ds.map((d) => {
    if (!d.ethics) return d;
    const check = ETHICS_CHECKS.find((c) => c.match.test(d.title));
    const note = check && MARKET_NOTES[check.id]?.[m];
    if (!note) return d;
    return { ...d, why: `${d.why} ${note.text}`, sources: [...new Set([...note.sources, ...d.sources])], confidence: 'high' as const };
  });
}
