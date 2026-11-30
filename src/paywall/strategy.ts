// Marketing intelligence: audience (behaviour-based personas), value proposition and copy,
// pricing & unit economics, funnel, upsell/cross-sell and competitor benchmarking.
// Every number here is either typed in by the user or computed from their design.
// Benchmarks are cited and labelled with their scope; conventions are labelled as such.
import type { Channel, Paywall, Plan, Segment } from './types';
import { isPaid, money } from './model';
import { evaluatePaywall, DIMS, type Decision, type Dim } from './scoring';

export type Basis = 'research' | 'benchmark' | 'convention' | 'your data';
export interface Insight { tone: 'good' | 'warn' | 'info'; text: string; basis: Basis; sources?: string[] }

// ------------------------------------------------------------------ model

export type Objection = 'price' | 'commitment' | 'trust' | 'fit' | 'effort' | 'privacy';
export const OBJECTION_LABEL: Record<Objection, string> = {
  price: 'It’s too expensive / not worth it',
  commitment: 'I don’t want to be locked in',
  trust: 'I’m not sure this company is legit',
  fit: 'Not sure which plan fits me',
  effort: 'Setting it up sounds like work',
  privacy: 'What happens to my data?',
};

/** Behaviour- and context-based persona. No demographics, by design. */
export interface Persona {
  id: string;
  name: string;
  job: string; // job to be done: "send invoices without chasing clients"
  trigger: string; // what brings them here now
  objections: Objection[];
  channel: Channel;
  visitor: 'any' | 'new' | 'returning';
  intent: 'any' | 'low' | 'medium' | 'high';
  device: 'any' | 'mobile' | 'desktop';
}

export interface ValueProp { customer: string; problem: string; outcome: string; proof: string; differentiator: string }

export interface Economics {
  arpu: number | null; // override: real average revenue per paying customer per month
  margin: number; // gross margin %
  churnMonthly: number; // % of monthly subscribers lost per month
  churnAnnual: number; // % of annual subscribers who don't renew
  annualShare: number; // % of paying customers on annual billing
  cac: number; // cost to acquire one paying customer
}

export interface FunnelRow { id: string; label: string; count: number | null }

export interface Strategy {
  personas: Persona[];
  value: ValueProp;
  economics: Economics;
  funnel: FunnelRow[];
  benchmark: string[]; // design ids compared on the Benchmark tab
}

export const DEFAULT_FUNNEL = (): FunnelRow[] => [
  { id: 'f1', label: 'Visited the product / pricing page', count: null },
  { id: 'f2', label: 'Saw the paywall', count: null },
  { id: 'f3', label: 'Pressed a plan’s button', count: null },
  { id: 'f4', label: 'Reached payment', count: null },
  { id: 'f5', label: 'Paid or started a trial', count: null },
];

export const emptyStrategy = (): Strategy => ({
  personas: [],
  value: { customer: '', problem: '', outcome: '', proof: '', differentiator: '' },
  economics: { arpu: null, margin: 80, churnMonthly: 0, churnAnnual: 0, annualShare: 0, cac: 0 },
  funnel: DEFAULT_FUNNEL(),
  benchmark: [],
});

export const strategyOf = (p: Paywall): Strategy => ({ ...emptyStrategy(), ...(p.strategy ?? {}) });

