// The design decision engine: for each significant element of the page, what it is for, whether its place and
// prominence fit the page's context, whether it serves the visitor's goal and the business objective, what it
// costs in attention, whether it is consistent with its neighbours, and what could be done instead.
//
// It reasons from the measured analyses (hierarchy, composition, typography, colour, components) and from the
// page's context: page type, audience, goal and business objective, each entered by the person or inferred from
// the page and labelled as such. The same element is judged differently in different contexts: a dominant main
// action fits a landing page and not an application screen.
//
// Every answer says what it rests on: an observed fact (measured), inferred intent (what the element seems to be
// for), or predicted behaviour (what people are likely to do). Recommendations carry the problem, evidence, why
// it matters, the proposal, alternatives, expected impact (direction only, never a number), complexity,
// confidence, trade-offs and how to validate. Questions the evidence can't answer are marked not evaluated.
import type { Hierarchy, HElement } from './hierarchy';
import type { Composition } from './composition';
import type { Typography } from './typography';
import type { Colour } from './colour';
import type { Components } from './components';

export type PageType = 'landing' | 'home' | 'pricing' | 'product' | 'checkout' | 'signup' | 'article' | 'docs' | 'app';
export type Goal = 'signup' | 'purchase' | 'contact' | 'subscribe' | 'read' | 'task';
export type Audience = 'consumers' | 'businesses' | 'developers' | 'internal';
export const PAGE_TYPES: Record<PageType, string> = { landing: 'Landing page', home: 'Home page', pricing: 'Pricing page', product: 'Product page (shop)', checkout: 'Cart or checkout', signup: 'Sign-up or log-in', article: 'Article or blog post', docs: 'Documentation', app: 'Application screen' };
export const GOALS: Record<Goal, string> = { signup: 'Sign up or start a trial', purchase: 'Buy', contact: 'Contact sales or book a demo', subscribe: 'Subscribe to updates', read: 'Read and learn', task: 'Complete a task in the app' };
export const AUDIENCES: Record<Audience, string> = { consumers: 'Consumers', businesses: 'Businesses and teams', developers: 'Developers', internal: 'Internal or signed-in users' };
const OBJECTIVE: Record<Goal, string> = { signup: 'more sign-ups and trials', purchase: 'more sales', contact: 'more qualified leads', subscribe: 'more subscribers', read: 'more engaged readers', task: 'tasks completed without help' };

export interface Inferred<T> { value: T; source: 'entered' | 'inferred'; confidence: 'high' | 'medium' | 'low'; evidence: string[] }
export interface Context { pageType: Inferred<PageType>; audience: Inferred<Audience>; goal: Inferred<Goal>; objective: Inferred<string> }
export type ContextInput = Partial<{ pageType: PageType; audience: Audience; goal: Goal; objective: string }>;

export type Basis = 'measured' | 'inferred' | 'predicted';
export type QId = 'purpose' | 'position' | 'prominence' | 'goal' | 'business' | 'load' | 'consistency';
export const QUESTIONS: Record<QId, string> = { purpose: 'What is it for?', position: 'Why is it here?', prominence: 'Is its prominence right?', goal: 'Does it support the visitor’s goal?', business: 'Does it support the business objective?', load: 'Does it add unnecessary load?', consistency: 'Is it consistent with its neighbours?' };
export interface Answer { q: QId; verdict: 'fits' | 'concern' | 'not evaluated'; basis: Basis; text: string }
export interface Recommendation {
  id: string; problem: string; evidence: string; why: string; proposal: string; alternatives: string[];
  impact: string; complexity: { level: 'Low' | 'Medium' | 'High'; why: string }; confidence: { level: 'High' | 'Medium' | 'Low'; why: string };
  tradeoffs: string; validate: string; basis: Basis;
}
export type Role = 'main-action' | 'headline' | 'secondary-action' | 'visual' | 'navigation' | 'form' | 'plans' | 'prominent';
export const ROLE_LABEL: Record<Role, string> = { 'main-action': 'Main action', headline: 'Headline', 'secondary-action': 'Secondary action', visual: 'Lead visual', navigation: 'Navigation', form: 'Form', plans: 'Plan cards', prominent: 'Prominent element' };
export interface Decision {
  id: string; role: Role; el: string; els: string[]; label: string;
  facts: string[]; intent: string; predicted: string;
  answers: Answer[]; recommendations: Recommendation[]; status: 'fits' | 'concern';
}
export interface DecisionReport { context: Context; decisions: Decision[]; notEvaluated: string[] }

/** “a landing page”, “an application screen”. */
const aPage = (t: PageType) => { const l = PAGE_TYPES[t].toLowerCase(); return `${/^[aeiou]/.test(l) ? 'an' : 'a'} ${l}`; };
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
const q = (s: string, n = 40) => `“${s.replace(/\s+/g, ' ').trim().slice(0, n)}${s.length > n ? '…' : ''}”`;
const GOAL_RE: Record<Goal, RegExp> = {
  signup: /sign ?up|start|try|get started|free trial|create (an )?account|join|register|get .*free/i, purchase: /buy|add to (cart|bag|basket)|shop|order|checkout|purchase|subscribe now|get it now|build.{0,3}price|configure/i,
  contact: /contact|demo|talk to|sales|book|schedule|request|quote/i, subscribe: /subscribe|newsletter|notify|updates/i, read: /read|learn|more|explore|discover|see how/i, task: /save|create|add|new|continue|next|submit|apply|update/i,
};

// ---------------------------------------------------------------- context

