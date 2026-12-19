// Analyses: the library of every page audit, Figma audit and screenshot review in the project.
// Search, filter and sort; open, rename, duplicate, archive and delete one or many; restore from
// Recently deleted for 30 days. Every analysis is saved in this browser the moment it finishes.
import { track } from '../../lib/usage';
import { useEffect, useMemo, useState } from 'react';
import { useActiveProject } from '../../project/store';
import { requestAuditOpen } from '../../audit/pages';
import { readScreens } from '../../audit/screens';
import type { ScreenReview } from '../../audit/screenshot';
import {
  listAnalyses, listDeleted, queryAnalyses, renameAnalysis, setArchived, duplicateAnalysis, trashAnalyses, restoreAnalyses,
  purgeAnalyses, purgeExpired, storageInfo, setReference, requestCompare, KIND_LABEL, LIBRARY_EVENT, TRASH_DAYS,
  type Analysis, type AnalysisKind, type Band, type SortBy, type DeletedAnalysis,
} from '../../audit/library';
import { AUDIT_INDEX_EVENT, loadCaptures } from '../../audit/pages';
import { SCREENS_EVENT } from '../../audit/screens';
import { refOverall, useWeights } from '../../scoring/weights';
import { writeRoute } from '../../lib/route';
import { navigate, type AnalysisKind as StartKind } from '../shell/Nav';
import { ScreenshotReview } from '../audit/ScreenshotReview';
import {
  Btn, PageHeader, PageTabs, Menu, EmptyState, ConfirmDialog, PromptDialog, Badge, Icon, notify, cx, WIDTH,
  controlCls, scoreToneCls, scoreBand, SCORE_BAND_LABEL, buttonCls,
} from '../ui';

type Tab = 'saved' | 'archived' | 'deleted';
type Row = Analysis | DeletedAnalysis;
const isDeleted = (r: Row): r is DeletedAnalysis => 'deletedAt' in r;

