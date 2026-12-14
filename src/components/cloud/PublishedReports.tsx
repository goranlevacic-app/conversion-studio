// Reports → Share a link: publish the chosen pages and flows as a report anyone with the link can open.
import { useEffect, useState } from 'react';
import { Btn } from '../ui';
import { useCloud } from '../../cloud/session';
import { syncOf } from '../../cloud/sync';
import { useActiveProject } from '../../project/store';
import { publish, reportUrl, specOf, refreshLiveReports } from '../../cloud/reports';
import type { ReportRow } from '../../cloud/remote';

export function PublishedReports({ pages, flows, title, flash }: { pages: string[]; flows: string[]; title: string; flash: (m: string) => void }) {
  const { remote, status } = useCloud();
  const project = useActiveProject();
  const link = syncOf(project.id);
  const [list, setList] = useState<ReportRow[]>([]), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [auto, setAuto] = useState(true);
  const load = () => { if (remote && link) void remote.reports(link.cloudId).then(setList, (e) => setErr((e as Error).message)); };
  useEffect(load, [remote, link?.cloudId]); // eslint-disable-line react-hooks/exhaustive-deps
  if (status !== 'signed-in' || !remote) return <p className="mt-2 text-subtle-foreground">To share a link instead of a file, share the project with your team (project menu → Share with your team).</p>;
  if (!link) return <p className="mt-2 text-subtle-foreground">To share a link instead of a file, save this project to the cloud (project menu → Share with your team).</p>;
  const viewer = link.role === 'viewer';
  const copy = async (t: string) => { try { await navigator.clipboard.writeText(reportUrl(t)); flash('Link copied'); } catch { flash(reportUrl(t)); } };
  const act = async (fn: () => Promise<unknown>, done: string) => { setBusy(true); setErr(''); try { await fn(); flash(done); load(); } catch (e) { setErr(/too large/i.test((e as Error).message) ? 'The report is too large to publish (2 MB). Choose fewer pages.' : (e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <h3 className="text-sm font-semibold">Share a link</h3>
      <p className="text-subtle-foreground">Anyone with the link can open the report, without signing in. Withdraw it any time. Opens are counted.</p>
      {!viewer && (
        <div className="flex flex-wrap items-center gap-3">
          <Btn variant="primary" disabled={busy || (!pages.length && !flows.length)} onClick={() => void act(async () => { const r = await publish(remote, link.cloudId, title, { pages, flows, auto }); await copy(r.token); }, 'Published; the link is on your clipboard')}>{busy ? 'Publishing…' : 'Publish link'}</Btn>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />Keep it up to date</label>
        </div>
      )}
      {auto && !viewer && <p className="text-xs text-muted-foreground">Up to date: when the project syncs from a device that has these pages captured, the published report is rebuilt if anything changed (at most every 10 minutes).</p>}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
      {list.length > 0 && (
        <ul className="divide-y divide-border rounded-md border border-border">{list.map((r) => { const s = specOf(r); return (
          <li key={r.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
            <span className="min-w-0 flex-1"><strong className="font-medium">{r.title}</strong> <span className="text-muted-foreground">· {s.pages.length} page{s.pages.length === 1 ? '' : 's'}, {s.flows.length} flow{s.flows.length === 1 ? '' : 's'} · {r.revoked ? 'withdrawn' : `${r.views ?? 0} open${r.views === 1 ? '' : 's'}`}{s.auto && !r.revoked ? ' · kept up to date' : ''} · updated {new Date(r.updated_at).toLocaleString()}</span></span>
            {!r.revoked && <Btn size="xs" onClick={() => void copy(r.token)}>Copy link</Btn>}
            {!viewer && <Btn size="xs" disabled={busy} onClick={() => void act(() => publish(remote, link.cloudId, r.title, { pages: s.pages, flows: s.flows, auto: s.auto }, r.id), r.revoked ? 'Published again' : 'Report updated')}>{r.revoked ? 'Publish again' : 'Update now'}</Btn>}
            {!viewer && !r.revoked && <Btn size="xs" variant="ghost" onClick={() => void act(() => remote.revokeReport(r.id), 'Link withdrawn')}>Withdraw</Btn>}
          </li>
        ); })}</ul>
      )}
      {!viewer && list.some((r) => specOf(r).auto && !r.revoked) && <Btn size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => refreshLiveReports(remote, link.cloudId, true), 'Checked living reports')}>Check living reports now</Btn>}
    </div>
  );
}