export function inferContext(doc: Document, url: string, h: Hierarchy, input: ContextInput = {}): Context {
  const text = (doc.body.innerText ?? doc.body.textContent ?? '').replace(/\s+/g, ' ');
  let path = ''; try { path = new URL(url).pathname.toLowerCase(); } catch { /* a Figma frame or a file */ }
  const prices = (text.match(/[$€£¥]\s?\d|\d\s?(?:€|USD|EUR|kn)\b|\/\s?(?:mo|month|yr|year)\b|per (?:month|user|seat)/gi) ?? []).length;
  const count = (sel: string) => doc.querySelectorAll(sel).length;
  const inputs = count('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea');
  const main = mainAction(h);
  const score: Record<PageType, { n: number; why: string[] }> = Object.fromEntries((Object.keys(PAGE_TYPES) as PageType[]).map((k) => [k, { n: 0, why: [] as string[] }])) as never;
  const add = (k: PageType, n: number, why: string) => { score[k].n += n; score[k].why.push(why); };
  if (/pricing|plans|price/.test(path)) add('pricing', 3, `the address contains “${path}”`);
  if (prices >= 4) add('pricing', 2, `${prices} prices or billing periods in the text`);
  if (/\b(free|starter|basic|pro|business|enterprise|team|premium)\b.*\b(free|starter|basic|pro|business|enterprise|team|premium)\b/i.test(text) && prices >= 2) add('pricing', 1, 'plan names next to prices');
  if (/cart|checkout|basket|bag\b/.test(path)) add('checkout', 4, `the address contains “${path}”`);
  if (/add to (cart|bag|basket)|buy now/i.test(text)) add('product', 3, 'an “add to cart” or “buy now” action');
  if (/\/(products?|p|item|shop)\//.test(path)) add('product', 2, `the address contains “${path}”`);
  if (count('input[type=password]')) add('signup', 3, 'a password field');
  if (/sign-?up|log-?in|register|signin|auth/.test(path)) add('signup', 3, `the address contains “${path}”`);
  if (count('article') && words(text) > 600) add('article', 2, `an <article> with ${words(text)} words`);
  if (/blog|news|article|stories|post/.test(path)) add('article', 2, `the address contains “${path}”`);
  if (count('time[datetime]') && count('article')) add('article', 1, 'a publication date');
  if (/docs|documentation|guide|reference|api/.test(path)) add('docs', 3, `the address contains “${path}”`);
  if (count('pre code, pre') >= 2) add('docs', 2, `${count('pre')} code blocks`);
  if (count('aside nav, nav[aria-label*=sidebar i]')) add('docs', 1, 'a side navigation');
  if (inputs >= 6 || count('table') >= 2 || /dashboard|app\b|admin|settings|account/.test(path)) add('app', 2, inputs >= 6 ? `${inputs} form fields` : count('table') >= 2 ? `${count('table')} tables` : `the address contains “${path}”`);
  if (path === '/' || path === '') add('home', 2, 'the site’s root address');
  if (main && main.aboveFold && main.tier === 1) add('landing', 2, `a leading action above the fold (${q(main.label, 24)})`);
  if (count('h1') === 1 && h.elements.some((e) => e.kind === 'heading' && e.aboveFold && (e.measured.fontSize ?? 0) >= 36)) add('landing', 1, 'one large headline in the first screen');
  const ranked = (Object.entries(score) as [PageType, { n: number; why: string[] }][]).sort((a, b) => b[1].n - a[1].n);
  const [top, second] = ranked;
  const pageType: Inferred<PageType> = input.pageType ? { value: input.pageType, source: 'entered', confidence: 'high', evidence: ['entered by you'] }
    : top[1].n === 0 ? { value: 'landing', source: 'inferred', confidence: 'low', evidence: ['no clear signal; landing page assumed'] }
    : { value: top[0], source: 'inferred', confidence: top[1].n >= 4 && top[1].n - second[1].n >= 2 ? 'high' : top[1].n - second[1].n >= 1 ? 'medium' : 'low', evidence: top[1].why };
  // Goal: from the main action's words, else from the page type.
  const pt = pageType.value;
  const byLabel = main ? (Object.keys(GOAL_RE) as Goal[]).filter((g) => g !== 'read' && g !== 'task').find((g) => GOAL_RE[g].test(main.label)) : undefined;
  const fallback: Goal = pt === 'article' || pt === 'docs' ? 'read' : pt === 'app' ? 'task' : pt === 'product' || pt === 'checkout' ? 'purchase' : 'signup';
  const goal: Inferred<Goal> = input.goal ? { value: input.goal, source: 'entered', confidence: 'high', evidence: ['entered by you'] }
    : byLabel && pt !== 'article' && pt !== 'docs' && pt !== 'app' ? { value: byLabel, source: 'inferred', confidence: 'medium', evidence: [`the main action says ${q(main!.label, 30)}`] }
    : { value: fallback, source: 'inferred', confidence: 'low', evidence: [`usual for ${aPage(pt)}`] };
  const dev = (text.match(/\b(API|SDK|CLI|developers?|npm|GitHub|endpoints?|webhooks?)\b/g) ?? []).length, biz = (text.match(/\b(teams?|enterprise|business(es)?|B2B|workspace|organi[sz]ation|sales|SSO|admin)\b/gi) ?? []).length;
  const audience: Inferred<Audience> = input.audience ? { value: input.audience, source: 'entered', confidence: 'high', evidence: ['entered by you'] }
    : pt === 'app' ? { value: 'internal', source: 'inferred', confidence: 'low', evidence: ['an application screen is used by signed-in people'] }
    : dev >= 5 && dev >= biz ? { value: 'developers', source: 'inferred', confidence: dev >= 12 ? 'medium' : 'low', evidence: [`${dev} developer terms (API, SDK, developers…)`] }
    : biz >= 5 ? { value: 'businesses', source: 'inferred', confidence: biz >= 12 ? 'medium' : 'low', evidence: [`${biz} business terms (team, enterprise, sales…)`] }
    : { value: 'consumers', source: 'inferred', confidence: 'low', evidence: ['no business or developer language found'] };
  const objective: Inferred<string> = input.objective?.trim() ? { value: input.objective.trim(), source: 'entered', confidence: 'high', evidence: ['entered by you'] }
    : { value: OBJECTIVE[goal.value], source: 'inferred', confidence: 'low', evidence: ['assumed from the goal; enter the real objective for a sharper judgement'] };
  return { pageType, audience, goal, objective };
}

const LOGIN = /already have|log ?in|sign ?in|my account/i;
const UTILITY = /^(show|hide|toggle|choose|select|copy|switch|filter|sort|close|dismiss|more|menu|×|✕)\b|^[×✕]|actions$|theme|monthly|annual|yearly|billed|language|currency|region|dark mode|light mode/i;
const CONVERT = /sign ?up|start|try|get started|free|trial|create|join|register|buy|add to|order|checkout|subscribe|contact|demo|book|get /i;
/** The main action: the most prominent action (first screen first); among actions nearly as prominent, one that
 *  converts wins over log-in links. */
function mainAction(h: Hierarchy, own: (e: HElement) => boolean = () => true): HElement | undefined {
  const ctas = h.elements.filter((e) => e.kind === 'cta' && own(e));
  const pool = ctas.some((e) => e.aboveFold) ? ctas.filter((e) => e.aboveFold) : ctas;
  const top = [...pool].sort((a, b) => b.prominence - a.prominence)[0]; if (!top) return undefined;
  // Toggles and tools (billing switches, themes, copy, language) are controls, not the page's action.
  const tool = (e: HElement) => UTILITY.test(e.label) || LOGIN.test(e.label);
  const near = pool.filter((e) => e.prominence >= top.prominence * 0.6 && !tool(e));
  // Failing that, a converting action further down the page beats a control in the first screen.
  return near.filter((e) => CONVERT.test(e.label)).sort((a, b) => b.prominence - a.prominence)[0] ?? near.filter((e) => e.prominence >= top.prominence * 0.85).sort((a, b) => b.prominence - a.prominence)[0]
    ?? ctas.filter((e) => CONVERT.test(e.label) && !tool(e)).sort((a, b) => b.prominence - a.prominence)[0] ?? pool.find((e) => !tool(e)) ?? top;
}

// ---------------------------------------------------------------- decisions

/** What the page type expects of the main action, navigation and reading. */
/** actionRank: how early in the order of attention the main action should come (a pricing page leads with its plans). */
const PROFILE: Record<PageType, { conversion: boolean; dominantAction: boolean; maxNav: number; reading: boolean; actionRank?: number; planActions?: boolean }> = {
  landing: { conversion: true, dominantAction: true, maxNav: 9, reading: false }, home: { conversion: true, dominantAction: true, maxNav: 9, reading: false },
  pricing: { conversion: true, dominantAction: true, maxNav: 9, reading: false, actionRank: 8, planActions: true }, product: { conversion: true, dominantAction: true, maxNav: 9, reading: false },
  checkout: { conversion: true, dominantAction: true, maxNav: 3, reading: false }, signup: { conversion: true, dominantAction: true, maxNav: 5, reading: false },
  article: { conversion: false, dominantAction: false, maxNav: 9, reading: true }, docs: { conversion: false, dominantAction: false, maxNav: 12, reading: true },
  app: { conversion: false, dominantAction: false, maxNav: 12, reading: false },
};
const lower = (c: Recommendation['confidence']['level']): Recommendation['confidence']['level'] => (c === 'High' ? 'Medium' : 'Low');

export function analyseDecisions(doc: Document, win: Window, a: { h: Hierarchy; c?: Composition | null; t?: Typography | null; k?: Colour | null; p?: Components | null }, url: string, input: ContextInput = {}): DecisionReport {
  const { h } = a;
  const ctx = inferContext(doc, url, h, input);
  const pt = ctx.pageType.value, prof = PROFILE[pt], goal = ctx.goal.value;
  const ctxWeak = ctx.pageType.confidence === 'low' && ctx.pageType.source === 'inferred';
  const ctxNote = `${PAGE_TYPES[pt].toLowerCase()} (${ctx.pageType.source === 'entered' ? 'entered' : `inferred, ${ctx.pageType.confidence} confidence`})`;
  const conf = (base: Recommendation['confidence']['level'], why: string, contextual = true): Recommendation['confidence'] => contextual && ctxWeak ? { level: lower(base), why: `${why}; lowered because the page type is only a guess (set it above)` } : { level: base, why };
  const rank = (id: string) => { const i = h.order.indexOf(id); return i < 0 ? null : i + 1; };
  const rankText = (id: string) => { const r = rank(id); return r ? `${r}${r === 1 ? 'st' : r === 2 ? 'nd' : r === 3 ? 'rd' : 'th'} in the predicted order of attention` : 'not among the first in the predicted order of attention'; };
  const tierText = (e: HElement) => `prominence ${Math.round(e.prominence)} of 100 (${e.tier === 1 ? 'primary' : e.tier === 2 ? 'secondary' : 'tertiary'} tier)`;
  const variantOf = (id: string) => a.p?.variants.find((v) => v.els.includes(id));
  const colourOf = (hex: string | null | undefined) => hex ? a.k?.groups.find((g) => g.hex === hex || g.members.some((m) => m.hex === hex)) : undefined;
  const decisions: Decision[] = [];
  const used = new Set<string>();
  const push = (d: Omit<Decision, 'status'>) => { for (const id of d.els) used.add(id); decisions.push({ ...d, status: d.answers.some((x) => x.verdict === 'concern') ? 'concern' : 'fits' }); };
  // Actions that are the page's own choices: not cookie banners, skip links, floating chat launchers, or plain-text
  // menu items in the navigation.
  const CONSENT = /cookie|consent|gdpr|onetrust|didomi|usercentrics|truste/i;
  const own = (e: HElement) => {
    const node = doc.querySelector<HTMLElement>(`[data-cs-id="${e.el}"]`); if (!node) return true;
    if (/^skip\b/i.test(e.label)) return false;
    for (let x: HTMLElement | null = node; x && x !== doc.body; x = x.parentElement) {
      if (CONSENT.test(`${x.id} ${x.getAttribute('class') ?? ''} ${x.getAttribute('aria-label') ?? ''}`)) return false;
      const cs = win.getComputedStyle(x); if (cs.position === 'fixed' && x.getBoundingClientRect().top > win.innerHeight * 0.4) return false;
    }
    if (node.closest('nav,[role=navigation]') && !e.measured.filled) return false;
    return true;
  };
  const aboveCtas = h.elements.filter((e) => e.kind === 'cta' && e.aboveFold && own(e));
  /** Actions in one row of side-by-side columns (plans): the same choice set, not rivals. */
  const sameRow = (x: HElement, y: HElement) => Math.abs(x.box.y - y.box.y) < 80 && Math.abs(x.box.x - y.box.x) >= 150 && Math.min(x.box.w, y.box.w) / Math.max(x.box.w, y.box.w) > 0.6;

  // ---- main action
  const m = mainAction(h, own);
  if (m) {
    const v = variantOf(m.el), fill = v?.sig.bg ?? null, cg = colourOf(fill);
    // Repeats of the main action's label (one per plan card, say) are the same choice, not rivals.
    const norm = (l: string) => l.toLowerCase().replace(/\s+/g, ' ').trim();
    const rivalAll = aboveCtas.filter((e) => e !== m && e.prominence >= m.prominence * 0.85 && norm(e.label) !== norm(m.label) && !LOGIN.test(e.label) && !(prof.planActions && sameRow(e, m)));
    const rivals = rivalAll.filter((e, i) => rivalAll.findIndex((o) => norm(o.label) === norm(e.label)) === i);
    const repeats = aboveCtas.filter((e) => e !== m && norm(e.label) === norm(m.label)).length;
    const second = [...h.elements].filter((e) => e !== m).sort((x, y) => y.prominence - x.prominence)[0];
    const matches = GOAL_RE[goal].test(m.label);
    const answers: Answer[] = [], recs: Recommendation[] = [];
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: `Lets people ${matches ? GOALS[goal].toLowerCase() : `act on ${q(m.label, 30)}`}; taken as the main action because it is the most prominent action${m.aboveFold ? ' in the first screen' : ''}.` });
    if (prof.conversion) {
      answers.push(m.aboveFold ? { q: 'position', verdict: 'fits', basis: 'measured', text: `In the first screen (top at ${Math.round(m.box.y)}px), where ${aPage(pt)} needs its action.` } : { q: 'position', verdict: 'concern', basis: 'measured', text: `Below the first screen (top at ${Math.round(m.box.y)}px of a ${h.viewport.h}px viewport); people who don’t scroll never see it.` });
      const wantRank = prof.actionRank ?? 3, wantTier = prof.actionRank ? 2 : 1;
      const ok = m.tier <= wantTier && (rank(m.el) ?? 99) <= wantRank;
      answers.push({ q: 'prominence', verdict: ok ? 'fits' : 'concern', basis: 'predicted', text: `${tierText(m)}, ${rankText(m.el)}. ${prof.actionRank ? `On ${aPage(pt)} the plans lead; the action should be among the first ${wantRank} things seen` : `On ${aPage(pt)} the action should lead`}: ${ok ? 'it is' : 'it isn’t'}.` });
      if (!ok || !m.aboveFold) recs.push({ id: 'main-prominence', problem: 'The main action doesn’t lead the page', evidence: `${q(m.label, 30)}: ${tierText(m)}, ${rankText(m.el)}, ${m.aboveFold ? 'in' : 'below'} the first screen.`, why: `The page’s job (${GOALS[goal].toLowerCase()}) depends on people finding this action; actions seen later are clicked less.`, proposal: `Make it the strongest element after the headline: ${m.aboveFold ? '' : 'move it into the first screen, '}a filled button in the primary colour, larger (at least 44px high), with space around it.`, alternatives: ['Repeat the action after each main section', 'A sticky bar with the action on long pages'], impact: 'More visitors are likely to notice the action sooner (predicted, not measured); expect more clicks on it.', complexity: { level: m.aboveFold ? 'Low' : 'Medium', why: m.aboveFold ? 'a style change' : 'moves content in the layout' }, confidence: conf('High', 'measured prominence and order, and a well-supported principle for conversion pages'), tradeoffs: 'A louder action can feel pushy to people still deciding; keep the supporting message next to it.', validate: 'A/B test click-through on the action; a five-second test asking what the page wants you to do.', basis: 'predicted' });
    } else {
      answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: `${m.aboveFold ? 'In' : 'Below'} the first screen; on ${aPage(pt)} the main job is ${prof.reading ? 'reading' : 'the task'}, so its place is flexible.` });
      const dominant = m.prominence >= 99 && (second?.prominence ?? 0) < 60;
      answers.push({ q: 'prominence', verdict: dominant ? 'concern' : 'fits', basis: 'predicted', text: `${tierText(m)}; the next element reaches ${Math.round(second?.prominence ?? 0)}. ${dominant ? `On ${aPage(pt)} it dominates the screen more than its role needs.` : 'Its weight is in proportion for this kind of page.'}` });
      if (dominant) recs.push({ id: 'main-dominant', problem: 'The action dominates a page whose job is something else', evidence: `${q(m.label, 30)} has prominence 100; the next element ${Math.round(second?.prominence ?? 0)}. Context: ${ctxNote}.`, why: prof.reading ? 'Readers came for the content; a loud action pulls the eye away from it at every glance.' : 'In an application people move between many controls; one shouting control makes the others harder to find.', proposal: 'Tone it down to a standard button size and weight, or a secondary style, and let the content or task lead.', alternatives: ['Keep the colour but reduce the size', 'Place it at the end of the content'], impact: 'Less distraction from reading or the task (predicted); clicks on the action may drop a little.', complexity: { level: 'Low', why: 'a style change' }, confidence: conf('Medium', 'measured prominence; whether it is too much depends on the page type'), tradeoffs: 'Fewer people may notice the action at once.', validate: 'Task completion or scroll depth before and after; clicks on the action.', basis: 'predicted' });
    }
    // The label is only checked against a goal that is known (entered); a guessed goal would make the check circular.
    const goalKnown = ctx.goal.source === 'entered';
    answers.push(matches ? { q: 'goal', verdict: 'fits', basis: 'inferred', text: `Its words (${q(m.label, 30)}) match the goal: ${GOALS[goal].toLowerCase()}.` } : goal === 'read' || goal === 'task' ? { q: 'goal', verdict: 'not evaluated', basis: 'inferred', text: 'The visitor’s goal isn’t an action here; nothing to compare.' } : !goalKnown ? { q: 'goal', verdict: 'not evaluated', basis: 'inferred', text: `Its words (${q(m.label, 30)}) don’t name a common goal, and the goal is only a guess: set the goal above to check the label.` } : { q: 'goal', verdict: 'concern', basis: 'inferred', text: `Its words (${q(m.label, 30)}) don’t name the goal you entered (${GOALS[goal].toLowerCase()}).` });
    if (!matches && goalKnown && goal !== 'read' && goal !== 'task') recs.push({ id: 'main-label', problem: 'The main action doesn’t say what the visitor gets', evidence: `Label ${q(m.label, 30)}; goal ${ctx.goal.source === 'entered' ? '(entered)' : '(inferred)'}: ${GOALS[goal].toLowerCase()}.`, why: 'A label that names the outcome (“Start free trial”) tells people what happens next and lowers hesitation.', proposal: `Name the outcome in the label, for example “${goal === 'signup' ? 'Start free trial' : goal === 'purchase' ? 'Add to cart' : goal === 'contact' ? 'Book a demo' : 'Subscribe'}”.`, alternatives: ['Keep the label and add a one-line note under it about what happens next'], impact: 'Clearer expectations, likely more clicks from people who are ready (predicted).', complexity: { level: 'Low', why: 'a copy change' }, confidence: conf('Medium', 'the goal is entered; the wording effect is a judgement', false), tradeoffs: 'Specific labels fit one intent; people with another intent may need a second action.', validate: 'A/B test the label; first-click test.', basis: 'inferred' });
    answers.push({ q: 'business', verdict: matches || ctx.objective.source === 'entered' ? 'fits' : 'not evaluated', basis: 'inferred', text: ctx.objective.source === 'entered' ? `It is the step towards the objective you entered (${ctx.objective.value}).` : matches ? `It leads towards ${ctx.objective.value} (objective inferred from the goal).` : 'Not evaluated: enter the business objective above.' });
    answers.push(rivals.length >= 2 ? { q: 'load', verdict: 'concern', basis: 'measured', text: `${rivals.length} other actions in the first screen are nearly as prominent (${rivals.slice(0, 3).map((r) => q(r.label, 18)).join(', ')}), so people have to choose before they act.` } : { q: 'load', verdict: 'fits', basis: 'measured', text: (rivals.length ? `One other action is nearly as prominent (${q(rivals[0].label, 18)}): a clear pair.` : 'No other action in the first screen competes with it.') + (repeats ? ` The same action appears ${repeats} more time${repeats === 1 ? '' : 's'} (one choice, repeated).` : '') });
    if (rivals.length >= 2) recs.push({ id: 'main-rivals', problem: 'Several actions compete for the first click', evidence: `Within 15% of the main action’s prominence: ${rivals.map((r) => `${q(r.label, 18)} (${Math.round(r.prominence)})`).join(', ')}.`, why: 'Each equal choice adds a decision; when everything asks for attention, people hesitate or leave.', proposal: 'Keep one primary action; restyle the others as secondary (outline or text) buttons.', alternatives: ['Group the alternatives in a menu', 'Move secondary actions lower on the page'], impact: 'A clearer path to the main action (predicted); clicks may shift from the others to it.', complexity: { level: 'Low', why: 'a style change' }, confidence: conf('Medium', 'measured prominence; the effect of choice on conversion varies by audience'), tradeoffs: 'People who wanted the other options find them a little later.', validate: 'Click distribution across the actions before and after; A/B test conversion.', basis: 'measured' });
    const dup = v?.mergeInto ? a.p?.variants.find((o) => o.id === v.mergeInto) : null;
    // A neutral (black or white) main button is a design choice; a stray accent colour is the inconsistency.
    const notPrimary = fill && cg && cg.role !== 'primary' && cg.role !== 'neutral' && a.k?.groups.some((g) => g.role === 'primary' && g.ctaFills >= 2);
    answers.push(dup ? { q: 'consistency', verdict: 'concern', basis: 'measured', text: `Its style is a near-duplicate of another button (${v!.diff}).` } : notPrimary ? { q: 'consistency', verdict: 'concern', basis: 'measured', text: `Filled ${fill}, a ${cg!.role} colour; other actions use the primary colour.` } : v ? { q: 'consistency', verdict: 'fits', basis: 'measured', text: `One of ${a.p!.variants.filter((x) => x.type === 'button' && !x.mergeInto).length} button styles, ${v.count} use${v.count === 1 ? '' : 's'} on the page${fill ? `, filled ${fill}` : ''}.` } : { q: 'consistency', verdict: 'not evaluated', basis: 'measured', text: 'Not drawn as a styled button, so there is no style to compare.' });
    push({ id: 'd-main', role: 'main-action', el: m.el, els: [m.el], label: m.label, facts: [`${q(m.label, 40)}, ${Math.round(m.box.w)}×${Math.round(m.box.h)}px at ${Math.round(m.box.x)}, ${Math.round(m.box.y)}`, tierText(m), rankText(m.el), m.measured.contrast ? `contrast ${m.measured.contrast}:1 against its surroundings` : '', fill ? `filled ${fill}${cg ? ` (${cg.role})` : ''}` : 'no fill'].filter(Boolean), intent: `The step the page wants people to take (${GOALS[goal].toLowerCase()}).`, predicted: (rank(m.el) ?? 99) <= 3 ? 'Likely to be seen within the first few glances.' : 'Likely to be seen after several other elements, or missed by people who don’t scroll.', answers, recommendations: recs });
  }

  // ---- headline
  // The headline: an h1 in the first screen if there is one, else the largest heading; prices and numbers set as
  // headings ("$45") aren't headlines.
  const wordy = (e: HElement) => !/^[\s$€£¥]*[\d.,]+/.test(e.label) && (e.label.match(/\p{L}/gu) ?? []).length >= 2;
  const heads = h.elements.filter((e) => e.kind === 'heading' && e.aboveFold && wordy(e));
  const h1 = heads.filter((e) => doc.querySelector(`[data-cs-id="${e.el}"]`)?.closest('h1'));
  const hl = (h1.length ? h1 : heads).sort((x, y) => (y.measured.fontSize ?? 0) - (x.measured.fontSize ?? 0))[0];
  if (hl && !used.has(hl.el)) {
    const n = words(hl.label), answers: Answer[] = [], recs: Recommendation[] = [];
    const size = hl.measured.fontSize ?? 0, onScale = a.t?.sizes.find((s) => Math.abs(s.px - size) < 0.6)?.onScale;
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: 'Tells people where they are and what they get; taken as the headline because it is the largest heading in the first screen.' });
    answers.push({ q: 'position', verdict: hl.box.y < h.viewport.h * 0.6 ? 'fits' : 'concern', basis: 'measured', text: `Top at ${Math.round(hl.box.y)}px${hl.box.y < h.viewport.h * 0.6 ? ', in the upper part of the first screen' : ', low in the first screen: something above it takes the first look'}.` });
    const leads = (rank(hl.el) ?? 99) <= 2 || hl.tier === 1;
    answers.push({ q: 'prominence', verdict: leads || pt === 'app' ? 'fits' : 'concern', basis: 'predicted', text: `${size}px, ${tierText(hl)}, ${rankText(hl.el)}.${leads ? '' : pt === 'app' ? ' On an application screen a modest title is fine.' : ' It should be among the first things seen.'}` });
    if (!leads && pt !== 'app') recs.push({ id: 'headline-prominence', problem: 'The headline isn’t among the first things seen', evidence: `${q(hl.label, 40)}: ${tierText(hl)}, ${rankText(hl.el)}.`, why: 'People decide in a few seconds whether a page is for them; that decision rests on the headline.', proposal: 'Make it the largest text in the first screen and reduce what outweighs it (decoration, badges, large images).', alternatives: ['Shorten it so it can be set larger'], impact: 'Faster understanding of the offer (predicted).', complexity: { level: 'Low', why: 'a style change' }, confidence: conf('Medium', 'measured order; effect on behaviour predicted'), tradeoffs: 'A bigger headline pushes content down.', validate: 'Five-second test: can people say what the page offers?', basis: 'predicted' });
    const long = n > 12 && (pt === 'landing' || pt === 'home' || pt === 'pricing');
    answers.push({ q: 'load', verdict: long ? 'concern' : 'fits', basis: 'measured', text: `${n} words${long ? ' (judged long above 12 for a scanning page).' : '.'}` });
    if (long) recs.push({ id: 'headline-long', problem: 'The headline is long for a page people scan', evidence: `${n} words: ${q(hl.label, 60)}.`, why: 'Long headlines are skimmed, not read; the promise gets lost.', proposal: 'Keep the promise in 6–10 words and move the detail into the line below.', alternatives: ['Bold the key phrase'], impact: 'The promise is more likely to be read (predicted).', complexity: { level: 'Medium', why: 'a copy change needing agreement' }, confidence: conf('Medium', 'word count measured; the limit is a convention'), tradeoffs: 'A shorter headline says less; the subheading must carry the rest.', validate: 'Five-second test; scroll and bounce rates.', basis: 'measured' });
    answers.push({ q: 'goal', verdict: 'not evaluated', basis: 'inferred', text: 'Whether the words promise what visitors came for needs people (a five-second test) or the AI review below.' });
    answers.push({ q: 'business', verdict: 'not evaluated', basis: 'inferred', text: 'Depends on the message, which isn’t judged from measurements.' });
    // Display sizes often sit between steps on purpose; it is a concern only where the page has no scale at all.
    const noScale = !!a.t?.flags.some((f) => f.id === 'tp-scale');
    answers.push(onScale === undefined ? { q: 'consistency', verdict: 'not evaluated', basis: 'measured', text: 'Typography wasn’t measured.' } : { q: 'consistency', verdict: onScale || !noScale ? 'fits' : 'concern', basis: 'measured', text: `${size}px ${onScale ? 'is a step of' : 'is off'} the page’s type scale${!onScale && !noScale ? ', a display size; the rest of the page follows the scale' : !onScale ? ', and the page’s sizes follow no scale' : ''}.` });
    push({ id: 'd-headline', role: 'headline', el: hl.el, els: [hl.el], label: hl.label, facts: [q(hl.label, 60), `${size}px, ${n} words`, tierText(hl), rankText(hl.el)], intent: 'States the offer or the page’s subject.', predicted: (rank(hl.el) ?? 99) <= 2 ? 'Likely read first or second.' : 'Likely read after other elements.', answers, recommendations: recs });
  }

  // ---- secondary actions (first screen)
  const inPlan = (id: string) => { const node = doc.querySelector(`[data-cs-id="${id}"]`); return !!node && (a.p?.instances ?? []).some((c) => c.type === 'card' && doc.querySelector(`[data-cs-id="${c.el}"]`)?.contains(node) && /[$€£¥]\s?\d|\d\s?€|\/\s?(mo|month|yr|year)|free/i.test(doc.querySelector(`[data-cs-id="${c.el}"]`)?.textContent ?? '')); };
  const normL = (l: string) => l.toLowerCase().replace(/\s+/g, ' ').trim();
  const secs = aboveCtas.filter((e) => e !== m && !used.has(e.el) && (!m || normL(e.label) !== normL(m.label))).sort((x, y) => y.prominence - x.prominence);
  for (const s of secs.filter((e, i) => secs.findIndex((o) => normL(o.label) === normL(e.label)) === i).slice(0, 3)) {
    const answers: Answer[] = [], recs: Recommendation[] = [];
    const sv = variantOf(s.el), mv = m ? variantOf(m.el) : undefined;
    const same = !!sv && !!mv && sv.id === mv.id;
    const plan = !!prof.planActions && (inPlan(s.el) || (!!m && sameRow(s, m)) || aboveCtas.filter((o) => o !== s && sameRow(o, s)).length >= 2);
    const close = !!m && s.prominence >= m.prominence * 0.9 && !plan && !LOGIN.test(s.label);
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: plan ? `The action of one plan: ${q(s.label, 30)}.` : LOGIN.test(s.label) ? `A way in for existing customers: ${q(s.label, 30)}.` : `An alternative path: ${q(s.label, 30)}.` });
    answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: `In the first screen, ${m && Math.abs(s.box.y - m.box.y) < 40 ? 'beside the main action' : 'apart from the main action'}.` });
    answers.push({ q: 'prominence', verdict: close && prof.dominantAction ? 'concern' : 'fits', basis: 'predicted', text: `${tierText(s)}${m ? `; the main action has ${Math.round(m.prominence)}` : ''}.${close && prof.dominantAction ? ' Nearly equal, so it competes rather than supports.' : ''}` });
    answers.push(same && !plan ? { q: 'consistency', verdict: 'concern', basis: 'measured', text: 'It uses exactly the main action’s style, so the two read as equals.' } : { q: 'consistency', verdict: sv ? 'fits' : 'not evaluated', basis: 'measured', text: sv ? 'A different style from the main action, as a secondary action should be.' : 'Not drawn as a styled button.' });
    answers.push({ q: 'goal', verdict: GOAL_RE[goal].test(s.label) ? 'fits' : 'not evaluated', basis: 'inferred', text: GOAL_RE[goal].test(s.label) ? 'It also leads towards the goal.' : 'Serves a different intent; whether that intent matters is for you to judge.' });
    answers.push({ q: 'business', verdict: 'not evaluated', basis: 'inferred', text: 'Depends on what this path is worth to the business.' });
    answers.push({ q: 'load', verdict: close ? 'concern' : 'fits', basis: 'measured', text: close ? 'Adds an equal choice next to the main action.' : 'Clearly weaker than the main action, so it adds little load.' });
    if ((close || (same && !plan)) && prof.dominantAction && m) recs.push({ id: `secondary-${s.el}`, problem: 'A secondary action looks as important as the main one', evidence: `${q(s.label, 30)} (${Math.round(s.prominence)}) vs ${q(m.label, 30)} (${Math.round(m.prominence)})${same ? ', same style' : ''}.`, why: 'Two equal actions split attention and slow the decision.', proposal: 'Give it a secondary style: outline or text button, same height, neutral colour.', alternatives: ['Move it below the main action', 'Turn it into a text link'], impact: 'More attention to the main action (predicted); fewer clicks on this one.', complexity: { level: 'Low', why: 'a style change' }, confidence: conf('Medium', 'measured prominence and style; effect predicted'), tradeoffs: 'People who wanted this path need a moment longer to find it.', validate: 'Click distribution between the two; A/B test.', basis: 'predicted' });
    push({ id: `d-sec-${s.el}`, role: 'secondary-action', el: s.el, els: [s.el], label: s.label, facts: [q(s.label, 40), tierText(s), rankText(s.el), sv?.sig.bg ? `filled ${sv.sig.bg}` : sv?.sig.border ? `outlined ${sv.sig.border}` : 'text style'], intent: 'An alternative for people not ready for the main action.', predicted: close ? 'Likely to draw about as many first looks as the main action.' : 'Likely seen after the main action.', answers, recommendations: recs });
  }

  // ---- lead visual
  const vis = h.elements.filter((e) => (e.kind === 'image' || e.kind === 'media') && e.aboveFold && !used.has(e.el)).sort((x, y) => y.prominence - x.prominence)[0];
  if (vis && vis.prominence >= 50) {
    const answers: Answer[] = [], recs: Recommendation[] = [];
    const first = rank(vis.el) === 1, mainLate = m ? (rank(m.el) ?? 99) > 3 : false;
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: 'Shows the product or sets the mood next to the message.' });
    answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: `In the first screen, ${Math.round(vis.box.w)}×${Math.round(vis.box.h)}px.` });
    const tooMuch = prof.conversion && first && mainLate;
    answers.push({ q: 'prominence', verdict: tooMuch ? 'concern' : 'fits', basis: 'predicted', text: `${tierText(vis)}, ${rankText(vis.el)}.${tooMuch ? ' It takes the first look while the main action comes late.' : ''}` });
    answers.push({ q: 'goal', verdict: 'not evaluated', basis: 'inferred', text: 'Whether the picture helps people understand the offer needs people to judge.' });
    answers.push({ q: 'business', verdict: 'not evaluated', basis: 'inferred', text: 'Not judged from measurements.' });
    answers.push({ q: 'load', verdict: vis.box.w * vis.box.h > h.viewport.w * h.viewport.h * 0.45 ? 'concern' : 'fits', basis: 'measured', text: `Covers ${Math.round(vis.box.w * vis.box.h / (h.viewport.w * h.viewport.h) * 100)}% of the first screen.` });
    answers.push({ q: 'consistency', verdict: 'not evaluated', basis: 'measured', text: 'Images aren’t compared for style.' });
    if (tooMuch) recs.push({ id: 'visual-first', problem: 'The visual takes the first look; the action comes late', evidence: `The visual is 1st in the predicted order; the main action ${m ? rankText(m.el) : 'is missing'}.`, why: 'Attention spent on the picture is attention not spent on the message and the action.', proposal: 'Make the visual smaller or quieter (less contrast, fewer details) and give the headline and action the strongest position.', alternatives: ['Use a visual that points towards the action (a gaze or line leading to it)'], impact: 'The message and action are likely seen sooner (predicted).', complexity: { level: 'Medium', why: 'changes the layout of the first screen' }, confidence: conf('Low', 'predicted order of attention; pictures can also help understanding, which isn’t measured'), tradeoffs: 'A smaller visual may make the page feel less inviting or less concrete.', validate: 'Eye-tracking or attention test; A/B test on clicks of the main action.', basis: 'predicted' });
    push({ id: 'd-visual', role: 'visual', el: vis.el, els: [vis.el], label: vis.label || 'Image', facts: [`${Math.round(vis.box.w)}×${Math.round(vis.box.h)}px`, tierText(vis), rankText(vis.el)], intent: 'Illustrates the offer.', predicted: first ? 'Likely the first thing people look at.' : 'Likely seen after the headline.', answers, recommendations: recs });
  }

  // ---- navigation
  const nav = Array.from(doc.querySelectorAll<HTMLElement>('header nav, nav, [role=navigation]')).find((n) => { const r = n.getBoundingClientRect(); return r.top + win.scrollY < 200 && r.width > 0 && r.height > 0; });
  if (nav) {
    const links = Array.from(nav.querySelectorAll<HTMLElement>('a[href],button')).filter((l) => { const r = l.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || r.top + win.scrollY > 200) return false; for (let x: HTMLElement | null = l; x && x !== nav.parentElement; x = x.parentElement) { const cs = win.getComputedStyle(x); if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false; } return true; });
    const id = nav.getAttribute('data-cs-id') ?? ''; const answers: Answer[] = [], recs: Recommendation[] = [];
    const over = links.length > prof.maxNav;
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: 'Lets people move to other parts of the site.' });
    answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: 'At the top, where people look for it.' });
    answers.push({ q: 'prominence', verdict: 'not evaluated', basis: 'predicted', text: 'Navigation is meant to be findable rather than prominent; see the hierarchy tab for its weight.' });
    answers.push({ q: 'goal', verdict: (pt === 'checkout' || pt === 'signup') && over ? 'concern' : 'fits', basis: 'inferred', text: (pt === 'checkout' || pt === 'signup') ? `${links.length} visible links: on ${aPage(pt)} every link is a way out of the flow.` : 'Supports people who need something else than this page.' });
    answers.push({ q: 'business', verdict: 'not evaluated', basis: 'inferred', text: 'Not judged from measurements.' });
    answers.push({ q: 'load', verdict: over ? 'concern' : 'fits', basis: 'measured', text: `${links.length} visible links and buttons (judged many above ${prof.maxNav} for ${aPage(pt)}).` });
    answers.push({ q: 'consistency', verdict: 'not evaluated', basis: 'measured', text: 'Compared with the other pages in Design System, not here.' });
    if (over) recs.push({ id: 'nav-count', problem: pt === 'checkout' || pt === 'signup' ? 'The navigation offers ways out of the flow' : 'The navigation offers many choices', evidence: `${links.length} visible items in the top navigation; context: ${ctxNote}.`, why: pt === 'checkout' || pt === 'signup' ? 'Every exit in a checkout or sign-up is a chance to abandon it.' : 'Each extra item makes the right one slower to find (Hick’s law).', proposal: pt === 'checkout' || pt === 'signup' ? 'Show only the logo (linking home) and help or contact in the flow.' : `Group items under ${Math.min(prof.maxNav, 7)} or fewer top-level entries.`, alternatives: ['Move secondary links to the footer', 'A “More” menu'], impact: pt === 'checkout' || pt === 'signup' ? 'Fewer people leaving mid-flow (predicted).' : 'Faster navigation (predicted).', complexity: { level: 'Medium', why: 'changes the information architecture' }, confidence: conf(pt === 'checkout' || pt === 'signup' ? 'High' : 'Medium', 'measured count; enclosed checkouts are a well-supported practice'), tradeoffs: 'Some people lose a direct link they used.', validate: 'Funnel completion before and after; tree test of the new grouping.', basis: 'measured' });
    push({ id: 'd-nav', role: 'navigation', el: id, els: id ? [id] : [], label: 'Top navigation', facts: [`${links.length} visible items`, links.slice(0, 6).map((l) => q(l.textContent ?? '', 14)).join(', ')], intent: 'Wayfinding.', predicted: over ? 'Likely to slow people who scan the options.' : 'Easy to scan.', answers, recommendations: recs });
  }

  // ---- forms
  for (const f of Array.from(doc.querySelectorAll<HTMLFormElement>('form')).slice(0, 2)) {
    const fields = Array.from(f.querySelectorAll<HTMLElement>('input:not([type=hidden]):not([type=submit]):not([type=button]),select,textarea')).filter((x) => x.getBoundingClientRect().width > 0);
    if (fields.length < 2) continue;
    const id = f.getAttribute('data-cs-id') ?? ''; const answers: Answer[] = [], recs: Recommendation[] = [];
    const unlabelled = a.p ? a.p.instances.filter((i) => (i.type === 'input' || i.type === 'select') && f.contains(doc.querySelector(`[data-cs-id="${i.el}"]`)) && (!i.name || i.nameFrom === 'placeholder')).length : null;
    const submit = f.querySelector('button, input[type=submit]');
    const many = (pt === 'signup' || goal === 'signup' || goal === 'contact' || goal === 'subscribe') && fields.length > 5;
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: `Collects ${fields.length} pieces of information${submit ? ` and sends them with ${q(submit.textContent || (submit as HTMLInputElement).value || 'submit', 20)}` : ''}.` });
    answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: `${f.getBoundingClientRect().top + win.scrollY < h.viewport.h ? 'In' : 'Below'} the first screen.` });
    answers.push({ q: 'prominence', verdict: 'not evaluated', basis: 'predicted', text: 'See the submit button in the hierarchy tab.' });
    answers.push({ q: 'goal', verdict: submit ? 'fits' : 'concern', basis: 'measured', text: submit ? 'Has a submit button.' : 'No submit button found; people may not know how to send it.' });
    answers.push({ q: 'business', verdict: 'not evaluated', basis: 'inferred', text: 'Which fields the business needs is for you to decide.' });
    answers.push({ q: 'load', verdict: many ? 'concern' : 'fits', basis: 'measured', text: `${fields.length} fields${many ? ' (judged many above 5 for a sign-up or contact form)' : ''}.` });
    answers.push(unlabelled === null ? { q: 'consistency', verdict: 'not evaluated', basis: 'measured', text: 'Components weren’t measured.' } : { q: 'consistency', verdict: unlabelled ? 'concern' : 'fits', basis: 'measured', text: unlabelled ? `${unlabelled} field${unlabelled === 1 ? ' has' : 's have'} no visible label (placeholder only or none).` : 'Every field has a label.' });
    if (many) recs.push({ id: `form-fields-${id}`, problem: 'The form asks for a lot before people get anything', evidence: `${fields.length} fields: ${fields.slice(0, 6).map((x) => q(x.getAttribute('aria-label') || x.getAttribute('placeholder') || x.getAttribute('name') || x.tagName.toLowerCase(), 16)).join(', ')}.`, why: 'Each field is effort and a reason to stop; forms are abandoned in proportion to the work they ask.', proposal: 'Ask only what is needed now; collect the rest later (progressive profiling).', alternatives: ['Split into two short steps', 'Mark optional fields clearly'], impact: 'More completed forms are likely (predicted); fewer details per lead.', complexity: { level: 'Medium', why: 'needs agreement on which data is needed, and back-end changes' }, confidence: conf('Medium', 'measured field count; a well-supported finding in form research'), tradeoffs: 'Less information per sign-up or lead.', validate: 'Form completion rate and field drop-off analytics.', basis: 'measured' });
    if (unlabelled) recs.push({ id: `form-labels-${id}`, problem: 'Fields without visible labels', evidence: `${unlabelled} field${unlabelled === 1 ? '' : 's'} named only by placeholder or not at all.`, why: 'Placeholders disappear when people type, so they can’t check what a field was for (WCAG 3.3.2).', proposal: 'Add a visible label above each field.', alternatives: ['Floating labels that stay visible'], impact: 'Fewer errors and corrections (predicted).', complexity: { level: 'Low', why: 'markup and styles' }, confidence: { level: 'High', why: 'measured; an accessibility requirement' }, tradeoffs: 'The form gets a little taller.', validate: 'Error rate per field; a screen reader pass.', basis: 'measured' });
    push({ id: `d-form-${id}`, role: 'form', el: id, els: id ? [id] : [], label: `Form with ${fields.length} fields`, facts: [`${fields.length} fields`, submit ? 'a submit button' : 'no submit button'], intent: 'Collect details to start a relationship or a task.', predicted: many ? 'Likely to lose people partway.' : 'Short enough for most people to finish.', answers, recommendations: recs });
  }

  // ---- plan cards (pricing)
  const cards = a.p?.instances.filter((i) => i.type === 'card') ?? [];
  const priced = cards.filter((c) => /[$€£¥]\s?\d|\d\s?€|\/\s?(mo|month|yr|year)|free/i.test(doc.querySelector(`[data-cs-id="${c.el}"]`)?.textContent ?? ''));
  if (priced.length >= 2 && (pt === 'pricing' || prof.conversion)) {
    const styles = new Set(priced.map((c) => variantOf(c.el)?.id ?? `${c.sig.bg}|${c.sig.border}`));
    const answers: Answer[] = [], recs: Recommendation[] = [];
    const highlighted = styles.size === 2 ? priced.filter((c) => [...priced].filter((o) => (variantOf(o.el)?.id ?? '') === (variantOf(c.el)?.id ?? '')).length === 1) : [];
    answers.push({ q: 'purpose', verdict: 'fits', basis: 'inferred', text: `Compare ${priced.length} plans and pick one.` });
    answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: `${priced.filter((c) => c.box.y < h.viewport.h).length} of ${priced.length} start in the first screen.` });
    answers.push({ q: 'prominence', verdict: styles.size === 1 ? 'concern' : 'fits', basis: 'measured', text: styles.size === 1 ? 'All plans look the same; none is highlighted.' : highlighted.length === 1 ? 'One plan is styled apart from the others.' : `${styles.size} different card styles.` });
    answers.push({ q: 'goal', verdict: 'fits', basis: 'inferred', text: 'Side-by-side plans support choosing.' });
    answers.push({ q: 'business', verdict: highlighted.length === 1 ? 'fits' : 'not evaluated', basis: 'inferred', text: highlighted.length === 1 ? 'A highlighted plan steers people towards the one the business prefers.' : 'Which plan the business wants to lead with isn’t known; enter it in the objective.' });
    answers.push({ q: 'load', verdict: priced.length > 4 ? 'concern' : 'fits', basis: 'measured', text: `${priced.length} plans${priced.length > 4 ? ' (judged many above 4: choice overload)' : ''}.` });
    answers.push({ q: 'consistency', verdict: styles.size > 2 ? 'concern' : 'fits', basis: 'measured', text: styles.size > 2 ? `${styles.size} card styles for one set of plans.` : 'Cards share one style (plus a highlight).' });
    if (styles.size === 1) recs.push({ id: 'plans-highlight', problem: 'No plan stands out', evidence: `${priced.length} plan cards in one style.`, why: 'Without a recommended option people compare every detail themselves, which slows the choice.', proposal: 'Highlight the plan most people should pick (a border in the primary colour and a “Most popular” badge).', alternatives: ['Order plans so the recommended one is in the middle'], impact: 'Faster choice and more people picking the highlighted plan (predicted).', complexity: { level: 'Low', why: 'a style change' }, confidence: conf('Medium', 'a widely used pricing pattern; effect varies'), tradeoffs: 'People may feel steered; the highlighted plan must really suit most of them.', validate: 'Plan mix and conversion before and after.', basis: 'predicted' });
    push({ id: 'd-plans', role: 'plans', el: priced[0].el, els: priced.map((c) => c.el), label: `${priced.length} plan cards`, facts: [`${priced.length} cards with prices`, `${styles.size} style${styles.size === 1 ? '' : 's'}`], intent: 'Help people choose a plan.', predicted: styles.size === 1 ? 'People likely compare plans line by line.' : 'The highlighted plan likely draws the first look.', answers, recommendations: recs });
  }

  // ---- other primary-tier elements
  // Other leading elements are only judged when the hierarchy found them outweighing the message; without a known
  // purpose every other question would be unanswerable.
  const decorIds = new Set(h.flags.filter((f) => f.id === 'hi-decor').flatMap((f) => f.els));
  for (const e of h.elements.filter((x) => x.tier === 1 && !used.has(x.el) && decorIds.has(x.el)).slice(0, 3)) {
    const answers: Answer[] = [], recs: Recommendation[] = [];
    const decor = h.flags.find((f) => f.id === 'hi-decor' && f.els.includes(e.el));
    answers.push({ q: 'purpose', verdict: 'not evaluated', basis: 'inferred', text: `A ${e.kind} (${q(e.label || e.kind, 30)}); its purpose isn’t clear from measurements.` });
    answers.push({ q: 'position', verdict: 'fits', basis: 'measured', text: `${e.aboveFold ? 'In' : 'Below'} the first screen.` });
    answers.push({ q: 'prominence', verdict: decor ? 'concern' : 'not evaluated', basis: 'predicted', text: `${tierText(e)}, ${rankText(e.el)}.${decor ? ' It outweighs the message.' : ' Whether it deserves that depends on its purpose.'}` });
    for (const k of ['goal', 'business', 'load', 'consistency'] as QId[]) answers.push({ q: k, verdict: 'not evaluated', basis: 'inferred', text: 'Not evaluated: its role isn’t known. Use the AI review or judge it yourself.' });
    if (decor) recs.push({ id: `decor-${e.el}`, problem: 'A decorative element outweighs the message', evidence: decor.evidence, why: decor.why, proposal: decor.fix, alternatives: decor.alternatives, impact: 'More attention to the message and action (predicted).', complexity: { level: 'Low', why: 'a style change' }, confidence: conf('Medium', 'measured prominence; purpose inferred'), tradeoffs: 'The page may feel plainer.', validate: 'Five-second test; attention test.', basis: 'predicted' });
    push({ id: `d-el-${e.el}`, role: 'prominent', el: e.el, els: [e.el], label: e.label || e.kind, facts: [tierText(e), rankText(e.el)], intent: 'Unknown.', predicted: (rank(e.el) ?? 99) <= 3 ? 'Likely one of the first things seen.' : 'Seen after the leading elements.', answers, recommendations: recs });
  }

  return {
    context: ctx, decisions,
    notEvaluated: ['Whether the copy says the right thing: that needs people (five-second or preference tests) or the AI review, which is an opinion, not a measurement.', 'Expected impact is a direction, never a number: only an experiment can measure it.'],
  };
}