// ------------------------------------------------------------------ helpers

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const clean = (s: string) => s.trim().replace(/[.!\s]+$/, '');
const lower1 = (s: string) => (s && !/^[A-Z]{2}/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
const paidPlans = (p: Paywall) => p.plans.filter(isPaid);
const mainPlan = (p: Paywall): Plan | undefined => p.plans.find((x) => x.id === p.pricing.defaultPlanId && isPaid(x)) ?? p.plans.find((x) => x.highlight && isPaid(x)) ?? paidPlans(p)[0];
const designText = (p: Paywall) => [p.copy.eyebrow, p.copy.headline, p.copy.subheadline, ...p.copy.valueProps, ...p.plans.flatMap((x) => [x.tagline, ...x.features]), ...p.features.rows.map((r) => r.label)].join(' ').toLowerCase();

// ------------------------------------------------------------------ personas

export function newPersona(id: string): Persona {
  return { id, name: 'New persona', job: '', trigger: '', objections: [], channel: 'any', visitor: 'any', intent: 'any', device: 'any' };
}

/** Turns a persona into an audience variation (behaviour & channel targeting only). */
export function personaToSegment(x: Persona, id: string): Segment {
  return { id, name: x.name, channel: x.channel, visitor: x.visitor, intent: x.intent, device: x.device, overrides: {} };
}

/** Does the design answer this persona's objections and context? Checks only what's in the design. */
export function personaFit(p: Paywall, x: Persona): Insight[] {
  const out: Insight[] = [];
  const t = designText(p);
  const trial = p.plans.some((pl) => pl.trialDays > 0), free = p.plans.some((pl) => !isPaid(pl));
  const badges = p.trust.badges;
  for (const o of x.objections) {
    if (o === 'price') {
      const answered = trial || free || p.trust.guaranteeDays > 0 || p.pricing.perDayFraming || (p.pricing.showAnnualSavings && p.pricing.periods.includes('annual'));
      out.push(answered ? { tone: 'good', text: `Price: answered by ${[trial && 'a free trial', free && 'a free plan', p.trust.guaranteeDays > 0 && `a ${p.trust.guaranteeDays}-day guarantee`, p.pricing.showAnnualSavings && 'visible annual savings'].filter(Boolean).join(', ') || 'price framing'}.`, basis: 'convention' }
        : { tone: 'warn', text: 'Price: nothing lowers the risk of paying (no trial, free plan or money-back guarantee). Consider a guarantee, or lead with the outcome so the price has context.', basis: 'convention' });
    }
    if (o === 'commitment') {
      const ok = badges.includes('cancel-anytime') && p.trust.showRenewalTerms;
      out.push(ok ? { tone: 'good', text: 'Commitment: “cancel anytime” and the renewal terms are shown.', basis: 'convention' }
        : { tone: 'warn', text: `Commitment: ${!badges.includes('cancel-anytime') ? 'add a “cancel anytime” note' : ''}${!badges.includes('cancel-anytime') && !p.trust.showRenewalTerms ? ' and ' : ''}${!p.trust.showRenewalTerms ? 'show when and how much it renews' : ''}. Monthly billing next to annual also helps.`, basis: 'convention' });
    }
    if (o === 'trust') {
      const real = p.trust.testimonials.filter((y) => y.verified).length + (p.trust.socialProof.enabled && p.trust.socialProof.verified ? 1 : 0);
      out.push(real ? { tone: 'good', text: `Trust: ${real} verified proof element${real === 1 ? '' : 's'} on the page.`, basis: 'convention' }
        : { tone: 'warn', text: 'Trust: no verified testimonials or social proof. Use real, attributable proof only; unverified claims hurt trust and can break consumer law.', basis: 'convention', sources: ['ftc-465'] });
    }
    if (o === 'fit') {
      const ok = p.features.enabled || p.plans.every((pl) => pl.tagline.trim());
      out.push(ok ? { tone: 'good', text: 'Fit: plans have “who it’s for” lines or a comparison table.', basis: 'convention' }
        : { tone: 'warn', text: 'Fit: add a one-line “best for…” under each plan, or a short comparison table.', basis: 'convention' });
    }
    if (o === 'effort') {
      const ok = /minute|instant|setup|set up|import|no credit card|in seconds|templates?/.test(t);
      out.push(ok ? { tone: 'good', text: 'Effort: the copy mentions how quick it is to get started.', basis: 'convention' }
        : { tone: 'warn', text: 'Effort: nothing says how quick setup is. If it’s true, say it (“import your data in 2 minutes”).', basis: 'convention' });
    }
    if (o === 'privacy') {
      out.push(badges.includes('privacy') || /privacy|gdpr|your data|encrypt/.test(t) ? { tone: 'good', text: 'Privacy: addressed on the page.', basis: 'convention' }
        : { tone: 'warn', text: 'Privacy: add a short, truthful note on how data is handled, linked to the policy.', basis: 'convention' });
    }
  }
  if (x.intent === 'low' && !trial && !free && p.kind !== 'ecommerce-checkout') out.push({ tone: 'info', text: 'Low-intent visitors and no free way in: expect lower conversion; a trial or free tier lets them see value first. RevenueCat’s data shows hard paywalls converting more at Day 35, so test this rather than assume.', basis: 'benchmark', sources: ['rc-sosa-2026'] });
  if (x.intent === 'high' && p.plans.length > 3) out.push({ tone: 'info', text: 'High-intent visitors already know what they want: with more than 3 plans, preselect the most likely one for this audience variation.', basis: 'convention' });
  if ((x.device === 'mobile' || x.channel === 'paid-social' || x.channel === 'app-store') && !p.checkout.payments.some((m) => m === 'apple-pay' || m === 'google-pay')) out.push({ tone: 'warn', text: 'This persona is mostly on mobile and there’s no Apple Pay / Google Pay. Wallets avoid typing card details on a phone.', basis: 'convention' });
  if (x.job.trim() && !x.job.toLowerCase().split(/\W+/).filter((w) => w.length > 4).some((w) => t.includes(w))) out.push({ tone: 'info', text: `The page doesn’t use this persona’s own words for their goal (“${clean(x.job)}”). Consider echoing them in the headline for this audience variation.`, basis: 'convention' });
  return out;
}

// ------------------------------------------------------------------ copy

export interface CopyOption { kind: 'headline' | 'subheadline' | 'cta'; text: string; angle: string }

/** Rule-based options built only from what the user typed. Never invents proof. */
export function generateCopy(v: ValueProp, p: Paywall, x?: Persona): CopyOption[] {
  const out: CopyOption[] = [];
  const outcome = clean(v.outcome), problem = clean(v.problem), customer = clean(v.customer || x?.name || ''), proof = clean(v.proof), diff = clean(v.differentiator);
  if (outcome) {
    out.push({ kind: 'headline', text: cap(outcome), angle: 'Outcome first' });
    if (problem) out.push({ kind: 'headline', text: `${cap(outcome)}, without ${lower1(problem)}`, angle: 'Outcome + removed pain' });
    if (customer) out.push({ kind: 'headline', text: `${cap(outcome)}. Built for ${lower1(customer)}`, angle: 'Outcome + who it’s for' });
  }
  if (problem && /^\w+ing\b/i.test(problem)) out.push({ kind: 'headline', text: `Stop ${lower1(problem)}`, angle: 'Pain first' });
  if (x?.job.trim()) out.push({ kind: 'headline', text: cap(clean(x.job)), angle: `In ${x.name}’s words` });
  if (diff && outcome) out.push({ kind: 'subheadline', text: `${cap(diff)}, so you can ${lower1(outcome)}.`, angle: 'Differentiator → outcome' });
  if (customer && problem) out.push({ kind: 'subheadline', text: `For ${lower1(customer)} who are done with ${lower1(problem)}.`, angle: 'Audience + pain' });
  if (proof) out.push({ kind: 'subheadline', text: `${cap(proof)}.${diff ? ` ${cap(diff)}.` : ''}`, angle: 'Proof (only if true and verifiable)' });
  const pl = mainPlan(p);
  if (pl) {
    if (pl.trialDays > 0) out.push({ kind: 'cta', text: `Start ${pl.trialDays}-day free trial`, angle: 'Says exactly what happens' });
    out.push({ kind: 'cta', text: `Get ${pl.name}`, angle: 'Names the plan' });
    out.push({ kind: 'cta', text: `Continue with ${pl.name}`, angle: 'Low-pressure step' });
  }
  return out;
}

const BUZZ = ['revolutionary', 'world-class', 'best-in-class', 'cutting-edge', 'next-gen', 'next-generation', 'seamless', 'synergy', 'innovative', 'leverage', 'robust', 'game-changing', 'unlock', 'supercharge', 'solution', 'empower'];
const PRESSURE = ['hurry', 'last chance', 'only today', 'act now', 'don’t miss', "don't miss", 'before it’s too late', 'running out', 'limited time'];
const WEAK_CTA = ['submit', 'click here', 'go', 'ok', 'continue', 'learn more', 'proceed'];

const syllables = (w: string) => { const s = w.toLowerCase().replace(/[^a-z]/g, ''); if (!s) return 0; if (s.length <= 3) return 1; const m = s.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '').match(/[aeiouy]{1,2}/g); return Math.max(1, m?.length ?? 1); };
/** Flesch reading ease (English). Rough for short texts; shown as a guide only. */
export function readingEase(text: string): number {
  const words = text.match(/[A-Za-z’']+/g) ?? []; if (!words.length) return NaN;
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) ?? []).length);
  const syl = words.reduce((t, w) => t + syllables(w), 0);
  return Math.round(206.835 - 1.015 * (words.length / sentences) - 84.6 * (syl / words.length));
}

