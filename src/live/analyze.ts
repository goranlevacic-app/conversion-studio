// Page facts → (1) audit answers, each with evidence and a confidence, for the user to review, and
// (2) measured checks that answers can't express: real contrast, text and target sizes, pre-ticked
// boxes, ticking timers. Heuristic reading of a page: every answer is shown with what it was based on.
import { DEFAULT_ANSWERS, type AuditAnswers } from '../paywall/audit';
import type { PaymentMethod } from '../paywall/types';
import { contrast, toHex } from '../engine/color';
import type { PageFacts, FactText } from './facts';

export type Confidence = 'found' | 'guess' | 'not-found';
export interface Evidence { field: keyof AuditAnswers; label: string; status: Confidence; note: string }
export interface LiveCheck { id: string; tone: 'bad' | 'warn' | 'good' | 'info'; title: string; detail: string; examples?: string[]; standard?: string }
export interface LiveReport {
  source: PageFacts['source']; capturedAt: string; viewport: PageFacts['viewport'];
  read: string; checks: LiveCheck[]; evidence: Evidence[];
  /** Present when several screens (a flow or prototype) were analyzed together. */
  flow?: import('./flow').FlowSummary;
  /** Present when the page was captured at device sizes (screenshots kept in this browser). */
  captureId?: string;
  devices?: { device: string; width: number; height: number; counts: { bad: number; warn: number; good: number } }[];
}

// ---------------------------------------------------------------- colour

interface RGBA { r: number; g: number; b: number; a: number }
export function parseColor(c?: string): RGBA | null {
  if (!c) return null;
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i.exec(c.trim());
  if (m) { const a = m[4] === undefined ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); return { r: +m[1], g: +m[2], b: +m[3], a }; }
  const h = /^#([0-9a-f]{3,8})$/i.exec(c.trim());
  if (h) { let x = h[1]; if (x.length === 3) x = x.split('').map((y) => y + y).join(''); return { r: parseInt(x.slice(0, 2), 16), g: parseInt(x.slice(2, 4), 16), b: parseInt(x.slice(4, 6), 16), a: x.length === 8 ? parseInt(x.slice(6, 8), 16) / 255 : 1 }; }
  return null;
}
const over = (fg: RGBA, bg: RGBA): RGBA => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
/** WCAG contrast of text colour on its (opaque-composited) background, or null if unknown. */
export function textContrast(color?: string, bg?: string): number | null {
  const f = parseColor(color), b0 = parseColor(bg); if (!f || !b0) return null;
  const b = b0.a < 1 ? over(b0, { r: 255, g: 255, b: 255, a: 1 }) : b0;
  return contrast(toHex(over(f, b)), toHex(b));
}
const isLarge = (t: FactText) => (t.size ?? 16) >= 24 || ((t.size ?? 16) >= 18.66 && (t.weight ?? 400) >= 700);
/** Contrast we trust: below 1.25:1 the text would be practically invisible, which on a live page almost
 *  always means its real background is a pseudo-element, image or overlay we can't see. */
const measurable = (t: FactText) => { const c = textContrast(t.color, t.bg); return c === null || c < 1.25 ? null : c; };

// ---------------------------------------------------------------- answers

const PAYS: [RegExp, PaymentMethod][] = [[/\b(credit|debit) card\b|\bvisa\b|mastercard|\bamex\b|card number/, 'card'], [/paypal/, 'paypal'], [/apple ?pay/, 'apple-pay'], [/google ?pay|\bgpay\b/, 'google-pay'], [/\bsepa\b/, 'sepa'], [/klarna/, 'klarna']];
const ESSENTIAL = /e-?mail|card|cvc|cvv|expir|name|address|street|city|zip|postal|post code|country|phone|password|state|province|iban/i;

