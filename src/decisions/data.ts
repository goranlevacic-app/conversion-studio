// Analytics import (CSV) and the opportunity score.
//
// A CSV with one row per page: an address or path, and a count of sessions (or visitors, users,
// views). Conversions and exits are optional. Exports from GA4, PostHog, Plausible, Matomo and
// spreadsheets work as long as they have those columns; comment lines (#…) and totals rows are skipped.
//
// opportunity = priority × share of sessions
//   priority           from evidence/finding.ts (severity points × confidence)
//   share of sessions  the page's sessions ÷ all sessions in the file
// It answers "which problems are on pages that many people see?". It is not a forecast of
// conversions gained; a finding on a page without data keeps its priority and is marked "no data".
import { priorityOf, type Finding } from '../evidence/finding';
import type { DataRow, Dataset } from './store';

/** Splits CSV text into rows, honouring quotes ("a, b"), doubled quotes and ; or tab separators. */
export function parseCsv(text: string): string[][] {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim() && !l.trim().startsWith('#'));
  if (!lines.length) return [];
  const head = lines[0];
  const sep = [',', ';', '\t'].map((s) => [s, head.split(s).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  return lines.map((line) => {
    const out: string[] = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === sep) { out.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  });
}

const PATH = /^(page( ?path| ?location| ?url)?|path|url|landing ?page|page path and screen class|pathname|\$pathname|\$current_url|address|screen)$/i;
const SESS = /^(sessions|visits|visitors|unique visitors|users|active users|total users|views|pageviews|page views|screen ?page ?views|unique pageviews|count|persons|\$pageview)$/i;
const CONV = /^(conversions?|key events|goal completions|transactions|orders|purchases|sign ?ups|signups|completions|converted)$/i;
const EXITS = /^(exits|exit count|bounces)$/i;
const num = (s: string | undefined) => { if (s == null) return NaN; const t = s.replace(/[\s,'’]/g, '').replace(/%$/, ''); return t === '' ? NaN : Number(t); };

/** Lower-case path without trailing slash, query or fragment: "https://x.com/Pricing/?a=1" → "/pricing". */
export function normPath(u: string): string {
  let p = u.trim();
  try { if (/^https?:\/\//i.test(p)) p = new URL(p).pathname; } catch { /* keep as is */ }
  p = p.split(/[?#]/)[0].toLowerCase();
  if (!p.startsWith('/')) p = '/' + p;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  return p;
}

export type ParsedData = Pick<Dataset, 'rows' | 'mapping' | 'skipped'>;
export function readPagesCsv(text: string): ParsedData {
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('The file has no data rows.');
  const head = rows[0].map((h) => h.replace(/^"|"$/g, '').trim());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const pi = col(PATH), si = col(SESS), ci = col(CONV), ei = col(EXITS);
  if (pi < 0) throw new Error(`No page column found. Name one of the columns “page”, “path” or “url” (found: ${head.join(', ')}).`);
  if (si < 0) throw new Error(`No traffic column found. Name one of the columns “sessions”, “visitors”, “users” or “views” (found: ${head.join(', ')}).`);
  const by = new Map<string, DataRow>(); let skipped = 0;
  for (const r of rows.slice(1)) {
    const raw = r[pi] ?? '', s = num(r[si]);
    if (!raw || /^(total|grand total|\(other\)|\(not set\))$/i.test(raw) || !Number.isFinite(s) || s < 0) { skipped++; continue; }
    const path = normPath(raw), c = ci >= 0 ? num(r[ci]) : NaN, e = ei >= 0 ? num(r[ei]) : NaN;
    const prev = by.get(path);
    // The same page can appear more than once (query strings, case): the counts are added together.
    by.set(path, { path, sessions: (prev?.sessions ?? 0) + s, ...(Number.isFinite(c) || prev?.conversions != null ? { conversions: (prev?.conversions ?? 0) + (Number.isFinite(c) ? c : 0) } : {}), ...(Number.isFinite(e) || prev?.exits != null ? { exits: (prev?.exits ?? 0) + (Number.isFinite(e) ? e : 0) } : {}) });
  }
  if (!by.size) throw new Error('No rows had a page and a number of sessions.');
  const mapping = [`page from “${head[pi]}”`, `traffic from “${head[si]}”`, ci >= 0 ? `conversions from “${head[ci]}”` : 'no conversions column', ei >= 0 ? `exits from “${head[ei]}”` : null].filter(Boolean).join(' · ');
  return { rows: [...by.values()].sort((a, b) => b.sessions - a.sessions).slice(0, 5000), mapping, skipped };
}

export interface Reach { path: string; sessions: number; share: number; rate?: number; dataset: string }
/** The busiest matching page in any of the project's datasets. */
export const reachOf = (f: Finding, sets: Dataset[]): Reach | null => reachOfUrls(f.urls ?? [], sets);
export function reachOfUrls(urls: string[], sets: Dataset[]): Reach | null {
  if (!urls.length || !sets.length) return null;
  const paths = new Set(urls.map(normPath));
  let best: Reach | null = null;
  for (const d of sets) {
    const total = d.rows.reduce((n, r) => n + r.sessions, 0);
    if (!total) continue;
    for (const r of d.rows) if (paths.has(r.path) && (!best || r.sessions > best.sessions)) best = { path: r.path, sessions: r.sessions, share: r.sessions / total, rate: r.conversions != null && r.sessions ? r.conversions / r.sessions : undefined, dataset: d.name };
  }
  return best;
}

export interface Opportunity { finding: Finding; priority: ReturnType<typeof priorityOf>; reach: Reach | null; score: number | null; formula: string }
export function opportunities(findings: Finding[], sets: Dataset[]): Opportunity[] {
  return findings.map((f) => {
    const priority = priorityOf(f), reach = reachOf(f, sets);
    const score = reach ? Math.round(priority.points * reach.share * 10) / 10 : null;
    const formula = reach ? `${priority.points} priority × ${(reach.share * 100).toFixed(1)}% of sessions (${reach.sessions.toLocaleString()} on ${reach.path}) = ${score}` : `${priority.formula}. No traffic data for this page.`;
    return { finding: f, priority, reach, score, formula };
  }).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || b.priority.points - a.priority.points || a.finding.title.localeCompare(b.finding.title));
}
