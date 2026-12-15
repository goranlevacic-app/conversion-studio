// Predicted vs real: the hierarchy model's prominence of each clickable element (buttons and links)
// against real clicks on it. Clicks are matched to elements by their text, then by link, then by
// the start of the text; elements with the same text and link form one group (the data can't tell
// them apart). Agreement is Spearman's rank correlation over the groups, including ones nobody clicked.
import { spearman } from '../paywall/testing';
import type { ClickRow } from './clicks';

export interface Target { el: string; label: string; href: string | null; prominence: number; kind: string; aboveFold: boolean }
export interface Group { key: string; els: string[]; label: string; href: string | null; prominence: number; predictedRank: number; clicks: number; share: number; realRank: number; diff: number; /** Part of the agreement score: clicked, or among the top predicted. */ compared: boolean }
export interface AttentionCheck {
  /** 'ok' when there is enough to judge: at least MIN_GROUPS elements and MIN_CLICKS matched clicks. */
  status: 'ok' | 'too-little';
  rho: number | null;
  groups: Group[];
  totalClicks: number; matchedClicks: number; coverage: number;
  topPredicted: Group | null; topReal: Group | null; topAgrees: boolean | null;
  /** Predicted well above where clicks put them, and the reverse. */
  over: Group[]; under: Group[];
  unmatched: ClickRow[];
  verdict: 'agrees' | 'partly' | 'differs' | null;
}
export const MIN_GROUPS = 4, MIN_CLICKS = 50;

export const normText = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80);
export function normHref(h: string | null | undefined, base?: string): string {
  if (!h) return '';
  try { const u = new URL(h, base || 'https://x.invalid/'); const same = !base || new URL(base).host === u.host || u.host === 'x.invalid'; return `${same ? '' : u.host}${u.pathname.replace(/\/+$/, '') || '/'}${u.hash && u.hash.length > 1 ? u.hash : ''}`; } catch { return h.trim(); }
}

export function compareClicks(targets: Target[], rows: ClickRow[], base?: string): AttentionCheck {
  // Group elements that can't be told apart by the data.
  const byKey = new Map<string, Group>();
  for (const t of targets) {
    const text = normText(t.label), href = normHref(t.href, base);
    const key = text ? `t:${text}|${href}` : `h:${href}`;
    if (!text && !href) continue;
    const g = byKey.get(key);
    if (g) { g.els.push(t.el); g.prominence = Math.max(g.prominence, t.prominence); }
    else byKey.set(key, { key, els: [t.el], label: t.label, href: t.href, prominence: t.prominence, predictedRank: 0, clicks: 0, share: 0, realRank: 0, diff: 0, compared: false });
  }
  const groups = [...byKey.values()];
  const text = (g: Group) => normText(g.label), href = (g: Group) => normHref(g.href, base);
  const unmatched: ClickRow[] = [];
  let total = 0, matched = 0;
  for (const r of rows) {
    total += r.clicks;
    const t = normText(r.text), h = normHref(r.href, base);
    const hit = (t && h && groups.find((g) => text(g) === t && href(g) === h))
      || (t && groups.filter((g) => text(g) === t).sort((a, b) => Number(href(b) === h) - Number(href(a) === h))[0])
      || (h && groups.find((g) => href(g) === h && (!t || !text(g))))
      || (h && groups.find((g) => href(g) === h))
      || (t.length >= 4 && groups.find((g) => text(g).length >= 4 && (text(g).startsWith(t) || t.startsWith(text(g)))));
    if (hit) { hit.clicks += r.clicks; matched += r.clicks; } else unmatched.push(r);
  }
  const rank = (arr: Group[], k: (g: Group) => number) => { const s = [...arr].sort((a, b) => k(b) - k(a)); return (g: Group) => s.indexOf(g) + 1; };
  const pr = rank(groups, (g) => g.prominence), clicked = groups.filter((g) => g.clicks > 0), rr = rank(clicked, (g) => g.clicks);
  for (const g of groups) { g.predictedRank = pr(g); g.realRank = g.clicks > 0 ? rr(g) : 0; g.share = matched ? g.clicks / matched : 0; }
  groups.sort((a, b) => a.predictedRank - b.predictedRank);
  // Agreement over the elements that matter: every clicked one, and as many of the top predicted.
  // (A long tail of unclicked, low-ranked links would otherwise agree trivially and inflate ρ.)
  const set = new Set([...clicked, ...groups.slice(0, clicked.length)]);
  const cmp = groups.filter((g) => set.has(g));
  for (const g of cmp) g.compared = true;
  const pc = rank(cmp, (g) => g.prominence), rc = rank(cmp, (g) => g.clicks);
  for (const g of groups) g.diff = g.compared && g.clicks > 0 ? rc(g) - pc(g) : 0;
  const ok = cmp.length >= MIN_GROUPS && matched >= MIN_CLICKS;
  const rhoRaw = cmp.length >= 3 && matched > 0 ? spearman(cmp.map((g) => g.prominence), cmp.map((g) => g.clicks)) : NaN;
  const rho = Number.isFinite(rhoRaw) ? Math.round(rhoRaw * 100) / 100 : null;
  const topPredicted = groups[0] ?? null;
  const topReal = matched ? [...groups].sort((a, b) => b.clicks - a.clicks)[0] : null;
  return {
    status: ok ? 'ok' : 'too-little', rho, groups, totalClicks: total, matchedClicks: matched, coverage: total ? matched / total : 0,
    topPredicted, topReal, topAgrees: topPredicted && topReal ? topPredicted === topReal : null,
    // Overestimated: among the top three predicted, but under 5% of clicks. Underestimated: 10% of clicks or more, yet predicted at least two places lower than clicked.
    over: groups.filter((g) => g.predictedRank <= 3 && g.share < 0.05 && g !== topReal),
    under: groups.filter((g) => g.share >= 0.1 && g.clicks > 0 && pc(g) - rc(g) >= 2),
    unmatched: unmatched.sort((a, b) => b.clicks - a.clicks),
    verdict: !ok || rho === null ? null : rho >= 0.6 ? 'agrees' : rho >= 0.3 ? 'partly' : 'differs',
  };
}
