// Read a selected Figma frame and pre-fill the audit answers from what's visible in it.
// Heuristic: the designer reviews and corrects every answer before scoring.
import { DEFAULT_ANSWERS, type AuditAnswers } from '../../src/paywall/audit';
import type { PaymentMethod } from '../../src/paywall/types';

const PRICE = /(R\$|A\$|CHF|[€$£¥₹])\s?(\d{1,6}(?:[.,]\d{1,2})?)|(\d{1,6}(?:[.,]\d{1,2})?)\s?(€|zł|kr)/;

export interface Extracted { answers: AuditAnswers; facts: string[] }

const texts = (n: SceneNode): TextNode[] => ('findAll' in n ? (n.findAll((x) => x.type === 'TEXT' && x.visible) as TextNode[]) : n.type === 'TEXT' ? [n] : []);
const content = (t: TextNode) => t.characters.replace(/\s+/g, ' ').trim();
const size = (t: TextNode) => (typeof t.fontSize === 'number' ? t.fontSize : 14);

export function extractAnswers(root: SceneNode): Extracted {
  const a: AuditAnswers = { ...DEFAULT_ANSWERS, payments: [] };
  const facts: string[] = [];
  const all = texts(root);
  const str = all.map(content).join(' \n ');
  const lower = str.toLowerCase();
  a.name = root.name;
  a.device = root.width < 600 ? 'mobile' : 'desktop';
  facts.push(`${all.length} text layers read · ${Math.round(root.width)}px wide (${a.device})`);

  // Headline = largest text
  const big = [...all].sort((x, y) => size(y) - size(x))[0];
  if (big) { a.headline = content(big); facts.push(`Headline: “${a.headline.slice(0, 60)}”`); }

  // Plan cards: smallest containers that hold exactly one price text
  const priceTexts = all.filter((t) => PRICE.test(content(t)) || /^free$/i.test(content(t)));
  const cards: { node: SceneNode; name: string; price: number; currency: string; texts: TextNode[] }[] = [];
  for (const pt of priceTexts) {
    let p: BaseNode | null = pt.parent;
    while (p && p !== root && 'children' in p) {
      const inside = texts(p as SceneNode).filter((t) => PRICE.test(content(t)) || /^free$/i.test(content(t)));
      const bigEnough = (p as SceneNode).height > 120;
      if (inside.length === 1 && bigEnough) break;
      if (inside.length > 1) { p = null; break; }
      p = p.parent;
    }
    if (!p || p === root || cards.some((c) => c.node === p)) continue;
    const ts = texts(p as SceneNode).sort((x, y) => x.y - y.y);
    const m = PRICE.exec(content(pt));
    const price = /^free$/i.test(content(pt)) ? 0 : Number((m?.[2] ?? m?.[3] ?? '0').replace(',', '.'));
    const name = ts.find((t) => t !== pt && !PRICE.test(content(t)) && content(t).length < 30 && !/popular|recommended|best value/i.test(content(t)))?.characters ?? `Plan ${cards.length + 1}`;
    cards.push({ node: p as SceneNode, name: name.trim(), price, currency: m?.[1] ?? m?.[4] ?? '', texts: ts });
  }
  cards.sort((x, y) => x.node.absoluteTransform[1][2] - y.node.absoluteTransform[1][2] || x.node.absoluteTransform[0][2] - y.node.absoluteTransform[0][2]);
  if (cards.length) {
    a.plans = cards.map((c) => `${c.name}: ${c.price || 'Free'}`).join(', ');
    a.currency = cards.find((c) => c.currency)?.currency ?? a.currency;
    const rec = cards.findIndex((c) => c.texts.some((t) => /popular|recommended|best value|most chosen/i.test(content(t))) || ('strokeWeight' in c.node && typeof c.node.strokeWeight === 'number' && c.node.strokeWeight >= 2));
    a.recommended = rec;
    const featureLines = Math.max(...cards.map((c) => c.texts.length - 4));
    a.featureLines = featureLines <= 0 ? 'none' : featureLines >= 10 ? 'many' : 'few';
    facts.push(`${cards.length} plan(s): ${a.plans}${rec >= 0 ? ` · recommended: ${cards[rec].name}` : ' · none recommended'}`);
  } else facts.push('No plan cards with prices found. Fill in plans by hand.');

  const has = (re: RegExp) => re.test(lower);
  a.billing = has(/annual|yearly|per year|\/yr|\/year/) && has(/monthly|per month|\/mo\b|\/month/) ? 'both' : has(/annual|yearly|\/year/) ? 'annual' : has(/one[- ]time|lifetime|once/) ? 'one-time' : 'monthly';
  a.savingsShown = has(/save\s?\d+\s?%|\d+\s?% off yearly|2 months free/);
  const trial = /(\d+)[- ]day(?:s)? (?:free )?trial/.exec(lower); a.trialDays = trial ? Number(trial[1]) : 0;
  a.renewalTermsVisible = has(/renew|after (your|the) .*trial|then .* per (month|year)|billed .* until|auto-?renew/);
  const countdown = /\b\d{1,2}:\d{2}:\d{2}\b/.test(str);
  a.discount = countdown ? 'real-deadline' : has(/\d+\s?% off|limited[- ]time|offer ends|sale/) ? 'real-deadline' : 'none';
  if (countdown) facts.push('Countdown timer found: confirm it ends on a real, enforced date.');
  a.fees = has(/shipping|service fee|processing fee|\+ ?tax|excl\.? (vat|tax)/) ? 'upfront' : 'none';
  const quotes = all.filter((t) => /^[“"].{20,}[”"]$/.test(content(t)));
  a.testimonials = quotes.length ? 'unverified' : 'none';
  if (quotes.length) facts.push(`${quotes.length} testimonial(s): mark them real only if they’re from consenting customers.`);
  a.socialProof = has(/(used|trusted|loved) by|\d[\d,.]*\+?\s?(teams|customers|users|companies)/) ? 'unverified' : 'none';
  const g = /(\d+)[- ]day (money[- ]back|refund|guarantee)/.exec(lower); a.guaranteeDays = g ? Number(g[1]) : 0;
  a.cancelAnytimeClaim = has(/cancel any ?time/);
  a.decline = has(/no,? (thanks|i|i'd|i’ll)\b.*(pay|miss|lose|don)/) ? 'guilt' : has(/not now|maybe later|no thanks|skip|continue (with|for) free/) ? 'neutral' : a.decline;
  const pays: [RegExp, PaymentMethod][] = [[/\bcard\b|visa|mastercard|amex/, 'card'], [/paypal/, 'paypal'], [/apple pay/, 'apple-pay'], [/google pay|gpay/, 'google-pay'], [/sepa/, 'sepa'], [/klarna/, 'klarna']];
  a.payments = pays.filter(([re]) => re.test(lower)).map(([, m]) => m);
  if (!a.payments.length) a.payments = ['card'];
  a.comparisonTable = has(/compare (plans|features)/) || all.filter((t) => content(t) === '✓' || content(t) === '—').length >= 6;
  const step = /step \d+ of (\d+)/.exec(lower); if (step) a.checkoutSteps = Number(step[1]);
  a.accountRequired = has(/create (an )?account|sign up to continue|password/);
  // CTA: text inside a layer named like a button
  const btn = ('findAll' in root ? root.findAll((n) => /button|cta/i.test(n.name) && 'children' in n) : []).flatMap((n) => texts(n))[0];
  if (btn) { a.ctaLabel = content(btn); facts.push(`Main button: “${a.ctaLabel}”`); }
  a.benefits = Math.min(10, all.filter((t) => size(t) <= 16 && /^(✓|•|-)\s?/.test(content(t))).length);
  a.market = a.currency === '€' ? 'eu' : a.currency === '£' ? 'uk' : a.currency === '$' ? 'us' : 'global';
  return { answers: a, facts };
}
