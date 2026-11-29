// Behavioural-economics & UX principles for purchasing decisions, applied to a paywall.
// Each entry explains the idea, how it shows up in the current design, the ethical way
// to use it, the manipulative misuse to avoid, and the limits of the evidence.

import type { Paywall } from './types';
import { isPaid, priceFor, enabledSteps } from './model';

export type PStatus = 'good' | 'watch' | 'risk' | 'n/a';

export interface Principle {
  id: string;
  name: string;
  idea: string;
  ethical: string;
  misuse: string;
  limits: string;
  sources: string[];
  assess: (p: Paywall) => { status: PStatus; text: string };
}

const paid = (p: Paywall) => p.plans.filter(isPaid);

export const PRINCIPLES: Principle[] = [
  { id: 'hick', name: 'Hick’s Law', idea: 'Decision time grows with the number of equally likely options (log₂(n+1)).', ethical: 'Offer a small, well-differentiated set and mark a sensible default.', misuse: 'Hiding the option people actually want to steer them elsewhere.', limits: 'Derived from simple choice-reaction tasks. Real purchase decisions also involve reading and evaluation.', sources: ['hick-1952', 'lawsofux-hick'],
    assess: (p) => { const n = p.plans.length; return { status: n <= 3 ? 'good' : n <= 4 ? 'watch' : 'risk', text: `${n} plan${n > 1 ? 's' : ''} → ${Math.log2(n + 1).toFixed(2)} bits of choice information.` }; } },
  { id: 'fitts', name: 'Fitts’s Law', idea: 'Bigger, closer targets are faster and easier to hit.', ethical: 'Make the primary action large and reachable, and keep secondary actions usable too.', misuse: 'Shrinking the “No thanks” / cancel target so it’s hard to hit.', limits: 'Motor time only, not decision time. Constants vary by device and person.', sources: ['fitts-1954', 'nng-fitts'],
    assess: (p) => { const h = Math.max(p.cta.visual.height, p.cta.visual.minTarget); return { status: h >= 44 ? 'good' : h >= 24 ? 'watch' : 'risk', text: `Primary CTA target ≈${h}px tall.` }; } },
  { id: 'loss-aversion', name: 'Loss aversion', idea: 'Losses tend to weigh more than equivalent gains.', ethical: 'Honest reassurance about what people keep (“Your work stays where it is”).', misuse: 'Threats or invented losses (“Your data will be deleted!”) to pressure a purchase.', limits: 'Effect sizes vary by context. Pressure framing erodes trust and can breach consumer law.', sources: ['kahneman-1979', 'ftc-dark-patterns'],
    assess: (p) => ({ status: p.copy.lossFraming === 'pressure' ? 'risk' : p.copy.lossFraming === 'honest' ? 'good' : 'n/a', text: p.copy.lossFraming === 'pressure' ? 'Copy uses pressure/loss threats.' : p.copy.lossFraming === 'honest' ? 'Honest framing of what users keep.' : 'Loss framing not used.' }) },
  { id: 'anchoring', name: 'Anchoring', idea: 'The first or most prominent price becomes a reference point for judging others.', ethical: 'Show a genuinely available higher tier, or a real prior price.', misuse: 'Inflated “was” prices that were never charged (illegal for goods in the EU; misleading elsewhere).', limits: 'Strong in lab studies; real-world size depends on how familiar buyers are with typical prices.', sources: ['tversky-1974', 'eu-pid-6a'],
    assess: (p) => { const pp = paid(p); const ref = p.plans.some((x) => x.compareAt > 0); const tiers = pp.length >= 2; const bad = p.plans.some((x) => x.compareAt > 0 && x.priorLowest30d > 0 && x.priorLowest30d < x.compareAt); return { status: bad ? 'risk' : tiers || ref ? 'good' : 'n/a', text: bad ? 'A “was” price is higher than the lowest price of the last 30 days.' : tiers ? 'A higher tier provides a reference point.' : ref ? 'Reference price shown.' : 'No anchor present.' }; } },
  { id: 'choice-overload', name: 'Choice overload', idea: 'Large, complex assortments can lead to deferral or less satisfaction.', ethical: 'Limit plans and feature rows to what differentiates them; offer a recommended choice.', misuse: 'Adding confusing options so people default to the expensive one.', limits: 'Meta-analyses disagree: Scheibehenne et al. (2010) found ~zero average effect; Chernev et al. (2015) found it depends on complexity, uncertainty and goals.', sources: ['iyengar-2000', 'scheibehenne-2010', 'chernev-2015'],
    assess: (p) => { const cells = p.plans.length * Math.max(p.features.enabled ? p.features.rows.length : 0, ...p.plans.map((x) => x.features.length)); return { status: cells > 40 ? 'risk' : cells > 24 ? 'watch' : 'good', text: `${p.plans.length} plans × up to ${cells / Math.max(1, p.plans.length)} feature lines ≈ ${cells} things to compare.` }; } },
  { id: 'decoy', name: 'Decoy effect', idea: 'An option that is clearly worse than another can make that other option look better.', ethical: 'Only offer plans that make sense for some customers on their own.', misuse: 'A fake plan that no one should buy, added only to steer.', limits: 'Often weak or absent with realistic product descriptions (Frederick et al., 2014).', sources: ['huber-1982', 'frederick-2014'],
    assess: (p) => { const d = detectDecoy(p); return { status: d ? 'watch' : 'n/a', text: d ? `“${d.decoy}” is priced close to “${d.target}” with fewer features, so it may act as a decoy. Make sure it is a genuine option.` : 'No asymmetrically dominated plan detected.' }; } },
  { id: 'social-proof', name: 'Social proof', idea: 'People look to what others do when unsure.', ethical: 'Real, attributable numbers and quotes with permission.', misuse: 'Invented reviews, fake “X people bought this” counters.', limits: 'Works best when the reference group is similar to the user.', sources: ['goldstein-2008', 'ftc-dark-patterns'],
    assess: (p) => { const fake = p.trust.testimonials.some((t) => !t.verified) || (p.trust.socialProof.enabled && !p.trust.socialProof.verified); const real = p.trust.testimonials.some((t) => t.verified) || (p.trust.socialProof.enabled && p.trust.socialProof.verified); return { status: fake ? 'risk' : real ? 'good' : 'n/a', text: fake ? 'Contains placeholder or unverified proof. Replace it with real data before publishing.' : real ? 'Verified social proof present.' : 'No social proof shown.' }; } },
  { id: 'price-sensitivity', name: 'Price framing & sensitivity', idea: 'How price is expressed (per day, per month, annual savings) changes how it is judged.', ethical: 'Show the full price and billing period alongside any reframing.', misuse: 'Showing only “€0.27/day” while hiding the annual charge.', limits: 'Pennies-a-day framing works mainly for small, ongoing costs (Gourville, 1998).', sources: ['gourville-1998'],
    assess: (p) => { const pl = p.plans.find((x) => x.id === p.pricing.defaultPlanId) ?? p.plans[0]; const pv = pl ? priceFor(p, pl, p.pricing.defaultPeriod) : null; return { status: p.pricing.perDayFraming ? 'watch' : p.pricing.showAnnualSavings && (pv?.savingsPct ?? 0) > 0 ? 'good' : 'n/a', text: p.pricing.perDayFraming ? 'Per-day framing is on. The full price is also shown, so keep it equally visible.' : pv && pv.savingsPct > 0 && p.pricing.showAnnualSavings ? `Annual saving of ${pv.savingsPct}% is stated.` : 'Standard price display.' }; } },
  { id: 'perceived-value', name: 'Perceived value', idea: 'People compare what they get with what they give (money, effort, data).', ethical: 'State concrete outcomes and what’s included.', misuse: 'Vague superlatives with no substance.', limits: 'Value is subjective. Test copy with your audience.', sources: ['trustmary', 'nng-ui-copy'],
    assess: (p) => { const n = p.copy.valueProps.length + Math.max(0, ...p.plans.map((x) => x.features.length)); return { status: n >= 3 ? 'good' : n >= 1 ? 'watch' : 'risk', text: `${p.copy.valueProps.length} value points and up to ${Math.max(0, ...p.plans.map((x) => x.features.length))} features per plan.` }; } },
  { id: 'decision-fatigue', name: 'Decision fatigue', idea: 'Long sequences of choices may reduce the quality of later decisions.', ethical: 'Remove unnecessary steps and fields; use sensible defaults.', misuse: 'Burying opt-outs at the end of a long flow.', limits: 'The underlying “ego depletion” theory has failed large replications (Hagger et al., 2016). Treat it as a reason to reduce effort, not a mechanism.', sources: ['hagger-2016', 'baymard-reduce'],
    assess: (p) => { const n = enabledSteps(p).length + p.checkout.extraFields; return { status: n <= 4 ? 'good' : n <= 6 ? 'watch' : 'risk', text: `${enabledSteps(p).length} checkout steps and ${p.checkout.extraFields} optional extra field(s).` }; } },
  { id: 'risk-perception', name: 'Risk perception & trust', idea: 'Perceived risk (money, data, commitment) reduces willingness to buy; trust reduces perceived risk.', ethical: 'Guarantees, clear renewal terms, easy cancellation, secure payment.', misuse: 'Hiding renewal terms or making cancellation hard.', limits: 'Evidence is mostly from intention surveys, not observed purchases.', sources: ['pavlou-2003', 'ftc-c2c-vacated'],
    assess: (p) => { const hidden = p.plans.some((x) => x.trialDays > 0) && !p.trust.showRenewalTerms; const roach = p.trust.badges.includes('cancel-anytime') && p.checkout.cancelFlow !== 'one-click'; return { status: hidden || roach ? 'risk' : p.trust.guaranteeDays > 0 || p.trust.badges.length >= 2 ? 'good' : 'watch', text: hidden ? 'A trial auto-renews without stating the terms.' : roach ? '“Cancel anytime” is promised but cancellation isn’t simple.' : `${p.trust.badges.length} trust signal(s)${p.trust.guaranteeDays ? `, ${p.trust.guaranteeDays}-day guarantee` : ''}.` }; } },
  { id: 'default', name: 'Defaults & choice architecture', idea: 'Pre-selected options are chosen more often.', ethical: 'Default to the option most customers would pick for themselves.', misuse: 'Pre-ticked add-ons (“sneak into basket”) or defaulting to the priciest plan.', limits: 'Defaults are powerful, so they carry ethical weight.', sources: ['johnson-2012', 'deceptive-design'],
    assess: (p) => { const pre = p.checkout.addOns.some((a) => a.preselected); return { status: pre ? 'risk' : 'good', text: pre ? 'An add-on is pre-selected.' : 'No paid extras are pre-selected.' }; } },
];

/** Detect a plan that is priced within 15% of a higher plan yet offers fewer features. */
export function detectDecoy(p: Paywall): { decoy: string; target: string } | null {
  const pp = p.plans.filter(isPaid);
  for (const a of pp) for (const b of pp) {
    if (a === b) continue;
    const pa = a.monthly || a.annual / 12 || a.lifetime, pb = b.monthly || b.annual / 12 || b.lifetime;
    if (pb > pa && pa >= pb * 0.85 && a.features.length < b.features.length) return { decoy: a.name, target: b.name };
  }
  return null;
}

export const principleById = (id: string) => PRINCIPLES.find((x) => x.id === id);
