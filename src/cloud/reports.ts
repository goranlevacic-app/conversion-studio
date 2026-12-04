// Published report links, and keeping "living" reports up to date as the project changes.
import { hashOf } from './sync';
import type { Remote, ReportRow } from './remote';

export interface ReportSpec { pages: string[]; flows: string[]; auto: boolean; hash?: string }
export const reportUrl = (token: string) => `${location.origin}${location.pathname}#/r/${token}`;
export const specOf = (r: ReportRow): ReportSpec => { const s = (r.spec ?? {}) as Partial<ReportSpec>; return { pages: s.pages ?? [], flows: s.flows ?? [], auto: !!s.auto, hash: s.hash }; };

async function build(spec: ReportSpec, title: string) {
  const { buildReport } = await import('../components/reports/ReportsWorkspace');
  return buildReport(spec.pages, spec.flows, title);
}

/** Creates or updates a published report. */
export async function publish(remote: Remote, cloudId: string, title: string, spec: Omit<ReportSpec, 'hash'>, id?: string) {
  const html = await build(spec as ReportSpec, title);
  return remote.publishReport({ id, project_id: cloudId, title, spec: { ...spec, hash: hashOf(html) }, html });
}

const lastRun = new Map<string, number>();
/**
 * Re-publishes living reports whose content changed. Runs at most every 10 minutes per project, and
 * only for reports whose pages are all captured on this device (a summary can't rebuild screenshots).
 */
export async function refreshLiveReports(remote: Remote, cloudId: string, force = false): Promise<number> {
  if (!force && Date.now() - (lastRun.get(cloudId) ?? 0) < 10 * 60_000) return 0;
  lastRun.set(cloudId, Date.now());
  const { loadCaptures } = await import('../audit/pages');
  let n = 0;
  for (const r of await remote.reports(cloudId)) {
    const spec = specOf(r);
    if (r.revoked || !spec.auto) continue;
    if ((await loadCaptures(spec.pages)).length !== spec.pages.length) continue;
    const html = await build(spec, r.title);
    const h = hashOf(html);
    if (h === spec.hash) continue;
    await remote.publishReport({ id: r.id, project_id: cloudId, title: r.title, spec: { ...spec, hash: h }, html });
    n++;
  }
  return n;
}