export interface CopyCheck { score: number; notes: { ok: boolean; text: string }[] }

/** Heuristic copy review. Conventions, not research findings; the score is a checklist tally. */
export function evaluateCopy(text: string, kind: CopyOption['kind']): CopyCheck {
  const t = text.trim(), l = t.toLowerCase();
  const words = t.split(/\s+/).filter(Boolean).length;
  const notes: CopyCheck['notes'] = [];
  const add = (ok: boolean, msg: string) => notes.push({ ok, text: msg });
  if (!t) return { score: 0, notes: [{ ok: false, text: 'Empty.' }] };
  if (kind === 'headline') add(words >= 3 && words <= 12, words < 3 ? 'Very short: may not say what people get.' : words > 12 ? `${words} words: long for a headline; people scan the first few words.` : `${words} words: scannable.`);
  if (kind === 'subheadline') add(words <= 30, words > 30 ? `${words} words: trim to one idea.` : `${words} words.`);
  if (kind === 'cta') {
    add(words >= 2 && words <= 5, words < 2 ? 'One word rarely says what happens next.' : words > 5 ? 'Long for a button.' : 'Short and specific.');
    add(!WEAK_CTA.includes(l), WEAK_CTA.includes(l) ? `“${t}” doesn’t say what happens. Name the result (“Start free trial”).` : 'Says what happens.');
  }
  const buzz = BUZZ.filter((b) => l.includes(b));
  add(!buzz.length, buzz.length ? `Vague words: ${buzz.join(', ')}. Replace with something concrete.` : 'No buzzwords.');
  const pressure = PRESSURE.filter((b) => l.includes(b));
  add(!pressure.length, pressure.length ? `Pressure wording (${pressure.join(', ')}). Only use urgency that is real.` : 'No pressure wording.');
  if (kind !== 'cta') {
    add(/\byou(r)?\b/.test(l) || /^[a-z]+\b/i.test(t) && !/^(the|our|we|a|an)\b/i.test(t), /\b(we|our)\b/.test(l) && !/\byou(r)?\b/.test(l) ? 'Talks about “we/our” more than the reader.' : 'Reader-focused.');
    const ease = readingEase(t);
    if (isFinite(ease)) add(ease >= 50, ease >= 50 ? `Easy to read (reading ease ${ease}).` : `Harder to read (reading ease ${ease}); use shorter words.`);
  }
  add(!/[!]{1,}/.test(t) || kind === 'cta', /!/.test(t) ? 'Exclamation marks can read as hype.' : 'Calm tone.');
  let score = Math.round((notes.filter((n) => n.ok).length / notes.length) * 100);
  if (kind === 'cta' && WEAK_CTA.includes(l)) score = Math.min(score, 40); // a label that doesn't say what happens fails the main job
  if (pressure.length) score = Math.min(score, 50);
  return { score, notes };
}

