// This week in the project, and (signed in, server set up) the same summary by email each Monday.
import { useEffect, useMemo, useState } from 'react';
import { weeklyDigest, digestLines, digestEmailOn, setDigestEmail, digestDue, markDigestSent, digestEmailLast } from '../../decisions/digest';
import { useCloud } from '../../cloud/session';
import type { Project } from '../../project/store';
import { track } from '../../lib/usage';
import { Card, Toggle, cx } from '../ui';

const TONE = { good: 'bg-success-600', bad: 'bg-danger-600', neutral: 'bg-border-strong' } as const;

export function WeekCard({ project, open, rev }: { project: Project; open: number; rev?: unknown }) {
  const d = useMemo(() => weeklyDigest(project.id), [project.id, rev]);
  const cloud = useCloud();
  const [ready, setReady] = useState<boolean | null>(null);
  const [on, setOn] = useState(() => digestEmailOn(project.id));
  const [status, setStatus] = useState('');
  useEffect(() => { track('digest_viewed', { email: on }); }, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let stop = false; setReady(null); if (cloud.status === 'signed-in' && cloud.remote?.alerts) void cloud.remote.alerts.ready().then((r) => { if (!stop) setReady(r); }); else setReady(false); return () => { stop = true; }; }, [cloud.status, cloud.remote]);
  // Sends this week's summary once, the first time the app is open after Monday.
  useEffect(() => {
    if (!on || !ready || !cloud.remote?.alerts || project.sample || !digestDue(project.id)) return;
    markDigestSent(project.id);
    void cloud.remote.alerts.send({ kind: 'digest', page: project.name, url: '', lines: digestLines(d, open).slice(0, 12), app: location.origin + location.pathname })
      .then((to) => setStatus(`This week’s summary was emailed to ${to}.`), (e) => setStatus(`Couldn’t email the summary: ${(e as Error).message}`));
  }, [on, ready, project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const since = new Date(d.since).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  return (
    <Card title="This week" description={`Since ${since}${project.sample ? ' · sample records don’t count as progress' : ''}`}>
      {d.lines.length ? (
        <ul className="space-y-2 text-sm">
          {d.lines.map((l) => <li key={`${l.kind}-${l.text}`} className="flex items-center gap-2"><span aria-hidden className={cx('h-1.5 w-1.5 flex-none rounded-full', TONE[l.tone])} /><span className="text-foreground">{l.text}</span></li>)}
          <li className="flex items-center gap-2 text-muted-foreground"><span aria-hidden className="h-1.5 w-1.5 flex-none rounded-full bg-border" />{open} finding{open === 1 ? '' : 's'} open now</li>
        </ul>
      ) : <p className="text-sm text-muted-foreground">A quiet week: nothing analysed, fixed or decided since {since}. {open} finding{open === 1 ? '' : 's'} open.</p>}
      <div className="mt-4 border-t border-border pt-3">
        {ready ? (
          <>
            <Toggle label="Email me this every Monday" checked={on} onChange={(v) => { setOn(v); setDigestEmail(project.id, v); track('digest_viewed', { email: v }); }} hint={on && digestEmailLast(project.id) ? `Last sent ${new Date(digestEmailLast(project.id)!).toLocaleDateString()}. Sent when the app is first opened after Monday.` : 'Sent to your sign-in address the first time the app is open after Monday. Counts only, no page addresses.'} />
            {status && <p role="status" className="mt-1 text-xs text-muted-foreground">{status}</p>}
          </>
        ) : <p className="text-xs text-muted-foreground">{cloud.status === 'signed-in' ? 'Weekly emails need the email service set up on this server.' : 'Sign in (Share or sync, in the project menu) to get this by email each Monday.'}</p>}
      </div>
    </Card>
  );
}
