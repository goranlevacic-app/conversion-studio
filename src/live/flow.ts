// A flow: several screens (copied frames, a section, or a prototype) analyzed together. Each screen is
// read like a single page; on top of that the flow is checked as a whole: the route from the plans to
// payment, a way out of the paywall, prices that grow between screens, dead ends and unlinked buttons
// in a prototype. Screen roles are guessed from content and can be corrected by the user.
import type { PageFacts } from './facts';
import { figmaToFacts, linksOf, type FNode, type FigmaScreens } from './figma';
import { analyzeFacts, liveChecks, type LiveCheck, type LiveReport, type Evidence } from './analyze';
import type { AuditAnswers } from '../paywall/audit';

export type ScreenRole = 'plans' | 'details' | 'payment' | 'confirmation' | 'other';
export const ROLE_LABEL: Record<ScreenRole, string> = { plans: 'Plans / paywall', details: 'Checkout details', payment: 'Payment', confirmation: 'Confirmation', other: 'Other' };
export interface FlowLinkOut { to: string | null; kind: 'navigate' | 'overlay' | 'swap' | 'back' | 'close' | 'url'; label: string; url?: string }
export interface FlowScreen { id: string; name: string; role: ScreenRole; facts: PageFacts; links: FlowLinkOut[] }
export interface FlowFacts { source: PageFacts['source']; capturedAt: string; screens: FlowScreen[]; start: string | null; prototype: boolean }
export interface FlowSummary { prototype: boolean; screens: { name: string; role: ScreenRole; links: number }[]; route: string[] }

const PRICE = /(R\$|A\$|CHF|US\$|[€$£¥₹])\s?(\d{1,6}(?:[.,]\d{3})*(?:[.,]\d{1,2})?)|(\d{1,6}(?:[.,]\d{1,2})?)\s?(€|zł|kr|EUR|USD|GBP)/g;
const amounts = (f: PageFacts) => {
  const out: number[] = [];
  for (const t of [...f.texts.map((x) => x.t), ...f.buttons.map((b) => b.label)]) for (const m of t.matchAll(PRICE)) {
    const v = Number((m[2] || m[3] || '0').replace(/[.,](\d{3})(?!\d)/g, '$1').replace(',', '.'));
    if (v > 0) out.push(Math.round(v * 100) / 100);
  }
  return out;
};
const words = (f: PageFacts) => [...f.texts.map((t) => t.t), ...f.buttons.map((b) => b.label), ...f.checkboxes.map((c) => c.label), ...f.inputs.map((i) => i.label)].join(' \n ').toLowerCase();
const WAY_OUT = /^(×|✕|✖|x|close|dismiss|not now|maybe later|no,? thanks|skip|continue (with|for) free|stay on free|cancel|back|←|‹|<)$/i;