// ------------------------------------------------------------------ pricing & economics

export interface UnitEconomics {
  arpu: number; arpuSource: 'design' | 'you'; churn: number; lifetimeMonths: number; ltv: number; ratio: number; payback: number; annualCash: number; lifetimeModel: boolean;
}

/** LTV, LTV:CAC and CAC payback. ARPU comes from the design's recommended plan unless typed in. */
export function unitEconomics(p: Paywall, e: Economics): UnitEconomics | null {
  const pl = mainPlan(p); if (!pl && e.arpu === null) return null;
  const m = Math.min(100, Math.max(0, e.margin)) / 100;
  if (p.pricing.model === 'lifetime' || p.pricing.model === 'one-time') {
    const price = pl ? (pl.lifetime || pl.annual || pl.monthly) : e.arpu ?? 0;
    const ltv = price * m;
    return { arpu: price, arpuSource: e.arpu === null ? 'design' : 'you', churn: NaN, lifetimeMonths: NaN, ltv, ratio: e.cac > 0 ? ltv / e.cac : NaN, payback: NaN, annualCash: price, lifetimeModel: true };
  }
  const share = Math.min(100, Math.max(0, e.annualShare)) / 100;
  const monthlyPrice = pl ? pl.monthly || pl.annual / 12 : 0, annualPM = pl ? (pl.annual || pl.monthly * 12) / 12 : 0;
  const arpu = e.arpu ?? (share * annualPM + (1 - share) * monthlyPrice);
  const cm = Math.min(99.9, Math.max(0, e.churnMonthly)) / 100;
  const ca = 1 - Math.pow(1 - Math.min(99.9, Math.max(0, e.churnAnnual)) / 100, 1 / 12);
  const churn = share * ca + (1 - share) * cm;
  const lifetimeMonths = churn > 0 ? 1 / churn : Infinity;
  const ltv = churn > 0 ? (arpu * m) / churn : Infinity;
  return { arpu, arpuSource: e.arpu === null ? 'design' : 'you', churn, lifetimeMonths, ltv, ratio: e.cac > 0 ? ltv / e.cac : NaN, payback: e.cac > 0 && arpu * m > 0 ? e.cac / (arpu * m) : NaN, annualCash: pl ? pl.annual : 0, lifetimeModel: false };
}

