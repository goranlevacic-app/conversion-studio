// Re-check one finding: capture the live page again at the audited sizes (with the design canvas edits
// applied in the browser, when there are any and the Reader extension can apply them), audit it with the
// same rules, and record whether that rule still fires. Results are kept per finding and shown on the
// finding and on any decision about it: measured evidence of a fix, not a new opinion.
import { useEffect, useState } from 'react';
import { auditPage, type Issue, type PageAudit } from './engine';
import { capturePage, type Capture } from '../live/capture';
import { captureRoute, sizesOf } from '../live/captureAnywhere';
import { captureHosted, HOSTED_LIMITS } from '../live/hosted';
import { normaliseUrl } from '../live/extension';
import { cloudState } from '../cloud/session';
import { loadDoc, live, toEdits } from '../canvas/model';

export const RECHECKS_KEY = 'conversion-studio/rechecks/v1';
export const RECHECK_EVENT = 'cs:rechecks';

export interface RecheckResult {
  /** The finding's key, as in Decisions: audit:<captureId>:<ruleId>. */
  key: string;
  captureId: string; ruleId: string; title: string;
  at: string;
  status: 'fixed' | 'still';
  /** The sizes it was found at before, and at after the re-check (empty when fixed). */
  before: { devices: string[]; evidence: string[] };
  after: { devices: string[]; evidence: string[] };
  overall: [number | null, number | null];
  /** Canvas edits applied to the live page for this re-check (0: the page as it is now). */
  edits: number;
  route: 'extension' | 'hosted';
}

export const findingKey = (captureId: string, ruleId: string) => `audit:${captureId}:${ruleId}`;

export function readRechecks(): Record<string, RecheckResult> {
  try { const v = JSON.parse(localStorage.getItem(RECHECKS_KEY) ?? '{}'); return v && typeof v === 'object' ? v : {}; } catch { return {}; }
}
export function saveRecheck(r: RecheckResult) {
  const all = readRechecks(); all[r.key] = r;
  // Keep the newest 300.
  const keep = Object.values(all).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300);
  try { localStorage.setItem(RECHECKS_KEY, JSON.stringify(Object.fromEntries(keep.map((x) => [x.key, x])))); } catch { /* storage full or off */ }
  window.dispatchEvent(new CustomEvent(RECHECK_EVENT));
}
export const recheckOf = (key: string): RecheckResult | null => readRechecks()[key] ?? null;

export function useRecheck(key: string | null): RecheckResult | null {
  const [r, setR] = useState(() => (key ? recheckOf(key) : null));
  useEffect(() => {
    setR(key ? recheckOf(key) : null);
    const on = () => setR(key ? recheckOf(key) : null);
    window.addEventListener(RECHECK_EVENT, on); window.addEventListener('storage', on);
    return () => { window.removeEventListener(RECHECK_EVENT, on); window.removeEventListener('storage', on); };
  }, [key]);
  return r;
}

/** Why a finding can't be re-checked here, or null when it can. */
export function cannotRecheck(cap: Capture, sample: boolean): string | null {
  if (sample) return 'Sample pages are fictional, so there is no live page to check again.';
  if (cap.mode === 'figma') return 'To re-check a Figma design, copy the updated frames in Figma and paste them here: the new import is audited with the same rules.';
  if (cap.mode !== 'url' || !/^https?:/i.test(cap.url)) return 'This page was audited from an open tab. Capture its address to be able to re-check it.';
  if (!captureRoute()) return 'Re-checking captures the page again: install the Reader extension in this browser, or sign in to capture on a hosted browser.';
  return null;
}

/** Compares the rule before and after: fixed when it no longer fires at any size. Pure, for tests. */
export function judge(before: Issue, after: PageAudit): Pick<RecheckResult, 'status' | 'after'> {
  const again = after.issues.find((i) => i.id === before.id);
  return again ? { status: 'still', after: { devices: again.devices, evidence: again.evidence.slice(0, 4) } } : { status: 'fixed', after: { devices: [], evidence: [] } };
}

/** `asIs`: capture the live page exactly as it is now, without applying the canvas edits (to confirm a shipped fix). */
export async function recheck(cap: Capture, audit: PageAudit, issue: Issue, onProgress: (t: string) => void, opts: { asIs?: boolean } = {}): Promise<RecheckResult> {
  const route = captureRoute();
  if (!route) throw new Error(cannotRecheck(cap, false) ?? 'No way to capture the page.');
  const sizes = sizesOf(cap.shots);
  // The canvas edits for this page, translated to selectors the extension applies on the live page.
  const doc = cap.snapshot && !opts.asIs ? loadDoc(cap.id) : null;
  const edits = doc && cap.snapshot ? toEdits(live(doc), cap.snapshot.map) : [];
  let after: Capture;
  if (route === 'extension') after = await capturePage({ url: cap.url }, sizes, onProgress, edits.length ? { edits } : {});
  else {
    const svc = cloudState().remote?.hosted;
    if (!svc) throw new Error('Hosted capture isn’t available right now.');
    after = await captureHosted(svc, normaliseUrl(cap.url), sizes.slice(-HOSTED_LIMITS.sizes), onProgress);
  }
  const a = auditPage(after);
  const result: RecheckResult = {
    key: findingKey(cap.id, issue.id), captureId: cap.id, ruleId: issue.id, title: issue.title, at: new Date().toISOString(),
    ...judge(issue, a),
    before: { devices: issue.devices, evidence: issue.evidence.slice(0, 4) },
    overall: [audit.overall, a.overall],
    edits: route === 'extension' ? edits.length : 0, route,
  };
  saveRecheck(result);
  return result;
}
