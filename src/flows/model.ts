// User flows: screens (pages or Figma frames) and the ways between them, from three sources:
//  - crawl: a live site followed link by link from a start page, within its own site;
//  - record: a journey the user clicked through themselves (Reader extension 2.4);
//  - figma: frames and their prototype connections, sent from the Figma plugin.
// Screens point at captures (IndexedDB) so each one opens in the audit with its own findings.
import type { Capture } from '../live/capture';
import { guessRole, type ScreenRole } from '../live/flow';
import { linksOf, type FNode } from '../live/figma';

export interface FlowNode { id: string; title: string; url?: string; captureId?: string; device?: string; role: ScreenRole }
export type EdgeKind = 'link' | 'click' | 'form' | 'navigate' | 'overlay' | 'swap' | 'back';
export interface FlowEdge { from: string; to: string; label: string; kind: EdgeKind }
export interface Flow {
  /** The project this flow belongs to (missing = the first project). */
  projectId?: string;
  id: string; name: string; source: 'crawl' | 'record' | 'figma'; createdAt: string;
  start: string; goal: string | null; nodes: FlowNode[]; edges: FlowEdge[];
  /** What the source could not see (stated in the flow and its report). */
  notes: string[];
  /** Real traffic through the flow's main path, from analytics (see analytics/ and FlowTraffic). */
  funnel?: FlowFunnel;
}

export interface FlowFunnel {
  source: 'posthog';
  /** Made up by the PostHog sample data. */
  sample?: boolean;
  /** True for an ordered funnel: each count is people who did every step before it, in order. */
  strict: boolean;
  days: number;
  fetchedAt: string;
  steps: { nodeId: string; path: string; count: number }[];
}

export const normUrl = (u: string) => { try { const x = new URL(u); x.hash = ''; let s = x.toString(); if (s.endsWith('/') && x.pathname !== '/') s = s.slice(0, -1); return s; } catch { return u; } };
const shotOf = (c: Capture, device?: string) => c.shots.find((s) => s.device === device) ?? c.shots[0];

/** The likely goal: the first confirmation, else payment, else plans screen, else the last screen reached. */
export function guessGoal(nodes: FlowNode[], start: string): string | null {
  for (const r of ['confirmation', 'payment', 'plans', 'details'] as ScreenRole[]) { const n = nodes.find((x) => x.role === r && x.id !== start); if (n) return n.id; }
  return nodes.length > 1 ? nodes[nodes.length - 1].id : null;
}

/** Live pages linked to each other: edges from the links each captured page actually contains. */
export function flowFromPages(caps: Capture[], opts: { name: string; source: 'crawl' | 'record'; start?: string; steps?: { url: string; via?: { text: string; form?: boolean } | null }[]; notes?: string[] }): Flow {
  const byUrl = new Map<string, Capture>();
  for (const c of caps) byUrl.set(normUrl(c.url), c);
  const nodes: FlowNode[] = caps.map((c) => { const s = shotOf(c); return { id: normUrl(c.url), title: c.title.slice(0, 80), url: c.url, captureId: c.id, device: s.device, role: guessRole(s.facts) }; });
  const edges: FlowEdge[] = [];
  const seen = new Set<string>();
  const push = (e: FlowEdge) => { const k = `${e.from}>${e.to}`; if (e.from === e.to || seen.has(k) || !byUrl.has(e.to)) return; seen.add(k); edges.push(e); };
  // Recorded steps first: they are what the person actually did.
  (opts.steps ?? []).forEach((s, i) => { if (i === 0) return; push({ from: normUrl(opts.steps![i - 1].url), to: normUrl(s.url), label: s.via?.text || 'Navigated', kind: s.via?.form ? 'form' : 'click' }); });
  for (const c of caps) {
    const from = normUrl(c.url);
    for (const l of shotOf(c).facts.structure?.links ?? []) if (l.internal && l.href) push({ from, to: normUrl(l.href), label: l.text || 'Link', kind: 'link' });
  }
  const start = opts.start ? normUrl(opts.start) : nodes[0]?.id ?? '';
  return { id: `flow-${Date.now().toString(36)}`, name: opts.name, source: opts.source, createdAt: new Date().toISOString(), start, goal: guessGoal(nodes, start), nodes, edges, notes: opts.notes ?? [] };
}

/** Frames and prototype connections from Figma captures (one node per frame). */
export function flowFromFigma(caps: Capture[], opts: { name: string; width?: number }): Flow {
  const frames: { cap: Capture; device: string; id: string; name: string; tree: FNode; width: number; start?: string }[] = [];
  for (const c of caps) for (const s of c.shots) if (s.layers && s.frameId) frames.push({ cap: c, device: s.device, id: s.frameId, name: s.frameName ?? c.title, tree: s.layers as unknown as FNode, width: s.width, start: c.figma?.frames.find((f) => f.id === s.frameId)?.startingPoint });
  // One width class at a time (phone frames link to phone frames); by default the class of the starting frame.
  const startFrame = frames.find((f) => f.start) ?? frames[0];
  const cls = (w: number) => (w < 600 ? 'm' : w < 1100 ? 't' : 'd');
  const want = opts.width ? cls(opts.width) : startFrame ? cls(startFrame.width) : 'm';
  const ids = new Set(frames.map((f) => f.id));
  const inClass = frames.filter((f) => cls(f.width) === want);
  const nodes: FlowNode[] = inClass.map((f) => ({ id: f.id, title: f.name, captureId: f.cap.id, device: f.device, role: guessRole(shotOf(f.cap, f.device).facts) }));
  const keep = new Set(nodes.map((n) => n.id));
  const edges: FlowEdge[] = [];
  const text = (n: FNode): string => (n.type === 'TEXT' ? (n.characters ?? '') : (n.children ?? []).map(text).find(Boolean) ?? '');
  for (const f of inClass) {
    const walk = (n: FNode) => {
      for (const l of linksOf(n)) {
        if (l.kind === 'back') { edges.push({ from: f.id, to: '', label: text(n).slice(0, 60) || n.name, kind: 'back' }); continue; }
        if (!l.to || !ids.has(l.to) || !keep.has(l.to) || l.to === f.id) continue;
        if (!edges.some((e) => e.from === f.id && e.to === l.to)) edges.push({ from: f.id, to: l.to, label: text(n).slice(0, 60) || n.name, kind: l.kind === 'overlay' ? 'overlay' : l.kind === 'swap' ? 'swap' : 'navigate' });
      }
      n.children?.forEach(walk);
    };
    walk(f.tree);
  }
  const start = inClass.find((f) => f.start)?.id ?? nodes[0]?.id ?? '';
  const notes = ['Prototype connections from Figma; only frames that were sent from the plugin are included.'];
  if (frames.length > inClass.length) notes.push(`Showing the ${want === 'm' ? 'phone' : want === 't' ? 'tablet' : 'desktop'} frames (${inClass.length} of ${frames.length}).`);
  return { id: `flow-${Date.now().toString(36)}`, name: opts.name, source: 'figma', createdAt: new Date().toISOString(), start, goal: guessGoal(nodes, start), nodes, edges: edges.filter((e) => e.kind !== 'back'), notes };
}

/** Links worth following first when crawling towards a goal (pricing, sign-up, checkout). */
export const GOAL_WORDS = /pric|plan|subscri|upgrade|premium|pro\b|trial|sign ?up|register|join|get started|start (free|now)|checkout|cart|basket|buy|order|pay|account|log ?in|sign ?in|product|shop/i;