const KIND_ICON: Record<AnalysisKind, string> = {
  page: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18',
  figma: 'M9 3v18M15 3v18M3 9h18M3 15h18',
  screen: 'M4 5h16v11H4zM8 20h8M12 16v4',
};
const when = (iso: string) => {
  const d = new Date(iso), days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days < 1 && d.getDate() === new Date().getDate()) return `Today, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  if (days < 2) return `Yesterday, ${d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric' });
};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Small first-screen pictures, made once per capture and kept for the session. */
const thumbs = new Map<string, string | null>();
function useThumb(a: Row): string | null | undefined {
  const [t, setT] = useState<string | null | undefined>(() => (a.kind === 'screen' ? readScreens().find((s) => s.id === a.id)?.thumb ?? null : thumbs.get(a.id)));
  useEffect(() => {
    if (a.kind === 'screen' || thumbs.has(a.id) || isDeleted(a)) return;
    let stop = false;
    void (async () => {
      const [c] = await loadCaptures([a.id]).catch(() => []);
      const { thumbnail } = await import('../../cloud/kinds');
      const v = c ? (await thumbnail(c, 160)) ?? null : null;
      thumbs.set(a.id, v); if (!stop) setT(v);
    })();
    return () => { stop = true; };
  }, [a.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return t;
}

function Thumb({ a }: { a: Row }) {
  const t = useThumb(a);
  return (
    <span aria-hidden className="grid h-10 w-16 flex-none place-items-center overflow-hidden rounded-md border border-border bg-muted text-muted-foreground">
      {t ? <img src={t} alt="" className="h-full w-full object-cover object-top" /> : <Icon d={KIND_ICON[a.kind]} size={16} />}
    </span>
  );
}

function Score({ a }: { a: Row }) {
  if (a.score === null) return <span className="text-muted-foreground" title={a.kind === 'screen' ? 'A screenshot review is a checklist, not a score' : 'Not enough checks to score this page'}>—</span>;
  const b = scoreBand(a.score)!;
  return <span className="inline-flex items-baseline gap-1.5"><span className={cx('text-base font-semibold tabular-nums', scoreToneCls(a.score))}>{a.score}</span><span className="text-xs text-muted-foreground">{SCORE_BAND_LABEL[b]}</span></span>;
}

export function LibraryWorkspace({ onAnalyze }: { onAnalyze: (k: StartKind) => void }) {
  const project = useActiveProject();
  const { weights } = useWeights(project.id);
  const score = (p: Parameters<typeof refOverall>[0]) => refOverall(p, weights);
  const [rev, setRev] = useState(0);
  useEffect(() => {
    const on = () => setRev((r) => r + 1);
    [LIBRARY_EVENT, AUDIT_INDEX_EVENT, SCREENS_EVENT].forEach((e) => window.addEventListener(e, on));
    void purgeExpired();
    return () => [LIBRARY_EVENT, AUDIT_INDEX_EVENT, SCREENS_EVENT].forEach((e) => window.removeEventListener(e, on));
  }, []);
  const all = useMemo(() => listAnalyses(project.id, score), [project.id, rev, weights]); // eslint-disable-line react-hooks/exhaustive-deps
  const deleted = useMemo(() => listDeleted(project.id, Date.now(), score), [project.id, rev, weights]); // eslint-disable-line react-hooks/exhaustive-deps
  const saved = all.filter((a) => !a.archived), archived = all.filter((a) => a.archived);

  const [tab, setTab] = useState<Tab>('saved');
  const [text, setText] = useState(''), [kind, setKind] = useState<AnalysisKind | 'all'>('all'), [band, setBand] = useState<Band | 'all'>('all'), [sort, setSort] = useState<SortBy>('newest');
  const base: Row[] = tab === 'saved' ? saved : tab === 'archived' ? archived : deleted;
  const rows = useMemo(() => queryAnalyses(base, { text, kind, band, sort: tab === 'deleted' && sort === 'newest' ? undefined : sort }), [base, text, kind, band, sort, tab]);
  const filtered = text.trim() !== '' || kind !== 'all' || band !== 'all';

  const [sel, setSel] = useState<Set<string>>(new Set());
  useEffect(() => setSel(new Set()), [tab, project.id]);
  // Keep only selections that are still shown.
  const shownIds = useMemo(() => new Set(rows.map((r) => r.id)), [rows]);
  const chosen = [...sel].filter((id) => shownIds.has(id));
  const allOn = rows.length > 0 && chosen.length === rows.length;
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const [renaming, setRenaming] = useState<Row | null>(null);
  const [confirm, setConfirm] = useState<{ ids: string[]; forever: boolean; all?: boolean } | null>(null);
  const [screen, setScreen] = useState<ScreenReview | null>(null);
  const [store, setStore] = useState<Awaited<ReturnType<typeof storageInfo>>>(null);
  useEffect(() => { void storageInfo().then(setStore); }, [rev]);

  const nameOf = (ids: string[]) => (ids.length === 1 ? `“${[...all, ...deleted].find((a) => a.id === ids[0])?.name ?? 'Analysis'}”` : plural(ids.length, 'analysis', 'analyses'));

  const open = (a: Row) => {
    if (a.kind === 'screen') { const s = readScreens().find((x) => x.id === a.id); if (s) setScreen(s); return; }
    if (a.archived) { setArchived([a.id], false); notify(`Moved “${a.name}” back from the archive`, { tone: 'success' }); }
    writeRoute({ mode: 'audit', id: a.id, params: {} }, true); requestAuditOpen(a.id); navigate('audit');
  };
  const archive = (ids: string[], on: boolean) => {
 track('library_action', { action: 'archive' });
    const label = nameOf(ids), n = setArchived(ids, on); if (!n) return;
    setSel(new Set());
    notify(on ? `Archived ${label}` : `Moved ${label} back to Saved`, { action: { label: 'Undo', run: () => setArchived(ids, !on) } });
  };
  const duplicate = async (a: Row) => {
 track('library_action', { action: 'duplicate' });
    try {
      const nid = await duplicateAnalysis(a.id);
      const copy = listAnalyses(project.id).find((x) => x.id === nid);
      notify(`Duplicated as “${copy?.name ?? 'copy'}”`, { tone: 'success', action: copy ? { label: 'Open', run: () => open(copy) } : undefined });
    } catch (e) { notify((e as Error).message, { tone: 'error' }); }
  };
  const remove = (ids: string[]) => {
 track('library_action', { action: 'delete' });
    const label = nameOf(ids), n = trashAnalyses(ids); if (!n) return;
    setSel(new Set());
    notify(`Deleted ${label}`, { action: { label: 'Undo', run: () => { restoreAnalyses(ids); notify(`Restored ${label}`, { tone: 'success' }); } } });
  };
  const restore = (ids: string[]) => { track('library_action', { action: 'restore' }); const label = nameOf(ids); if (restoreAnalyses(ids)) { setSel(new Set()); notify(`Restored ${label}`, { tone: 'success' }); } };
  const purge = async (ids: string[]) => { track('library_action', { action: 'purge' }); const label = nameOf(ids); const n = await purgeAnalyses(ids); setSel(new Set()); if (n) notify(`Deleted ${label} for good`, { tone: 'success' }); };

  const rowMenu = (a: Row) => isDeleted(a)
    ? [{ label: 'Restore', onSelect: () => restore([a.id]) }, 'sep' as const, { label: 'Delete forever…', danger: true, onSelect: () => setConfirm({ ids: [a.id], forever: true }) }]
    : [
      { label: a.archived ? 'Open (moves it back to Saved)' : 'Open', onSelect: () => open(a) },
      { label: 'Rename…', onSelect: () => setRenaming(a) },
      { label: 'Duplicate', hint: a.kind === 'screen' ? undefined : 'Copies the capture and your Design analysis edits', onSelect: () => void duplicate(a) },
      ...(a.kind === 'screen' ? [] : [a.reference
        ? { label: 'Count as my page', hint: 'Back into totals, the backlog and reports', onSelect: () => { setReference([a.id], false); notify(`“${a.name}” counts as your page again`, { tone: 'success' }); } }
        : { label: 'Mark as a reference page', hint: 'A competitor’s page: compared against, never counted as yours', onSelect: () => { setReference([a.id], true); notify(`“${a.name}” is now a reference page`, { tone: 'success', action: { label: 'Undo', run: () => setReference([a.id], false) } }); } },
        { label: 'Compare…', onSelect: () => { requestCompare(a.id); navigate('benchmark'); } }]),
      { label: a.archived ? 'Move back to Saved' : 'Archive', hint: a.archived ? undefined : 'Out of the way: not counted in the Overview, backlog or reports', onSelect: () => archive([a.id], !a.archived) },
      'sep' as const,
      { label: 'Delete…', danger: true, onSelect: () => setConfirm({ ids: [a.id], forever: false }) },
    ];

  const tabs = [
    { value: 'saved' as const, label: `Saved (${saved.length})` },
    { value: 'archived' as const, label: `Archived (${archived.length})` },
    { value: 'deleted' as const, label: `Recently deleted (${deleted.length})` },
  ];
  const selectCls = cx(controlCls, 'h-9 !w-auto pr-8');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Analyses" description={<>Every page audit, Figma audit and screenshot review in {project.name}. An analysis is saved in this browser the moment it finishes, with its screenshots, scores and recommendations.</>}
        actions={<><Btn size="md" onClick={() => onAnalyze('figma')}><Icon d={KIND_ICON.figma} size={14} />Import from Figma</Btn><Btn size="md" variant="primary" onClick={() => onAnalyze('live')}><Icon d="M12 5v14M5 12h14" size={14} />Analyze a page</Btn></>}>
        <PageTabs label="Analyses" value={tab} onChange={setTab} options={tabs} />
      </PageHeader>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(WIDTH.working, 'space-y-4 p-4 sm:p-6 lg:p-8')}>
          {base.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
                <span aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"><Icon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" size={15} /></span>
                <label htmlFor="lib-q" className="sr-only">Search analyses</label>
                <input id="lib-q" type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search by name or address" className={cx(controlCls, 'h-9 pl-9')} />
              </div>
              <label className="sr-only" htmlFor="lib-kind">Type</label>
              <select id="lib-kind" value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className={selectCls}>
                <option value="all">All types</option>{(Object.keys(KIND_LABEL) as AnalysisKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}s</option>)}
              </select>
              <label className="sr-only" htmlFor="lib-band">Score</label>
              <select id="lib-band" value={band} onChange={(e) => setBand(e.target.value as typeof band)} className={selectCls}>
                <option value="all">Any score</option><option value="good">Good (85–100)</option><option value="fair">Fair (65–84)</option><option value="poor">Poor (0–64)</option><option value="none">Not scored</option>
              </select>
              <label className="sr-only" htmlFor="lib-sort">Sort</label>
              <select id="lib-sort" value={sort} onChange={(e) => setSort(e.target.value as SortBy)} className={selectCls}>
                <option value="newest">{tab === 'deleted' ? 'Recently deleted first' : 'Newest first'}</option><option value="oldest">Oldest first</option><option value="name">Name A–Z</option><option value="score-low">Lowest score first</option><option value="score-high">Highest score first</option>
              </select>
              {filtered && <Btn variant="ghost" size="md" onClick={() => { setText(''); setKind('all'); setBand('all'); }}>Clear filters</Btn>}
              <div className="ml-auto">
                {tab === 'deleted'
                  ? <Btn size="md" variant="ghost" className="!text-destructive-text" onClick={() => setConfirm({ ids: rows.map((r) => r.id), forever: true, all: true })} disabled={!rows.length}>{filtered ? `Delete ${rows.length} shown forever…` : 'Empty Recently deleted…'}</Btn>
                  : <Btn size="md" variant="ghost" className="!text-destructive-text" onClick={() => setConfirm({ ids: rows.map((r) => r.id), forever: false, all: true })} disabled={!rows.length}>{filtered ? `Delete ${rows.length} shown…` : tab === 'archived' ? 'Delete all archived…' : 'Delete all…'}</Btn>}
              </div>
            </div>
          )}

          {chosen.length > 0 && (
            <div role="toolbar" aria-label="Selected analyses" className="flex flex-wrap items-center gap-2 rounded-lg border border-accent-200 bg-primary-soft px-3 py-2">
              <span className="text-sm font-medium text-foreground" aria-live="polite">{chosen.length} selected</span>
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              {tab === 'deleted' ? <>
                <Btn size="sm" onClick={() => restore(chosen)}>Restore</Btn>
                <Btn size="sm" variant="destructive" onClick={() => setConfirm({ ids: chosen, forever: true })}>Delete forever…</Btn>
              </> : <>
                <Btn size="sm" onClick={() => archive(chosen, tab === 'saved')}>{tab === 'saved' ? 'Archive' : 'Move back to Saved'}</Btn>
                <Btn size="sm" variant="destructive" onClick={() => setConfirm({ ids: chosen, forever: false })}>Delete…</Btn>
              </>}
              <Btn size="sm" variant="ghost" className="ml-auto" onClick={() => setSel(new Set())}>Clear selection</Btn>
            </div>
          )}

          {!base.length ? (
            tab === 'saved'
              ? <EmptyState icon={KIND_ICON.page} title={all.length ? 'Everything here is archived' : 'No analyses yet'} body={all.length ? 'Archived analyses are kept on the Archived tab.' : 'Analyze a live page or import Figma frames. When it finishes, it is saved here automatically.'} actions={<Btn variant="primary" onClick={() => onAnalyze('live')}>Analyze a page</Btn>} />
              : tab === 'archived'
                ? <EmptyState icon="M3 7h18M5 7v12h14V7M10 11h4" title="Nothing archived" body="Archive analyses you want to keep but not see every day. They stay here, out of the Overview, backlog and reports, until you move them back." />
                : <EmptyState icon="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" title="Nothing deleted" body={`Deleted analyses wait here for ${TRASH_DAYS} days, so you can restore them, then they are removed for good.`} />
          ) : !rows.length ? (
            <EmptyState icon="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" title="No analyses match" body="Try another word, or clear the filters." actions={<Btn onClick={() => { setText(''); setKind('all'); setBand('all'); }}>Clear filters</Btn>} />
          ) : (
            <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
              <table className="w-full table-fixed text-left text-sm">
                <caption className="sr-only">{tabs.find((t) => t.value === tab)!.label}</caption>
                <thead className="border-b border-border bg-card-2 text-xs text-subtle-foreground">
                  <tr>
                    <th scope="col" className="w-12 py-2.5 pl-4 pr-1"><input type="checkbox" aria-label={allOn ? 'Clear selection' : `Select all ${rows.length} shown`} checked={allOn} ref={(el) => { if (el) el.indeterminate = chosen.length > 0 && !allOn; }} onChange={() => setSel(allOn ? new Set() : new Set(rows.map((r) => r.id)))} /></th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Name</th>
                    <th scope="col" className="hidden w-40 px-3 py-2.5 font-medium md:table-cell">Type</th>
                    <th scope="col" className="w-28 px-3 py-2.5 font-medium sm:w-32">Score</th>
                    <th scope="col" className="hidden w-44 px-3 py-2.5 font-medium sm:table-cell">{tab === 'deleted' ? 'Deleted' : 'Analyzed'}</th>
                    <th scope="col" className="w-14 py-2.5 pr-3"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((a) => {
                    const on = sel.has(a.id), d = isDeleted(a);
                    return (
                      <tr key={a.id} className={cx('group transition-colors duration-fast', on ? 'bg-primary-soft/60' : 'hover:bg-hover/50')}>
                        <td className="py-3 pl-4 pr-1 align-middle"><input type="checkbox" aria-label={`Select ${a.name}`} checked={on} onChange={() => toggle(a.id)} /></td>
                        <td className="px-3 py-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <Thumb a={a} />
                            <div className="min-w-0">
                              {d ? <span className="block truncate font-medium text-foreground">{a.name}</span>
                                : <button type="button" onClick={() => open(a)} className="block max-w-full truncate rounded-sm text-left font-medium text-foreground hover:text-primary-text hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">{a.name}</button>}
                              <span className="block truncate text-xs text-muted-foreground">
                                <span className="md:hidden">{KIND_LABEL[a.kind]} · </span>{a.detail}{a.originalName && <> · page title “{a.originalName}”</>}
                              </span>
                              {(a.variant || d || a.reference) && <span className="mt-1 flex gap-1.5">{a.reference && <Badge tone="info">Reference page</Badge>}{a.variant && <Badge tone="outline">Compared size</Badge>}{d && <Badge tone={a.daysLeft <= 3 ? 'warn' : 'neutral'}>{a.daysLeft === 0 ? 'Removed today' : `${plural(a.daysLeft, 'day')} left`}</Badge>}</span>}
                            </div>
                          </div>
                        </td>
                        <td className="hidden whitespace-nowrap px-3 py-3 text-subtle-foreground md:table-cell">{KIND_LABEL[a.kind]}</td>
                        <td className="whitespace-nowrap px-3 py-3"><Score a={a} /></td>
                        <td className="hidden whitespace-nowrap px-3 py-3 text-subtle-foreground sm:table-cell" title={new Date(d ? a.deletedAt : a.createdAt).toLocaleString()}>{when(d ? a.deletedAt : a.createdAt)}</td>
                        <td className="py-3 pr-3 text-right">
                          <Menu ariaLabel={`Actions for ${a.name}`} align="right" items={rowMenu(a)} label={<Icon d="M5 12h.01M12 12h.01M19 12h.01" size={18} />}
                            buttonClass={cx(buttonCls('ghost', 'icon-sm'), 'text-muted-foreground [&>svg:last-child]:hidden')} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-xs leading-relaxed text-muted-foreground">
            {tab === 'deleted' ? `Deleted analyses are kept for ${TRASH_DAYS} days, then removed with their screenshots and edits. ` : 'Archived analyses keep everything; they just stay out of the Overview, backlog, reports and Design System. '}
            Saved in this browser only{store ? `: ${store.usedMB} MB used of about ${store.quotaMB >= 1024 ? `${Math.round(store.quotaMB / 1024)} GB` : `${store.quotaMB} MB`} available` : ''}.
            {store?.persisted === false && ' The browser may clear it if the computer runs out of space; a backup (Settings → Your data) keeps names and lists, and team sharing keeps a summary.'}
            {store?.persisted && ' The browser has agreed to keep it when space runs low.'}
          </p>
        </div>
      </div>

      {renaming && <PromptDialog title="Rename analysis" label="Name" initial={renaming.name} save="Rename" allowEmpty={renaming.kind !== 'screen'}
        hint={renaming.kind === 'screen' ? undefined : renaming.originalName ? `The page’s own title is “${renaming.originalName}”. Leave empty to use it again.` : 'Leave empty to keep the page’s own title.'}
        onClose={() => setRenaming(null)} onSave={(v) => { const a = renaming; track('library_action', { action: 'rename' }); if (renameAnalysis(a.id, v)) { const now = listAnalyses(project.id).find((x) => x.id === a.id); notify(`Renamed to “${now?.name ?? v.trim()}”`, { tone: 'success' }); } }} />}

      {confirm && (
        <ConfirmDialog onClose={() => setConfirm(null)}
          title={confirm.forever ? `Delete ${nameOf(confirm.ids)} forever?` : `Delete ${nameOf(confirm.ids)}?`}
          confirm={confirm.forever ? 'Delete forever' : 'Delete'}
          onConfirm={() => (confirm.forever ? void purge(confirm.ids) : remove(confirm.ids))}>
          {confirm.forever
            ? <p>The screenshots, measurements, scores and your Design analysis edits are removed from this browser. <strong className="font-semibold text-foreground">This can’t be undone.</strong></p>
            : <p>{confirm.ids.length === 1 ? 'It moves' : 'They move'} to Recently deleted, where you can restore {confirm.ids.length === 1 ? 'it' : 'them'} for {TRASH_DAYS} days. {confirm.ids.length === 1 ? 'Its' : 'Their'} findings stop counting in the Overview, backlog and reports.</p>}
          {confirm.all && !confirm.forever && <p className="text-xs text-muted-foreground">Only the {plural(confirm.ids.length, 'analysis', 'analyses')} shown {filtered ? 'with the current filters ' : ''}on this tab.</p>}
        </ConfirmDialog>
      )}

      {screen && <ScreenshotReview initial={screen} onClose={() => setScreen(null)} flash={(m) => notify(m)} />}
    </div>
  );
}