export function inferAnswers(f: PageFacts): { answers: AuditAnswers; evidence: Evidence[] } {
  const a: AuditAnswers = { ...DEFAULT_ANSWERS, payments: [] };
  const ev: Evidence[] = [];
  const add = (field: keyof AuditAnswers, label: string, status: Confidence, note: string) => ev.push({ field, label, status, note });
  const all = f.texts.map((t) => t.t);
  const body = [...all, ...f.buttons.map((b) => b.label), ...f.checkboxes.map((c) => c.label)].join(' \n ');
  const lower = body.toLowerCase();
  const has = (re: RegExp) => re.test(lower);
  const quote = (re: RegExp) => { const m = re.exec(body); return m ? `“${m[0].trim().slice(0, 70)}”` : ''; };

  a.name = f.source.title.replace(/\s*[|·–-]\s*[^|·–-]*$/, '').slice(0, 60) || f.source.title;
  a.device = f.viewport ? (f.viewport.w < 600 ? 'mobile' : 'desktop') : 'desktop';
  add('device', 'Seen on', f.viewport ? 'found' : 'guess', f.viewport ? `Captured at ${f.viewport.w}px wide` : 'No layout in pasted HTML: assumed desktop');

  // Type of page
  const shop = has(/add to (cart|bag|basket)|subtotal|shipping|your (cart|bag|basket)/) && !has(/per month|\/mo\b|per year|subscription|subscribe/);
  a.kind = shop ? 'ecommerce-checkout' : has(/subscribe to (read|continue)|you('ve| have) (reached|read) your|free articles?/) ? 'content-paywall' : f.cards.length >= 2 ? 'saas-paywall' : has(/\bupgrade\b/) && !has(/pricing|compare plans/) ? 'freemium-upgrade' : f.viewport && f.viewport.w < 600 && (has(/restore purchases?|start (my|your) free trial|unlock/)) ? 'app-paywall' : 'saas-paywall';
  add('kind', 'Type', 'guess', { 'ecommerce-checkout': 'Cart / shipping words, no subscription', 'content-paywall': 'Article-limit wording', 'freemium-upgrade': '“Upgrade” wording', 'app-paywall': 'Narrow screen with app-store wording', 'saas-paywall': 'Plans and prices' }[a.kind]);

  // Headline: h1, else the largest text in the first screen
  const firstScreen = f.texts.filter((t) => t.y === undefined || t.y < (f.viewport?.h ?? 900) * 1.2);
  const h1 = f.texts.find((t) => t.heading === 1) ?? [...firstScreen].sort((x, y) => (y.size ?? 0) - (x.size ?? 0))[0];
  if (h1) { a.headline = h1.t.slice(0, 120); add('headline', 'Headline', 'found', `${h1.heading === 1 ? 'Page heading' : 'Largest text'}: “${a.headline.slice(0, 60)}”`); }
  else add('headline', 'Headline', 'not-found', 'No heading found');

  // Plans
  let ctaFound = false;
  if (f.cards.length) {
    // The plan model holds monthly prices: a price shown per year counts as a twelfth of it.
    const amountsIn = (t: string) => [...t.matchAll(/(?:R\$|A\$|CHF|US\$|[€$£¥₹])\s?(\d{1,6}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,6}(?:[.,]\d{1,2})?)\s?(?:€|zł|kr)/g)].map((m) => Number((m[1] || m[2]).replace(/[.,](\d{3})(?!\d)/g, '$1').replace(',', '.')));
    // Only the text carrying the card's own price decides ("$10/month · billed $120 yearly" stays monthly).
    const yearly = (c: PageFacts['cards'][number]) => c.price > 0 && c.texts.some((t) => t.length < 40 && amountsIn(t).includes(c.price) && /\/ ?(yr|year)\b|per year|a year|\/ ?annum|annually|yearly/i.test(t) && !/\/ ?mo(nth)?\b|per month|a month|monthly/i.test(t));
    const monthlyOf = (c: PageFacts['cards'][number]) => (yearly(c) ? Math.round((c.price / 12) * 100) / 100 : c.price);
    a.plans = f.cards.map((c) => `${c.name}: ${monthlyOf(c) || 'Free'}`).join(', ');
    const conv = f.cards.filter(yearly);
    a.currency = f.cards.find((c) => c.currency)?.currency.replace(/^(US)?\$$/, '$').replace(/^EUR$/, '€').replace(/^USD$/, '$').replace(/^GBP$/, '£') || a.currency;
    a.recommended = f.cards.findIndex((c) => c.highlighted);
    const lines = Math.max(...f.cards.map((c) => c.texts.length - 4));
    a.featureLines = lines <= 0 ? 'none' : lines >= 10 ? 'many' : 'few';
    add('plans', 'Plans and prices', 'found', `${f.cards.length} plan card(s): ${a.plans}${conv.length ? ` (monthly; shown per year: ${conv.map((c) => `${c.name} ${c.price}/yr`).join(', ')})` : ''}`);
    add('recommended', 'Recommended plan', a.recommended >= 0 ? 'found' : 'guess', a.recommended >= 0 ? `“${f.cards[a.recommended].name}” is highlighted` : 'No plan is highlighted');
    const cta = (f.cards[a.recommended >= 0 ? a.recommended : 0]?.cta) || '';
    if (cta) { a.ctaLabel = cta; ctaFound = true; add('ctaLabel', 'Main button', 'found', `In the ${a.recommended >= 0 ? 'recommended' : 'first'} plan: “${cta}”`); }
  } else {
    const prices = all.filter((t) => /(R\$|A\$|CHF|[€$£¥₹])\s?\d|\d\s?(€|zł|kr)/.test(t) && t.length < 40);
    if (prices.length) { a.plans = prices.slice(0, 4).map((p, i) => `Price ${i + 1}: ${p.replace(/[^\d.,]/g, '')}`).join(', '); add('plans', 'Plans and prices', 'guess', `No plan cards; prices seen: ${prices.slice(0, 4).join(', ')}`); }
    else add('plans', 'Plans and prices', 'not-found', 'No prices found. Enter the plans by hand.');
  }
  if (!ctaFound) {
    const main = [...f.buttons].sort((x, y) => (y.w ?? 0) * (y.h ?? 0) - (x.w ?? 0) * (x.h ?? 0)).find((b) => b.label.length < 40 && !/menu|close|log ?in|sign ?in|cookie|accept|reject/i.test(b.label));
    if (main) { a.ctaLabel = main.label; add('ctaLabel', 'Main button', 'guess', `Largest button: “${main.label}”`); }
  }

  // Billing, savings, trial
  const monthly = has(/per month|\/ ?mo\b|\/ ?month|monthly|a month/), annual = has(/per year|\/ ?yr\b|\/ ?year|annual|yearly|a year|billed annually/);
  a.billing = monthly && annual ? 'both' : annual ? 'annual' : has(/one[- ]time|lifetime|pay once|\bonce\b/) ? 'one-time' : monthly ? 'monthly' : a.kind === 'ecommerce-checkout' ? 'one-time' : 'monthly';
  add('billing', 'Billing', monthly || annual ? 'found' : 'guess', monthly && annual ? 'Both monthly and yearly prices mentioned' : annual ? 'Only yearly prices mentioned' : monthly ? 'Only monthly prices mentioned' : 'No billing period found');
  a.savingsShown = has(/save\s?(up to\s?)?\d+\s?%|\d+\s?%\s?off|\d+ months? free|two months free/);
  if (a.billing === 'both') add('savingsShown', 'Annual saving shown', a.savingsShown ? 'found' : 'guess', a.savingsShown ? quote(/save\s?(up to\s?)?\d+\s?%|\d+\s?%\s?off|\d+ months? free/i) : 'No saving shown');
  const trial = /(\d+)[- ]?(day|week|month)s? (?:of )?(?:free )?trial|free (?:for|trial of) (\d+) (day|week)s?/.exec(lower);
  a.trialDays = trial ? Number(trial[1] ?? trial[3]) * ((trial[2] ?? trial[4]) === 'week' ? 7 : (trial[2] ?? trial[4]) === 'month' ? 30 : 1) : 0;
  add('trialDays', 'Free trial', trial ? 'found' : 'guess', trial ? quote(/\d+[- ]?(day|week|month)s? (of )?(free )?trial|free (for|trial of) \d+ (day|week)s?/i) : 'No trial mentioned');

  a.comparisonTable = f.tables > 0 || has(/compare (all )?(plans|features)/) || all.filter((t) => /^[✓✔✗✕—–-]$/.test(t)).length >= 6;
  add('comparisonTable', 'Comparison table', a.comparisonTable ? 'found' : 'guess', a.comparisonTable ? (f.tables ? `${f.tables} table(s) on the page` : '“Compare plans” or a grid of ✓ marks') : 'None found');
  a.benefits = Math.min(10, firstScreen.filter((t) => /^[✓✔•]/.test(t.t)).length);

  // Trust & honesty
  a.renewalTermsVisible = has(/renews?\b|auto-?renew|billed (annually|yearly|monthly|every)|after (your|the) (free )?trial|then [€$£]?\d|until (you )?cancel/);
  add('renewalTermsVisible', 'Renewal terms shown', a.renewalTermsVisible ? 'found' : 'guess', a.renewalTermsVisible ? quote(/[^.\n]{0,40}(renews?|auto-?renew|billed (annually|yearly|monthly|every)|after (your|the) (free )?trial|until (you )?cancel)[^.\n]{0,40}/i) : 'No renewal wording found near the prices');
  const countdown = f.tickingTimer || has(/\b\d{1,2}:\d{2}:\d{2}\b/) || has(/offer ends in|ends in \d|only \d+ (left|spots?|seats?)|hurry/);
  const dated = has(/(ends|until|valid (until|through)) (on )?(\d{1,2}[./]\d{1,2}|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/);
  a.discount = countdown && !dated ? 'countdown-no-deadline' : countdown || has(/\d+\s?% off|limited[- ]time|sale\b|discount/) ? 'real-deadline' : 'none';
  add('discount', 'Discount / urgency', a.discount === 'none' ? 'guess' : 'found', a.discount === 'countdown-no-deadline' ? `${f.tickingTimer ? 'A timer is ticking on the page' : 'Countdown wording'} with no end date. Reload the page: if it restarts, it’s fake urgency.` : a.discount === 'real-deadline' ? `${quote(/\d+\s?% off|limited[- ]time|sale\b|discount|offer ends[^.\n]{0,30}/i)}: check the end date is real` : 'No discount or urgency wording');
  const feeM = /(service|processing|booking|handling|convenience|admin(istration)?) fee/.exec(lower);
  a.fees = feeM ? 'upfront' : 'none';
  add('fees', 'Extra fees', feeM ? 'found' : 'guess', feeM ? `“${feeM[0]}” shown on this page. If it only appears later in checkout, change this to “Only appear in checkout”.` : 'No fee wording on this page (fees added later can’t be seen from one page)');
  const quotes = all.filter((t) => /^[“"«].{25,}[”"»]$/.test(t) || (/^.{40,}$/.test(t) && /★{4,5}|⭐/.test(t)));
  const named = all.filter((t) => /^[—–-]\s?[A-Z][a-z]+ [A-Z]/.test(t) || /^[A-Z][a-z]+ [A-Z][a-z.]+,\s/.test(t)).length;
  a.testimonials = quotes.length ? (named ? 'real' : 'unverified') : 'none';
  add('testimonials', 'Testimonials', quotes.length ? 'guess' : 'guess', quotes.length ? `${quotes.length} quote(s)${named ? ', with names' : ', no names'}. Whether they’re real can’t be seen from the page.` : 'None found');
  // A usage claim: "used/trusted by …" wording, or a big number (1,000+, 10k, 2M+) of customers/teams/…
  const sp = /(used|trusted|loved|chosen|relied on) by\s+(over\s+|more than\s+)?[\d,.]+\s?(k|m|million|\+)?\s*\w*|\b(\d{1,3}([,.]\d{3})+|\d{4,}|\d+(\.\d)?\s?[km])\+?\s+(happy\s+)?(customers|teams|users|companies|businesses|members|developers|people)/i.exec(body);
  a.socialProof = sp ? (/\d{1,3}([,.]\d{3})+|\d{2,}/.test(sp[0]) ? 'verified' : 'unverified') : 'none';
  add('socialProof', 'Usage claim', sp ? 'guess' : 'guess', sp ? `“${sp[0]}”: specific numbers look believable, but only the company can verify them` : 'None found');
  const g = /(\d+)[- ]?day (money[- ]back|refund|guarantee)/.exec(lower);
  a.guaranteeDays = g ? Number(g[1]) : 0;
  add('guaranteeDays', 'Money-back guarantee', g ? 'found' : 'guess', g ? `“${g[0]}”` : 'None found');
  a.cancelAnytimeClaim = has(/cancel (at )?any ?time/);
  add('cancelAnytimeClaim', '“Cancel anytime”', a.cancelAnytimeClaim ? 'found' : 'guess', a.cancelAnytimeClaim ? 'Mentioned' : 'Not mentioned');
  add('cancelFlow', 'How cancelling works', 'not-found', 'Can’t be seen from this page. Check the account settings or help centre.');
  const guilt = /no,? (thanks|thank you)?,? ?i('d| would)? (rather|prefer|like|don'?t|do not)[^.\n]{0,40}|i don'?t (want|need|like)[^.\n]{0,40}/i.exec(body);
  const neutral = /\b(not now|maybe later|no thanks|skip|continue (with|for) free|stay on free)\b/i.exec(body);
  a.decline = guilt ? 'guilt' : neutral ? 'neutral' : a.kind === 'saas-paywall' ? 'neutral' : 'none';
  add('decline', 'Way to say no', guilt || neutral ? 'found' : 'guess', guilt ? `Guilt wording: “${guilt[0].trim()}”` : neutral ? `“${neutral[0]}”` : a.kind === 'saas-paywall' ? 'A pricing page can simply be left' : 'No way to decline found');

  // Checkout & design
  const step = /step \d+ (of|\/) (\d+)/.exec(lower);
  if (step) { a.checkoutSteps = Number(step[2]); add('checkoutSteps', 'Checkout steps', 'found', `“${step[0]}”`); }
  else add('checkoutSteps', 'Checkout steps', 'not-found', 'Only this page was read. Count the steps after choosing a plan.');
  a.accountRequired = f.inputs.some((i) => i.type === 'password') || has(/create (an |your )?account to|sign up to (continue|buy|purchase)|log in to (continue|buy)/);
  add('accountRequired', 'Account required', a.accountRequired ? 'found' : 'guess', a.accountRequired ? (f.inputs.some((i) => i.type === 'password') ? 'A password field is on the page' : quote(/create (an |your )?account to[^.\n]{0,30}|sign up to (continue|buy|purchase)/i)) : 'No account step seen');
  a.payments = PAYS.filter(([re]) => re.test(lower)).map(([, m]) => m);
  add('payments', 'Payment methods', a.payments.length ? 'found' : 'not-found', a.payments.length ? `Mentioned: ${a.payments.join(', ')}` : f.iframes ? `Not visible: ${f.iframes} embedded frame(s) (often the payment form) can’t be read` : 'None mentioned');
  if (!a.payments.length) a.payments = ['card'];
  const firstPay = f.buttons.find((b) => /apple ?pay|google ?pay|paypal|card/i.test(b.label));
  a.walletsFirst = !!firstPay && /apple ?pay|google ?pay/i.test(firstPay.label);
  const pre = f.checkboxes.filter((c) => c.checked && !/terms|agree|accept|remember|privacy|keep me signed/i.test(c.label));
  a.preselectedAddOn = pre.some((c) => /[€$£]\s?\d|\d\s?€|add|insurance|protect|warranty|donat|priority|express|gift|upgrade/i.test(c.label));
  add('preselectedAddOn', 'Paid extra ticked by default', pre.length ? 'found' : 'guess', a.preselectedAddOn ? `Ticked by default: ${pre.map((c) => `“${c.label.slice(0, 50)}”`).join(', ')}` : pre.length ? `No paid extra, but ${pre.map((c) => `“${c.label.slice(0, 50)}”`).join(', ')} is ticked by default (see the consent check)` : `${f.checkboxes.length} checkbox(es), none ticked by default`);
  const optional = f.inputs.filter((i) => !i.required && !ESSENTIAL.test(i.label + ' ' + i.type));
  a.extraFields = Math.min(8, optional.length);
  add('extraFields', 'Optional extra fields', f.inputs.length ? 'guess' : 'not-found', f.inputs.length ? `${f.inputs.length} field(s); ${optional.length} look optional: ${optional.slice(0, 4).map((i) => i.label || i.type).join(', ') || 'none'}` : 'No form on this page');
  a.orderSummary = has(/order summary|subtotal|total (due|today)|you('ll| will) pay|due today/);
  add('orderSummary', 'Order summary', a.orderSummary ? 'found' : 'guess', a.orderSummary ? 'Totals are shown' : 'No order summary on this page');
  add('inlineValidation', 'Errors while typing', 'not-found', 'Can’t tell from a snapshot. Try typing a wrong email in the form.');

  // Market from currency / language
  a.market = a.currency === '€' ? 'eu' : a.currency === '£' ? 'uk' : a.currency === '$' ? 'us' : f.lang && /^(de|fr|es|it|nl|pt|pl|hr|sv|da|fi|cs|sk|sl|el|ro|bg|hu|et|lv|lt)/i.test(f.lang) ? 'eu' : 'global';
  add('market', 'Sold in', 'guess', `From the currency (${a.currency})${f.lang ? ` and page language (${f.lang})` : ''}. Change it if you sell elsewhere.`);

  // Contrast (feeds the answer, details in checks)
  const low = f.texts.filter((t) => { const c = measurable(t); return c !== null && c < (isLarge(t) ? 3 : 4.5); });
  a.lowContrast = low.length >= 2;
  add('lowContrast', 'Hard-to-read text', f.texts.some((t) => t.color && t.bg) ? 'found' : 'not-found', f.texts.some((t) => t.color && t.bg) ? `${new Set(low.map((t) => t.t)).size} text(s) below WCAG contrast` : 'No colour information (pasted HTML)');
  return { answers: a, evidence: ev };
}

// ---------------------------------------------------------------- measured checks

export function liveChecks(f: PageFacts): LiveCheck[] {
  const out: LiveCheck[] = [];
  const layout = !!f.viewport;
  const mobile = !!f.viewport && f.viewport.w < 600;
  // Contrast
  const measured = f.texts.filter((t) => measurable(t) !== null);
  if (measured.length) {
    const seenT = new Set<string>();
    const low = measured.map((t) => ({ t, c: measurable(t)! })).filter(({ t, c }) => c < (isLarge(t) ? 3 : 4.5)).sort((x, y) => x.c - y.c).filter(({ t }) => (seenT.has(t.t) ? false : (seenT.add(t.t), true)));
    out.push(low.length
      ? { id: 'contrast', tone: 'bad', title: `${low.length} text${low.length === 1 ? '' : 's'} below WCAG AA contrast`, detail: `Of ${measured.length} texts measured against their actual background colours (texts over images or gradients are skipped). Normal text needs 4.5:1, large text 3:1.`, examples: low.slice(0, 5).map(({ t, c }) => `“${t.t.slice(0, 50)}” ${c.toFixed(2)}:1`), standard: 'WCAG 2.2 1.4.3' }
      : { id: 'contrast', tone: 'good', title: 'All measured text meets WCAG AA contrast', detail: `${measured.length} texts measured against their actual backgrounds.`, standard: 'WCAG 2.2 1.4.3' });
  }
  // Text size
  const sized = f.texts.filter((t) => t.size);
  if (sized.length) {
    const tiny = sized.filter((t) => (t.size ?? 16) < 12 && t.t.length > 3);
    const fine = tiny.filter((t) => /renew|billed|cancel|trial|auto|terms|fee|tax|vat|per (month|year)/i.test(t.t));
    if (fine.length) out.push({ id: 'fineprint', tone: 'bad', title: 'Price or renewal terms in small print', detail: 'Terms people need before paying are set below 12px. Regulators treat hard-to-read material terms as a problem; make them as readable as the price.', examples: fine.slice(0, 4).map((t) => `“${t.t.slice(0, 60)}” ${t.size}px`) });
    else if (tiny.length) out.push({ id: 'tiny', tone: 'warn', title: `${tiny.length} text${tiny.length === 1 ? '' : 's'} smaller than 12px`, detail: 'Hard to read for many people, especially on phones.', examples: tiny.slice(0, 4).map((t) => `“${t.t.slice(0, 50)}” ${t.size}px`) });
  }
  // Targets
  const sizedButtons = f.buttons.filter((b) => b.h && b.w);
  if (sizedButtons.length) {
    const min = mobile ? 44 : 24;
    const small = sizedButtons.filter((b) => (b.h ?? 99) < min || (b.w ?? 99) < min);
    out.push(small.length
      ? { id: 'targets', tone: mobile ? 'bad' : 'warn', title: `${small.length} button${small.length === 1 ? '' : 's'} smaller than ${min}×${min}px`, detail: mobile ? 'On phones, buttons under 44px are easy to miss (Apple’s guideline; WCAG 2.2 minimum is 24px).' : 'WCAG 2.2 asks for at least 24×24px targets.', examples: small.slice(0, 5).map((b) => `“${b.label.slice(0, 30)}” ${b.w}×${b.h}px`), standard: 'WCAG 2.2 2.5.8' }
      : { id: 'targets', tone: 'good', title: `Buttons are at least ${min}px`, detail: `${sizedButtons.length} buttons measured.`, standard: 'WCAG 2.2 2.5.8' });
  }
  // Pre-ticked boxes
  const pre = f.checkboxes.filter((c) => c.checked && !/remember|keep me signed/i.test(c.label));
  const consent = pre.filter((c) => /newsletter|marketing|offers|news|partners|updates|terms|agree|consent|privacy/i.test(c.label));
  if (pre.length) out.push({ id: 'prechecked', tone: 'bad', title: `${pre.length} box${pre.length === 1 ? ' is' : 'es are'} ticked by default`, detail: consent.length ? 'Pre-ticked consent isn’t valid consent under GDPR, and pre-ticked paid extras are banned for EU consumers.' : 'Pre-ticked paid extras are a recognised dark pattern and banned for EU consumers.', examples: pre.slice(0, 4).map((c) => `“${c.label.slice(0, 60)}”`) });
  // Timer
  if (f.tickingTimer) out.push({ id: 'timer', tone: 'warn', title: 'A countdown is ticking on the page', detail: 'Reload the page and see whether it restarts. A timer that resets, or has no real end, is fake urgency and an unfair practice in the EU and UK.' });
  // Competing calls to action in the first screen
  if (layout) {
    const fold = (f.viewport?.h ?? 800);
    const bold = f.buttons.filter((b) => (b.y ?? 9999) < fold && b.bg && (textContrast(b.bg, 'rgb(255,255,255)') ?? 1) > 2.2 && (textContrast(b.bg, 'rgb(0,0,0)') ?? 99) > 2.2);
    const labels = [...new Set(bold.map((b) => b.label.toLowerCase()))];
    if (labels.length > 3) out.push({ id: 'ctas', tone: 'warn', title: `${labels.length} different filled buttons in the first screen`, detail: 'Several equally strong buttons compete for attention. Make the main action clearly stronger than the rest.', examples: labels.slice(0, 6).map((l) => `“${l}”`) });
  }
  // Embedded payment frames
  if (f.iframes) out.push({ id: 'iframes', tone: 'info', title: `${f.iframes} embedded frame${f.iframes === 1 ? '' : 's'} not read`, detail: 'Payment forms (Stripe, Adyen, PayPal) usually live in embedded frames that other pages can’t read. Check those fields yourself.' });
  if (!layout) out.push({ id: 'no-layout', tone: 'info', title: 'Pasted HTML has no layout', detail: 'Contrast, sizes and positions can’t be measured from HTML alone. Use the bookmarklet on the live page for those.' });
  if (f.source.kind === 'web' && f.texts.length < 15) out.push({ id: 'thin', tone: 'info', title: 'Very little text was found', detail: 'The page may still be loading, or its content sits in frames. Wait until it has fully loaded and run the bookmarklet again.' });
  return out;
}

export function analyzeFacts(f: PageFacts): { answers: AuditAnswers; report: LiveReport } {
  const { answers, evidence } = inferAnswers(f);
  const read = `${f.texts.length} texts, ${f.buttons.length} buttons, ${f.cards.length} plan card${f.cards.length === 1 ? '' : 's'}, ${f.inputs.length} form field${f.inputs.length === 1 ? '' : 's'}, ${f.checkboxes.length} checkbox${f.checkboxes.length === 1 ? '' : 'es'}`;
  return { answers, report: { source: f.source, capturedAt: f.capturedAt, viewport: f.viewport, read, checks: liveChecks(f), evidence } };
}

/**
 * Carries what was actually on the page into the rebuilt design where the audit model only has
 * placeholders: each plan's real feature lines and button label, and the subheadline.
 * Plans are matched by name, so edits in the answers step don't misplace them.
 */
export function enrichFromFacts(p: import('../paywall/types').Paywall, f: PageFacts): import('../paywall/types').Paywall {
  const noise = /^(most popular|recommended|best value|most chosen|popular|new|save\b.*|billed .*|per .*|\/.*|free|[\d\s.,€$£¥₹/]+.*mo.*)$/i;
  const PRICE = /(R\$|A\$|CHF|US\$|[€$£¥₹])\s?\d|\d\s?(€|zł|kr)/;
  const featsByPlan = new Map<string, string[]>();
  const plans = p.plans.map((pl) => {
    const c = f.cards.find((x) => x.name.toLowerCase() === pl.name.toLowerCase());
    if (!c) return pl;
    const feats = c.texts.filter((t) => t !== c.name && t !== c.cta && t.length > 2 && t.length < 70 && !PRICE.test(t) && !noise.test(t.trim()) && !/^[✓✔•·]$/.test(t)).map((t) => t.replace(/^[✓✔•·-]\s*/, ''));
    featsByPlan.set(pl.id, feats);
    const tagline = feats.length > 1 && feats[0].length < 40 ? feats[0] : pl.tagline;
    return { ...pl, ctaLabel: c.cta || pl.ctaLabel, tagline, features: (tagline === feats[0] ? feats.slice(1) : feats).slice(0, 8) };
  });
  const h1i = f.texts.findIndex((t) => t.t === p.copy.headline);
  const sub = h1i >= 0 ? f.texts.slice(h1i + 1, h1i + 4).find((t) => t.t.length > 20 && t.t.length < 200 && !PRICE.test(t.t)) : undefined;
  const all = f.texts.map((t) => t.t).join(' \n ');
  // Nothing invented: a discount gets the percentage the page states (none: no price is cut),
  // the comparison table gets the plans' real features, the usage claim the page's own words.
  const pct = /(\d{1,2})\s?%\s?off|save\s(?:up to\s)?(\d{1,2})\s?%/i.exec(all);
  const discount = p.pricing.discount.enabled ? { ...p.pricing.discount, percent: pct ? Number(pct[1] ?? pct[2]) : 0 } : p.pricing.discount;
  const featsOf = (id: string) => featsByPlan.get(id) ?? [];
  const featureNames = [...new Set(plans.flatMap((pl) => featsOf(pl.id)))].slice(0, 12);
  const features = p.features.enabled ? (featureNames.length >= 2 ? { enabled: true, rows: featureNames.map((label, k) => ({ id: `live-f${k}`, label, values: Object.fromEntries(plans.map((pl) => [pl.id, featsOf(pl.id).includes(label)])) })) } : { enabled: false, rows: [] }) : p.features;
  const claim = /(used|trusted|loved|chosen|relied on) by[^.\n]{3,60}|\b\d{1,3}([,.]\d{3})+\+?\s+(happy\s+)?(customers|teams|users|companies|businesses|members|developers|people)/i.exec(all);
  const socialProof = p.trust.socialProof.enabled && claim ? { ...p.trust.socialProof, text: claim[0].replace(/\s*[·|•].*$/, '').replace(/[^\w)+%]+$/, '').trim().slice(0, 80) } : p.trust.socialProof;
  return { ...p, plans, features, pricing: { ...p.pricing, discount }, trust: { ...p.trust, socialProof }, copy: { ...p.copy, subheadline: sub?.t ?? p.copy.subheadline } };
}