export function economicsInsights(u: UnitEconomics | null, e: Economics): Insight[] {
  if (!u) return [{ tone: 'info', text: 'Add a paid plan, or type your real average revenue per customer, to see unit economics.', basis: 'your data' }];
  const out: Insight[] = [];
  if (!u.lifetimeModel && !e.churnMonthly && !e.churnAnnual) out.push({ tone: 'info', text: 'Enter churn to estimate customer lifetime value. Use your billing data (Stripe, RevenueCat, App Store Connect); a guess makes the LTV a guess too.', basis: 'your data' });
  if (isFinite(u.ratio)) out.push(u.ratio >= 3 ? { tone: 'good', text: `LTV is ${u.ratio.toFixed(1)}× acquisition cost, at or above the common 3× rule of thumb.`, basis: 'convention', sources: ['skok-saas-metrics'] }
    : u.ratio >= 1 ? { tone: 'warn', text: `LTV is ${u.ratio.toFixed(1)}× acquisition cost, below the common 3× rule of thumb. Raise retention or price, or lower acquisition cost.`, basis: 'convention', sources: ['skok-saas-metrics'] }
    : { tone: 'warn', text: `Each customer is worth less than it costs to acquire them (${u.ratio.toFixed(2)}×).`, basis: 'your data' });
  if (isFinite(u.payback)) out.push(u.payback <= 12 ? { tone: 'good', text: `Acquisition cost is earned back in about ${Math.ceil(u.payback)} month${Math.ceil(u.payback) === 1 ? '' : 's'} (common target: within 12).`, basis: 'convention', sources: ['skok-saas-metrics'] }
    : { tone: 'warn', text: `Acquisition cost takes about ${Math.ceil(u.payback)} months to earn back (common target: within 12). Annual plans paid upfront shorten this in cash terms.`, basis: 'convention', sources: ['skok-saas-metrics'] });
  if (!u.lifetimeModel && isFinite(u.lifetimeMonths) && u.payback > u.lifetimeMonths) out.push({ tone: 'warn', text: 'The average customer leaves before acquisition cost is paid back.', basis: 'your data' });
  return out;
}