/** Best guess at what a screen is for. */
export function guessRole(f: PageFacts): ScreenRole {
  const w = words(f);
  const card = f.inputs.some((i) => /card|cvc|cvv|expir/i.test(`${i.type} ${i.label}`)) || /card number|cvc|cvv|expiry|mm ?\/ ?yy/.test(w);
  if (/thank you|thanks for|you('| a)re (all set|in)|welcome (to|aboard)|payment (successful|complete|confirmed)|order (confirmed|placed|received)|subscription (is )?(active|confirmed)|purchase complete/.test(w) && !card) return 'confirmation';
  if (card || /apple ?pay|google ?pay|paypal|pay (now|€|\$|£)|place order|complete (purchase|order)|confirm (and|&) pay/.test(w)) return 'payment';
  if (f.cards.length || (/per month|\/ ?mo\b|per year|\/ ?yr\b|choose (a|your) plan|upgrade|unlock|go premium|start (your |my )?free trial/.test(w) && amounts(f).length)) return 'plans';
  if (f.inputs.length >= 2 || /checkout|billing|shipping|delivery address|your details|create (an )?account|sign up|order summary/.test(w)) return 'details';
  return 'other';
}

/** Builds the flow from screens read from Figma (REST or clipboard). */
export function buildFlow(src: FigmaScreens): FlowFacts {
  const meta = { fileName: src.fileName, url: src.url, components: src.components, componentSets: src.componentSets };
  const owner = new Map<string, string>();
  const index = (n: FNode, sid: string) => { owner.set(n.id, sid); for (const c of n.children ?? []) index(c, sid); };
  src.screens.forEach((s) => index(s.root, s.id));
  const label = (n: FNode): string => { const t: string[] = []; const walk = (x: FNode) => { if (x.visible === false) return; if (x.type === 'TEXT' && x.characters) t.push(x.characters.trim()); (x.children ?? []).forEach(walk); }; walk(n); return (t.join(' ').replace(/\s+/g, ' ').slice(0, 60) || n.name).trim(); };
  const screens: FlowScreen[] = src.screens.map((s) => {
    const facts = figmaToFacts(s.root, meta);
    const links: FlowLinkOut[] = [];
    const walk = (n: FNode) => {
      if (n.visible === false) return;
      for (const l of linksOf(n)) {
        const to = l.to ? owner.get(l.to) ?? (src.screens.some((x) => x.id === l.to) ? l.to : null) : null;
        if (l.to && !to) links.push({ to: null, kind: l.kind, label: label(n), url: 'outside' });
        else if (to !== s.id || l.kind === 'overlay') links.push({ to, kind: l.kind, label: label(n), url: l.url });
      }
      (n.children ?? []).forEach(walk);
    };
    walk(s.root);
    return { id: s.id, name: s.name || 'Screen', role: guessRole(facts), facts, links };
  });
  const prototype = screens.some((s) => s.links.length);
  // Order: along the prototype from its start, else reading order (rows top to bottom, left to right).
  const pos = (id: string) => src.screens.find((s) => s.id === id)!.root.absoluteBoundingBox ?? { x: 0, y: 0, width: 0, height: 0 };
  const reading = [...screens].sort((a, b) => { const A = pos(a.id), B = pos(b.id); return Math.abs(A.y - B.y) > Math.min(A.height, B.height) / 2 ? A.y - B.y : A.x - B.x; });
  let start = src.start && screens.some((s) => s.id === src.start) ? src.start : null;
  if (prototype && !start) {
    const incoming = new Set(screens.flatMap((s) => s.links.map((l) => l.to)));
    start = (reading.find((s) => !incoming.has(s.id) && s.links.length) ?? reading.find((s) => s.links.length))?.id ?? null;
  }
  let ordered = reading;
  if (prototype && start) {
    const seen: string[] = [start]; const q = [start];
    while (q.length) { const id = q.shift()!; for (const l of screens.find((s) => s.id === id)!.links) if (l.to && !seen.includes(l.to)) { seen.push(l.to); q.push(l.to); } }
    ordered = [...seen.map((id) => screens.find((s) => s.id === id)!), ...reading.filter((s) => !seen.includes(s.id))];
  }
  const title = src.fileName || 'Figma';
  return { source: { kind: 'figma', url: src.url || undefined, title: `${screens.length} screens · ${title}`.slice(0, 120) }, capturedAt: new Date().toISOString(), screens: ordered, start, prototype };
}

/** Shortest number of steps (connections) between screens, or null when not connected. */
function distance(flow: FlowFacts, from: string, to: (s: FlowScreen) => boolean): { steps: number; path: FlowScreen[] } | null {
  const prev = new Map<string, string | null>([[from, null]]); const q = [from];
  while (q.length) {
    const id = q.shift()!; const s = flow.screens.find((x) => x.id === id)!;
    if (id !== from && to(s)) { const path: FlowScreen[] = []; for (let c: string | null = id; c; c = prev.get(c) ?? null) path.unshift(flow.screens.find((x) => x.id === c)!); return { steps: path.length - 1, path }; }
    for (const l of s.links) if (l.to && !prev.has(l.to)) { prev.set(l.to, id); q.push(l.to); }
  }
  return null;
}

export function flowChecks(flow: FlowFacts): LiveCheck[] {
  const out: LiveCheck[] = [];
  const S = flow.screens;
  const plans = S.filter((s) => s.role === 'plans'), pay = S.filter((s) => s.role === 'payment'), conf = S.filter((s) => s.role === 'confirmation');
  const after = (s: FlowScreen) => S.indexOf(s);
  // Route from plans to payment
  if (plans.length && (pay.length || conf.length)) {
    if (flow.prototype) {
      const r = distance(flow, plans[0].id, (s) => s.role === 'payment' || s.role === 'confirmation');
      if (r) out.push({ id: 'flow-route', tone: r.steps <= 2 ? 'good' : r.steps >= 4 ? 'warn' : 'info', title: `${r.steps} step${r.steps === 1 ? '' : 's'} from the plans to ${r.path[r.path.length - 1].role === 'payment' ? 'payment' : 'the confirmation'}`, detail: r.steps >= 4 ? 'Every extra screen between choosing and paying is another place to drop off. Merge steps where you can (Baymard’s checkout research: fewer steps and fields).' : 'Following the prototype’s connections.', examples: [r.path.map((s) => s.name).join(' → ')] });
      else out.push({ id: 'flow-route', tone: 'bad', title: 'The prototype never reaches payment from the plans', detail: `No chain of connections leads from “${plans[0].name}” to a payment or confirmation screen. Check the main buttons are connected.` });
    } else {
      const between = S.filter((s) => after(s) > after(plans[0]) && (s.role === 'details' || s.role === 'payment'));
      out.push({ id: 'flow-route', tone: between.length >= 4 ? 'warn' : 'info', title: `${between.length} checkout screen${between.length === 1 ? '' : 's'} after the plans (by position)`, detail: 'There are no prototype connections, so screens are taken left to right, top to bottom. Copy them with their prototype connections, or link the prototype, to check the real route.', examples: [S.map((s) => s.name).join(' → ')] });
    }
  }
  // A way out of the paywall
  for (const p of plans) {
    const out1 = p.links.some((l) => l.kind === 'close' || l.kind === 'back') || p.facts.buttons.some((b) => WAY_OUT.test(b.label.trim())) || p.facts.texts.some((t) => WAY_OUT.test(t.t.trim()) || /^(not now|maybe later|no,? thanks|skip|continue (with|for) free)\b/i.test(t.t.trim()));
    const guilt = p.facts.texts.find((t) => /^no,? (thanks|thank you)?,? ?i('d| would)? (rather|prefer|don'?t)|^i don'?t (want|need|like)/i.test(t.t.trim()));
    if (guilt) out.push({ id: `flow-guilt-${p.id}`, tone: 'bad', title: `“${p.name}”: the way out shames the user`, detail: 'Guilt-trip decline wording (“confirmshaming”) is a recognised dark pattern. Use a neutral “Not now”.', examples: [`“${guilt.t.slice(0, 60)}”`] });
    else if (!out1) out.push({ id: `flow-exit-${p.id}`, tone: (p.facts.viewport?.w ?? 1000) < 600 ? 'bad' : 'warn', title: `“${p.name}”: no visible way to close or skip`, detail: 'No close (×), back, “Not now” or “Continue with free” was found. A paywall that can’t be dismissed traps people and hurts trust. If the close button is an icon, name its layer “Close”.' });
  }
  // Prices that grow after the plans
  if (plans.length) {
    const shown = new Set(plans.flatMap((p) => amounts(p.facts)));
    const maxShown = Math.max(0, ...shown);
    for (const s of S.filter((x) => (x.role === 'details' || x.role === 'payment') && after(x) > after(plans[0]))) {
      const higher = [...new Set(amounts(s.facts).filter((v) => !shown.has(v) && v > maxShown))];
      const fee = /(service|processing|booking|handling|convenience|admin(istration)?|platform) fee|\bsurcharge\b/.exec(words(s.facts));
      // A total to pay that matches none of the prices on the plans (e.g. €9.99 plan, “Pay €12.49”).
      const totals = [...new Set([...s.facts.texts.map((t) => t.t), ...s.facts.buttons.map((b) => b.label)].filter((t) => /total|due|pay\b|charged|you('ll| will) pay/i.test(t)).flatMap((t) => amounts({ ...s.facts, texts: [{ t }], buttons: [] })).filter((v) => !shown.has(v) && !higher.includes(v)))];
      if (higher.length || fee) out.push({ id: `flow-drip-${s.id}`, tone: 'bad', title: higher.length ? `“${s.name}”: a higher amount appears than on the plans` : `“${s.name}”: a fee appears that the plans didn’t show`, detail: 'Costs that only show up later in checkout (“drip pricing”) are a top reason people abandon, and in the EU and UK the total price must be shown upfront. Show it on the plans screen.', examples: [...higher.slice(0, 3).map((v) => `${v} (highest plan price shown: ${maxShown || 'none'})`), ...(fee ? [`“${fee[0]}”`] : []), ...totals.slice(0, 2).map((v) => `Total ${v} isn’t a price shown on the plans`)] });
      else if (totals.length) out.push({ id: `flow-drip-${s.id}`, tone: 'warn', title: `“${s.name}”: the total isn’t a price shown on the plans`, detail: 'If something was added (tax, fees, an extra), people should see it before they choose. Check the plans screen shows the full price.', examples: totals.slice(0, 3).map((v) => `Total ${v}; plans show ${[...shown].join(', ')}`) });
    }
  }
  // Account before paying
  const acct = S.find((s) => s.facts.inputs.some((i) => i.type === 'password') && (!pay.length || after(s) < after(pay[0])));
  if (acct) out.push({ id: 'flow-account', tone: 'warn', title: `An account is required before paying (“${acct.name}”)`, detail: 'Forced account creation is one of the most common reasons people abandon checkout (Baymard). Offer guest checkout, or create the account after payment.' });
  if (flow.prototype) {
    // Dead ends and unreachable screens
    const dead = S.filter((s) => s.role !== 'confirmation' && !s.links.some((l) => l.to || l.kind === 'back' || l.kind === 'close' || l.kind === 'url'));
    if (dead.length) out.push({ id: 'flow-dead', tone: 'warn', title: `${dead.length} screen${dead.length === 1 ? '' : 's'} with no way forward or back`, detail: 'Nothing on these screens is connected in the prototype. In a real product that’s a dead end; in a prototype, connect them so tests can run through.', examples: dead.slice(0, 5).map((s) => s.name) });
    if (flow.start) {
      const reach = new Set([flow.start]); const q = [flow.start];
      while (q.length) { const id = q.shift(); const s = S.find((x) => x.id === id)!; for (const l of s.links) if (l.to && !reach.has(l.to)) { reach.add(l.to); q.push(l.to); } }
      const lost = S.filter((s) => !reach.has(s.id));
      if (lost.length) out.push({ id: 'flow-unreached', tone: 'info', title: `${lost.length} screen${lost.length === 1 ? '' : 's'} can’t be reached from the start`, detail: `Starting from “${S.find((s) => s.id === flow.start)?.name}”. They may belong to another flow.`, examples: lost.slice(0, 5).map((s) => s.name) });
    }
    // Main buttons that go nowhere
    const unlinked = S.filter((s) => s.role !== 'confirmation').flatMap((s) => {
      const main = [...s.facts.buttons].sort((a, b) => (b.w ?? 0) * (b.h ?? 0) - (a.w ?? 0) * (a.h ?? 0))[0];
      return main && !s.links.some((l) => l.label === main.label || l.label.includes(main.label)) ? [`${s.name}: “${main.label}”`] : [];
    });
    if (unlinked.length) out.push({ id: 'flow-unlinked', tone: 'warn', title: `${unlinked.length} main button${unlinked.length === 1 ? ' isn’t' : 's aren’t'} connected`, detail: 'The biggest button on these screens has no prototype connection, so a test participant gets stuck there.', examples: unlinked.slice(0, 5) });
    // Back in checkout
    const noBack = S.filter((s) => (s.role === 'details' || s.role === 'payment') && !s.links.some((l) => l.kind === 'back' || (l.to && after(S.find((x) => x.id === l.to)!) < after(s))) && !s.facts.buttons.some((b) => /^(back|←|‹|<|edit|change)/i.test(b.label.trim())));
    if (noBack.length) out.push({ id: 'flow-back', tone: 'warn', title: `${noBack.length} checkout screen${noBack.length === 1 ? '' : 's'} without a way back`, detail: 'People need to go back to change their plan or details without losing what they entered.', examples: noBack.slice(0, 4).map((s) => s.name) });
  }
  return out;
}

/** One set of facts for the answers: the main plans screen first, every screen’s text, forms and boxes. */
export function mergeFlow(flow: FlowFacts): PageFacts {
  const S = flow.screens;
  const main = [...S].filter((s) => s.role === 'plans').sort((a, b) => b.facts.cards.length - a.facts.cards.length)[0] ?? S[0];
  const rest = S.filter((s) => s !== main);
  const shift = <T extends { y?: number }>(xs: T[], i: number) => xs.map((x) => ({ ...x, y: x.y === undefined ? undefined : x.y + (i + 1) * 100000 }));
  return {
    ...main.facts, source: flow.source, capturedAt: flow.capturedAt,
    texts: [...main.facts.texts, ...rest.flatMap((s, i) => shift(s.facts.texts, i))].slice(0, 1200),
    buttons: [...main.facts.buttons, ...rest.flatMap((s, i) => shift(s.facts.buttons, i))].slice(0, 200),
    inputs: S.flatMap((s) => s.facts.inputs).slice(0, 100), checkboxes: S.flatMap((s) => s.facts.checkboxes).slice(0, 60),
    cards: main.facts.cards, tables: S.reduce((n, s) => n + s.facts.tables, 0), images: S.reduce((n, s) => n + s.facts.images, 0), iframes: 0,
  };
}

const TONES: LiveCheck['tone'][] = ['bad', 'warn', 'info', 'good'];
/** Per-screen measurements merged: one entry per kind of check, examples labelled with their screen. */
function screenChecks(flow: FlowFacts): LiveCheck[] {
  const by = new Map<string, { c: LiveCheck; s: FlowScreen }[]>();
  for (const s of flow.screens) for (const c of liveChecks(s.facts)) { const l = by.get(c.id) ?? []; l.push({ c, s }); by.set(c.id, l); }
  return [...by.values()].map((l) => {
    const worst = [...l].sort((a, b) => TONES.indexOf(a.c.tone) - TONES.indexOf(b.c.tone))[0];
    const hit = l.filter((x) => x.c.tone === worst.c.tone);
    return { ...worst.c, title: flow.screens.length > 1 && worst.c.tone !== 'good' ? `${worst.c.title}${hit.length > 1 ? ` (${hit.length} screens)` : ` on “${worst.s.name}”`}` : worst.c.title, examples: hit.flatMap((x) => (x.c.examples ?? []).slice(0, 3).map((e) => (flow.screens.length > 1 ? `${x.s.name}: ${e}` : e))).slice(0, 6) };
  });
}

/** Answers and report for a flow: page answers from the merged facts, corrected by what the flow shows. */
export function analyzeFlow(flow: FlowFacts): { answers: AuditAnswers; report: LiveReport; merged: PageFacts } {
  const merged = mergeFlow(flow);
  const { answers, report } = analyzeFacts(merged);
  const a = { ...answers };
  const ev = report.evidence.map((e) => ({ ...e }));
  const set = (field: keyof AuditAnswers, status: Evidence['status'], note: string) => { const e = ev.find((x) => x.field === field); if (e) { e.status = status; e.note = note; } };
  const S = flow.screens;
  const plans = S.find((s) => s.role === 'plans');
  a.name = (plans ?? S[0]).name.slice(0, 60);
  const checkout = S.filter((s) => (s.role === 'details' || s.role === 'payment') && (!plans || S.indexOf(s) > S.indexOf(plans)));
  if (checkout.length) { a.checkoutSteps = checkout.length; set('checkoutSteps', 'found', `${checkout.length} screen(s) after the plans: ${checkout.map((s) => s.name).join(', ')}`); }
  const checks = flowChecks(flow);
  if (checks.some((c) => c.id.startsWith('flow-drip'))) { a.fees = 'late'; set('fees', 'found', 'A higher amount or a fee appears only after the plans screen'); }
  if (checks.some((c) => c.id === 'flow-account')) { a.accountRequired = true; set('accountRequired', 'found', 'A password field comes before payment'); }
  if (plans && checks.some((c) => c.id === `flow-exit-${plans.id}`)) { a.decline = 'none'; set('decline', 'found', `No close, back or “Not now” on “${plans.name}”`); }
  if (plans && checks.some((c) => c.id === `flow-guilt-${plans.id}`)) { a.decline = 'guilt'; set('decline', 'found', `Guilt wording on “${plans.name}”`); }
  const summary: FlowSummary = { prototype: flow.prototype, screens: S.map((s) => ({ name: s.name, role: s.role, links: s.links.length })), route: S.map((s) => s.name) };
  const read = `${S.length} screens (${(Object.keys(ROLE_LABEL) as ScreenRole[]).map((r) => [r, S.filter((s) => s.role === r).length] as const).filter(([, n]) => n).map(([r, n]) => `${n} ${ROLE_LABEL[r].toLowerCase()}`).join(', ')})${flow.prototype ? `, ${S.reduce((n, s) => n + s.links.length, 0)} prototype connections` : ''}; ${report.read}`;
  return { answers: a, merged, report: { ...report, read, evidence: ev, checks: [...checks, ...screenChecks(flow).filter((c) => c.id !== 'no-layout')], flow: summary } };
}