// ---------------------------------------------------------------- AI review (optional, the person's own engine)

/** Messages asking a model to review one decision from its evidence. The answer is an opinion, shown as such. */
export function reviewMessages(d: Decision, ctx: Context): { role: 'system' | 'user'; content: string }[] {
  const lines = [
    `Page type: ${PAGE_TYPES[ctx.pageType.value]} (${ctx.pageType.source}). Audience: ${AUDIENCES[ctx.audience.value]} (${ctx.audience.source}). Visitor goal: ${GOALS[ctx.goal.value]} (${ctx.goal.source}). Business objective: ${ctx.objective.value} (${ctx.objective.source}).`,
    `Element: ${ROLE_LABEL[d.role]}: ${d.label}`,
    `Measured facts: ${d.facts.join('; ')}`,
    `Inferred intent: ${d.intent}`, `Predicted behaviour: ${d.predicted}`,
    ...d.answers.map((a) => `${QUESTIONS[a.q]} [${a.verdict}, ${a.basis}] ${a.text}`),
  ];
  return [
    { role: 'system', content: 'You review one design decision on a web page, using only the evidence given. Be brief: at most 6 sentences. Say whether the decision fits the context, what you would change and why, and one trade-off. Mark anything that is your guess with “(guess)”. Never invent measurements or numbers.' },
    { role: 'user', content: lines.join('\n') },
  ];
}