/** Strategy-level observations about the price structure. Distinct from the decision scoring. */
export function pricingStrategy(p: Paywall): Insight[] {
  const out: Insight[] = [];
  const paid = paidPlans(p).filter((x) => x.monthly > 0).sort((a, b) => a.monthly - b.monthly);
  for (let i = 1; i < paid.length; i++) {
    const r = paid[i].monthly / paid[i - 1].monthly;
    if (r > 3) out.push({ tone: 'warn', text: `${paid[i].name} costs ${r.toFixed(1)}× ${paid[i - 1].name}. A big jump makes the upgrade hard to justify; check the extra value is as big, or add a step between.`, basis: 'convention' });
    else if (r < 1.25) out.push({ tone: 'warn', text: `${paid[i].name} is only ${Math.round((r - 1) * 100)}% more than ${paid[i - 1].name}. Tiers this close can look interchangeable; differentiate or merge them.`, basis: 'convention' });
  }
  for (const pl of paidPlans(p)) {
    if (pl.monthly > 0 && pl.annual > 0) {
      const d = 1 - pl.annual / (pl.monthly * 12);
      if (d <= 0) out.push({ tone: 'warn', text: `${pl.name}: annual billing isn’t cheaper than 12 monthly payments, so there’s no reason to commit for a year.`, basis: 'convention' });
      else if (d > 0.4) out.push({ tone: 'info', text: `${pl.name}: annual saves ${Math.round(d * 100)}%. A very large gap can make the monthly price look like a penalty; many products discount around two months (≈17%).`, basis: 'convention' });
    }
  }
  const trials = p.plans.filter((x) => isPaid(x) && x.trialDays > 0);
  for (const pl of trials) {
    if (pl.trialDays <= 4 && pl.annual > 0) out.push({ tone: 'info', text: `${pl.name}: ${pl.trialDays}-day trial. In RevenueCat’s 2025–26 data, annual-plan trials of 4 days or less converted at about 24% vs about 43% at 10–16 days. Observational data, mostly mobile apps: test a longer trial.`, basis: 'benchmark', sources: ['rc-trial-length'] });
    if (pl.trialDays > 32) out.push({ tone: 'info', text: `${pl.name}: ${pl.trialDays}-day trial is longer than the ranges RevenueCat reports; make sure people reach value well before it ends, and remind them before it renews.`, basis: 'benchmark', sources: ['rc-trial-length'] });
  }
  if (p.pricing.model === 'freemium') out.push({ tone: 'info', text: 'Freemium: RevenueCat reports a median Day-35 conversion of 2.1% for freemium apps vs 10.7% with a hard paywall. That’s correlation across very different apps, not proof that a hard paywall would work for you.', basis: 'benchmark', sources: ['rc-sosa-2026'] });
  if (p.plans.some((x) => x.lifetime > 0) && p.plans.some((x) => x.monthly > 0 || x.annual > 0)) {
    const pl = p.plans.find((x) => x.lifetime > 0 && x.annual > 0);
    if (pl) out.push({ tone: 'info', text: `${pl.name}: lifetime costs ${(pl.lifetime / pl.annual).toFixed(1)} years of the annual price. Below your typical customer lifetime, it can cannibalise subscription revenue.`, basis: 'convention' });
  }
  if (!out.length) out.push({ tone: 'good', text: 'No structural pricing issues found.', basis: 'convention' });
  return out;
}

// ------------------------------------------------------------------ upsell & cross-sell

export interface UpgradeStep { from: string; to: string; extra: string[]; deltaMonthly: number; message: string }

