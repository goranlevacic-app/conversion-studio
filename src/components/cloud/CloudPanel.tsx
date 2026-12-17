// One place for everything that leaves this browser: team sharing (a cloud project, for people you
// invite), device sync (your own browsers, end-to-end encrypted) and read-only report links. It opens
// from Share in the top bar of every workspace, from the project menu and from Settings.
import { lazy, Suspense, useState } from 'react';
import { PageTabs } from '../ui';
import { SharePanel } from './SharePanel';
import { navigate } from '../shell/Nav';

const SyncPanel = lazy(() => import('../SyncPanel').then((m) => ({ default: m.SyncPanel })));

export type CloudTab = 'team' | 'devices' | 'report';
export const OPEN_SHARE_EVENT = 'cs:open-share';
/** Opens the Share and sync panel from anywhere (the top bar listens). */
export const openShare = (tab: CloudTab = 'team') => window.dispatchEvent(new CustomEvent(OPEN_SHARE_EVENT, { detail: tab }));

const ROWS: [string, string, string, string][] = [
  ['For', 'People you invite, each as owner, editor or viewer', 'Only you, on your own browsers', 'Anyone with the link (read only)'],
  ['What goes', 'The active project: pages as summaries (scores, findings, a small preview), flows, designs, decisions, tests and data, with comments', 'Everything in this browser except page captures (screenshots stay where they were taken)', 'The pages and flows you choose, as a report'],
  ['Where it’s kept', 'A cloud database (ours, or your own Supabase project)', 'A secret gist in your GitHub account, encrypted with your passphrase before upload', 'A cloud database, until you unpublish it'],
  ['You need', 'A free account: your email, no password', 'A GitHub token with the Gists permission, and a passphrase', 'A free account, and the project shared with your team'],
];

/** Team sharing and device sync, compared, then each one's own settings. */
export function CloudPanel({ flash, initial = 'team' }: { flash: (m: string) => void; initial?: CloudTab }) {
  const [tab, setTab] = useState<CloudTab>(initial);
  return (
    <div className="space-y-4 text-sm">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-left text-xs">
          <caption className="mb-1.5 text-left text-subtle-foreground">Three ways to take work out of this browser. Nothing leaves it until you use one.</caption>
          <thead><tr className="text-muted-foreground"><th scope="col" className="w-24 py-1 pr-2 font-medium"><span className="sr-only">Compare</span></th><th scope="col" className="py-1 pr-2 font-semibold text-foreground">Share with your team</th><th scope="col" className="py-1 pr-2 font-semibold text-foreground">Sync your devices</th><th scope="col" className="py-1 font-semibold text-foreground">Report link</th></tr></thead>
          <tbody>{ROWS.map(([k, ...v]) => (
            <tr key={k} className="border-t border-border align-top"><th scope="row" className="py-1.5 pr-2 font-medium text-subtle-foreground">{k}</th>{v.map((x, i) => <td key={i} className="py-1.5 pr-2 text-subtle-foreground">{x}</td>)}</tr>
          ))}</tbody>
        </table>
      </div>
      <PageTabs size="panel" label="Cloud" value={tab} onChange={setTab} options={[{ value: 'team', label: 'Share with your team' }, { value: 'devices', label: 'Sync your devices' }, { value: 'report', label: 'Report link' }]} />
      {tab === 'team' && <SharePanel flash={flash} />}
      {tab === 'devices' && <Suspense fallback={<p role="status" className="text-xs text-muted-foreground">Loading sync…</p>}><SyncPanel flash={flash} /></Suspense>}
      {tab === 'report' && (
        <div className="space-y-2">
          <p className="text-subtle-foreground">A report link shows chosen pages and flows to anyone with the link, without an account or access to the project. It needs the project shared with your team first. Choose what goes in it, preview it and publish it in Reports; you can withdraw it any time.</p>
          <button type="button" onClick={() => { flash('Choose the pages and flows for the report'); navigate('reports'); }} className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground shadow-xs hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">Open Reports</button>
        </div>
      )}
    </div>
  );
}
