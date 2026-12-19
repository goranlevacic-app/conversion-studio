// The list of audited pages (captures live in IndexedDB; this index in local storage). Shared by the
// Audit workspace and anything else that captures pages (user flows).
import { activeProjectId } from '../project/store';
import { auditPage, PAGE_TYPE_LABEL } from './engine';
import { saveCapture, type Capture } from '../live/capture';
import { persist } from '../lib/persist';
import type { DimId } from '../scoring/dimensions';

export const INDEX_KEY = 'conversion-studio/audit/pages/v1';
export interface PageRef { captureId: string; url: string; title: string; capturedAt: string; pageType: string; overall: number | null; dims?: Partial<Record<DimId, number | null>>; devices: number; source?: 'figma'; variant?: boolean; projectId?: string;
  /** Set when the analysis was renamed: `title` is then the name you gave it and this is the page's own title. */
  pageTitle?: string;
  /** Kept, but out of the way: not in Page audits' list, the Overview, the backlog, reports or the design system. */
  archived?: boolean;
  /** When it was last renamed, archived or restored (the capture time stays `capturedAt`). */
  updatedAt?: string;
  /** Someone else's page (a competitor), kept to compare against: never counted as yours. */
  reference?: boolean }
/** Your own, current analyses: archived ones and reference (competitor) pages don't count in totals, the backlog or reports. */
export const isActive = (p: PageRef) => !p.archived && !p.reference;
const sameAddress = (a: string, b: string) => a.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase() === b.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/$/, '').toLowerCase();
/** The newest earlier capture of the same page (same address, or the same Figma frame title) in the same project. */
export function previousOf(p: PageRef, all: PageRef[]): PageRef | null {
  const same = (q: PageRef) => q.captureId !== p.captureId && !q.variant && (q.projectId ?? null) === (p.projectId ?? null) && q.capturedAt < p.capturedAt
    && (p.source === 'figma' ? q.source === 'figma' && (q.pageTitle ?? q.title) === (p.pageTitle ?? p.title) : q.source !== 'figma' && sameAddress(q.url, p.url));
  return all.filter(same).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt))[0] ?? null;
}
/** A fresh ref for a capture that is already listed keeps what you set on it (name, archive). */
export const keepMeta = (fresh: PageRef, old: PageRef | undefined): PageRef => old ? { ...fresh, ...(old.pageTitle ? { title: old.title, pageTitle: old.pageTitle } : {}), ...(old.archived ? { archived: true } : {}), ...(old.updatedAt ? { updatedAt: old.updatedAt } : {}), ...(old.reference ? { reference: true } : {}) } : fresh;
export const readIndex = (): PageRef[] => { try { const v = JSON.parse(localStorage.getItem(INDEX_KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.captureId === 'string').slice(0, 200) : []; } catch { return []; } };
export const AUDIT_INDEX_EVENT = 'cs:audit-index';
export const writeIndex = (p: PageRef[]) => { const ok = persist(INDEX_KEY, JSON.stringify(p.slice(0, 200))); window.dispatchEvent(new CustomEvent(AUDIT_INDEX_EVENT)); return ok; };
export const refOf = (c: Capture): PageRef => { const a = auditPage(c); return { captureId: c.id, url: c.url, title: c.title, capturedAt: c.capturedAt, pageType: PAGE_TYPE_LABEL[a.pageType], overall: a.overall, dims: Object.fromEntries(a.dimensions.map((d) => [d.id, d.score])), devices: c.shots.length, source: c.mode === 'figma' ? 'figma' : undefined, ...(c.variant ? { variant: true } : {}), projectId: activeProjectId() }; };

/** Captures made outside the Audit workspace, kept in memory too in case IndexedDB is refused. */
export const sessionCaptures = new Map<string, Capture>();
export async function addToAudit(caps: Capture[]): Promise<{ stored: boolean }> {
  let stored = true;
  for (const c of caps) { sessionCaptures.set(c.id, c); try { await saveCapture(c); } catch { stored = false; } }
  const cur = readIndex(), byId = new Map(cur.map((p) => [p.captureId, p]));
  const refs = caps.map((c) => keepMeta(refOf(c), byId.get(c.id))), ids = new Set(refs.map((r) => r.captureId));
  writeIndex([...refs, ...cur.filter((p) => !ids.has(p.captureId))]);
  return { stored };
}

/** Asks the Audit workspace to show a capture when it opens next. */
let pendingOpen: string | null = null;
export const requestAuditOpen = (captureId: string) => { pendingOpen = captureId; };
export const takeAuditOpen = () => { const p = pendingOpen; pendingOpen = null; return p; };
let pendingIntel: string | null = null;
/** Design analysis opens on this page next (the review's other tab). */
export const requestIntelOpen = (captureId: string) => { pendingIntel = captureId; };
export const takeIntelOpen = () => { const p = pendingIntel; pendingIntel = null; return p; };

/** Loads stored captures for the given page refs (missing ones are skipped). */
export async function loadCaptures(ids: string[]): Promise<Capture[]> {
  const { loadCapture } = await import('../live/capture');
  const out: Capture[] = [];
  for (const id of ids) { const c = sessionCaptures.get(id) ?? (await loadCapture(id).catch(() => undefined)); if (c) out.push(c); }
  return out;
}