/** Upgrade messages computed from the plans and comparison table. */
export function upsellIdeas(p: Paywall): { upgrades: UpgradeStep[]; insights: Insight[] } {
  const cur = p.pricing.currency;
  const plans = p.plans.slice().sort((a, b) => (a.monthly || a.annual / 12 || a.lifetime) - (b.monthly || b.annual / 12 || b.lifetime));
  const upgrades: UpgradeStep[] = [];
  const truthy = (v: boolean | string | undefined) => v === true || (typeof v === 'string' && v.trim() !== '' && !/^(no|—|-|0|none)$/i.test(v.trim()));
  for (let i = 1; i < plans.length; i++) {
    const a = plans[i - 1], b = plans[i];
    const fromTable = p.features.rows.filter((r) => truthy(r.values[b.id]) && !truthy(r.values[a.id])).map((r) => r.label);
    const fromList = b.features.filter((f) => !a.features.some((g) => g.toLowerCase() === f.toLowerCase()) && !/^everything in/i.test(f));
    const extra = [...new Set([...fromTable, ...fromList])].slice(0, 4).map(lower1);
    const pm = (x: Plan) => x.monthly || x.annual / 12;
    const delta = Math.round((pm(b) - pm(a)) * 100) / 100;
    if (!extra.length) continue;
    upgrades.push({ from: a.name, to: b.name, extra, deltaMonthly: delta, message: `Everything in ${a.name}, plus ${extra.join(', ').replace(/, ([^,]*)$/, ' and $1')}${delta > 0 ? `, for ${money(delta, cur)} more a month` : ''}.` });
  }
  const insights: Insight[] = [];
  if (plans.length > 1 && !upgrades.length) insights.push({ tone: 'warn', text: 'Higher plans don’t list anything the lower plan lacks, so there’s no visible reason to upgrade. Fill in the comparison table or plan features.', basis: 'convention' });
  const monthlyOnly = paidPlans(p).filter((x) => x.monthly > 0 && x.annual > 0 && x.annual < x.monthly * 12);
  for (const pl of monthlyOnly.slice(0, 2)) insights.push({ tone: 'info', text: `Annual upgrade for ${pl.name}: “Switch to yearly and save ${money(Math.round((pl.monthly * 12 - pl.annual) * 100) / 100, cur)} a year”. Show it after a few successful months, not as a pre-ticked box.`, basis: 'convention' });
  const ao = p.checkout.addOns;
  if (ao.some((a) => a.preselected)) insights.push({ tone: 'warn', text: 'Pre-ticked add-ons are a recognised dark pattern and are banned for EU consumers. Let people opt in.', basis: 'research', sources: ['mathur-2019'] });
  if (ao.length > 3) insights.push({ tone: 'warn', text: `${ao.length} add-ons in checkout add decisions at the moment of payment. Keep 1–3 relevant ones, or offer the rest after purchase.`, basis: 'convention' });
  const pl = mainPlan(p);
  if (pl && ao.length) {
    const pm = pl.monthly || pl.annual / 12 || pl.lifetime;
    const big = ao.filter((a) => pm > 0 && a.price > pm * 0.5);
    if (big.length) insights.push({ tone: 'info', text: `${big.map((a) => a.label).join(', ')} cost${big.length === 1 ? 's' : ''} over half the plan price. Big add-ons at checkout can stall payment; test offering them on the confirmation screen.`, basis: 'convention' });
  }
  if (!ao.length && paidPlans(p).length) insights.push({ tone: 'info', text: 'No cross-sells. If there’s a genuinely related extra (extra seats, priority support, a companion product), offer it after purchase, where it doesn’t add friction to paying.', basis: 'convention' });
  return { upgrades, insights };
}

// ------------------------------------------------------------------ funnel

const LEAK_DIMS: { re: RegExp; dims: Dim[] }[] = [
  { re: /paywall|pricing|plan|visited|saw/i, dims: ['value', 'hierarchy', 'complexity', 'pricing', 'cta', 'trust'] },
  { re: /button|checkout|started/i, dims: ['friction', 'checkout', 'abandonment'] },
  { re: /payment|pay|paid|trial/i, dims: ['trust', 'checkout', 'abandonment', 'friction'] },
];

export interface FunnelStepResult { label: string; count: number; rate: number; drop: number }
export interface FunnelResult { steps: FunnelStepResult[]; overall: number; worst: FunnelStepResult | null; related: Decision[] }

/** Step-by-step conversion from the user's own counts; links the biggest leak to the design decisions most likely involved. */
export function analyseFunnel(p: Paywall, rows: FunnelRow[]): FunnelResult {
  const filled = rows.filter((r) => r.count !== null && r.count >= 0) as (FunnelRow & { count: number })[];
  const steps: FunnelStepResult[] = filled.map((r, i) => {
    const prev = i ? filled[i - 1].count : r.count;
    const rate = prev > 0 ? r.count / prev : NaN;
    return { label: r.label, count: r.count, rate, drop: i && isFinite(rate) ? 1 - rate : 0 };
  });
  const worst = steps.slice(1).reduce<FunnelStepResult | null>((w, s) => (!w || s.drop > w.drop ? s : w), null);
  const overall = steps.length > 1 && steps[0].count > 0 ? steps[steps.length - 1].count / steps[0].count : NaN;
  let related: Decision[] = [];
  if (worst && worst.drop > 0) {
    const dims = LEAK_DIMS.find((x) => x.re.test(worst.label))?.dims ?? ['abandonment'];
    related = evaluatePaywall(p).decisions.filter((d) => d.polarity === 'negative' && Object.keys(d.impacts).some((k) => dims.includes(k as Dim))).slice(0, 5);
  }
  return { steps, overall, worst, related };
}

// ------------------------------------------------------------------ competitor benchmark

export interface BenchRow { id: string; name: string; overall: number; conversion: number; ethics: number; plans: number; cheapest: string; recommended: string; trial: string; guarantee: string; cancel: string; renewal: string; dims: Record<Dim, number> }

export function benchmarkRow(p: Paywall): BenchRow {
  const e = evaluatePaywall(p);
  const cur = p.pricing.currency;
  const paid = paidPlans(p);
  const pm = (x: Plan) => x.monthly || (x.annual ? x.annual / 12 : x.lifetime);
  const cheapest = paid.slice().sort((a, b) => pm(a) - pm(b))[0];
  const rec = mainPlan(p);
  const fmt = (x?: Plan) => (x ? `${money(Math.round(pm(x) * 100) / 100, cur)}${x.monthly || x.annual ? '/mo' : ' once'}` : 'Free only');
  const maxTrial = Math.max(0, ...p.plans.map((x) => x.trialDays));
  return {
    id: p.id, name: p.name, overall: e.overall, conversion: e.scores.conversion, ethics: e.ethics.length, plans: p.plans.length,
    cheapest: fmt(cheapest), recommended: rec ? `${rec.name} · ${fmt(rec)}` : '—', trial: maxTrial ? `${maxTrial} days` : 'None',
    guarantee: p.trust.guaranteeDays ? `${p.trust.guaranteeDays} days` : 'None', cancel: p.checkout.cancelFlow === 'one-click' ? 'Online, one click' : p.checkout.cancelFlow === 'multi-step' ? 'Online, several steps' : 'Contact support',
    renewal: p.trust.showRenewalTerms ? 'Shown' : 'Not shown', dims: e.scores,
  };
}

/** Where the first design is behind the best of the others, by 10+ points. */
export function benchmarkGaps(rows: BenchRow[]): Insight[] {
  if (rows.length < 2) return [];
  const [me, ...others] = rows;
  const out: Insight[] = [];
  for (const d of DIMS) {
    const best = others.reduce((b, r) => (r.dims[d.id] > b.dims[d.id] ? r : b), others[0]);
    const gap = best.dims[d.id] - me.dims[d.id];
    if (gap >= 10) out.push({ tone: 'warn', text: `${d.label}: ${best.name} scores ${best.dims[d.id]} vs your ${me.dims[d.id]}. Open the Score tab on both to see which decisions make the difference.`, basis: 'convention' });
  }
  const theirEthics = others.filter((r) => r.ethics > 0);
  if (theirEthics.length) out.push({ tone: 'info', text: `${theirEthics.map((r) => r.name).join(', ')} use${theirEthics.length === 1 ? 's' : ''} patterns flagged by the ethics check. Don’t copy those, even if they appear to work for them.`, basis: 'convention' });
  if (!out.length) out.push({ tone: 'good', text: `${me.name} is level with or ahead of the others on every dimension (within 10 points).`, basis: 'convention' });
  return out;
}
