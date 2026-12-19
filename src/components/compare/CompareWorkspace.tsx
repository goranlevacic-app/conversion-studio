// Compare: one analysis against another (the same page before a change, another of your pages, or a
// competitor's reference page). Same checks on both sides, so the differences are in the pages.
import { useEffect, useMemo, useState } from 'react';
import { useActiveProject, inProject } from '../../project/store';
import { readIndex, loadCaptures, previousOf, AUDIT_INDEX_EVENT, requestAuditOpen, type PageRef } from '../../audit/pages';
import { auditPage, type Issue, type PageAudit } from '../../audit/engine';
import { compareAudits, changeSince } from '../../audit/compare';
import { takeCompare } from '../../audit/library';
import { useWeights } from '../../scoring/weights';
import { thumbnail } from '../../cloud/kinds';
import { navigate } from '../shell/Nav';
import { writeRoute } from '../../lib/route';
import { Btn, Card, EmptyState, PageHeader, StatStrip, Stat, cx, controlCls, scoreToneCls, scoreFillCls, WIDTH, BasisChip } from '../ui';

const SEV_DOT = { critical: 'bg-danger-600', major: 'bg-orange-600', minor: 'bg-warning-500', info: 'bg-info-600' } as const;
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const nameOf = (p: PageRef) => `${p.title}${p.reference ? ' (reference)' : ''} · ${day(p.capturedAt)}`;

function useAudit(id: string) {
  const [v, setV] = useState<{ audit: PageAudit; thumb: string | null } | null | 'missing'>(null);
  useEffect(() => {
    let stop = false; setV(null);
    if (!id) return;
    void loadCaptures([id]).then(async ([c]) => {
      if (stop) return;
      if (!c) { setV('missing'); return; }
      const audit = auditPage(c);
      const thumb = (await thumbnail(c, 480).catch(() => null)) ?? null;
      if (!stop) setV({ audit, thumb });
    }, () => { if (!stop) setV('missing'); });
    return () => { stop = true; };
  }, [id]);
  return v;
}

function IssueRows({ items, empty }: { items: Issue[]; empty: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  return (
    <ul className="space-y-1.5">
      {items.slice(0, 12).map((i) => (
        <li key={i.id} className="flex items-start gap-2 text-sm">
          <span aria-hidden className={cx('mt-1.5 h-1.5 w-1.5 flex-none rounded-full', SEV_DOT[i.severity])} />
          <span className="min-w-0 flex-1"><span className="sr-only">{i.severity}: </span><span className="text-foreground">{i.title}</span></span>
          <BasisChip basis={i.measured ? 'measured' : 'judged'} className="flex-none" />
        </li>
      ))}
      {items.length > 12 && <li className="text-xs text-muted-foreground">and {items.length - 12} more</li>}
    </ul>
  );
}

export function CompareWorkspace({ onAnalyze }: { onAnalyze: (k: 'live' | 'figma') => void }) {
  const project = useActiveProject();
  const { weights } = useWeights(project.id);
  const [rev, setRev] = useState(0);
  useEffect(() => { const on = () => setRev((n) => n + 1); window.addEventListener(AUDIT_INDEX_EVENT, on); return () => window.removeEventListener(AUDIT_INDEX_EVENT, on); }, []);
  const all = useMemo(() => readIndex(), [rev]);
  const pages = useMemo(() => all.filter((p) => inProject(p, project.id) && !p.archived && !p.variant).sort((a, b) => b.capturedAt.localeCompare(a.capturedAt)), [all, project.id]);
  const own = pages.filter((p) => !p.reference);

  // Left: what was asked for, else the newest of your pages. Right: its earlier capture, else a reference page, else another page.
  const pickB = (aId: string) => {
    const a = pages.find((p) => p.captureId === aId);
    const prev = a ? previousOf(a, all) : null;
    return (prev && !prev.archived ? prev.captureId : null) ?? pages.find((p) => p.reference && p.captureId !== aId)?.captureId ?? pages.find((p) => p.captureId !== aId)?.captureId ?? '';
  };
  const [aId, setAId] = useState(() => { const want = takeCompare(); return want && pages.some((p) => p.captureId === want) ? want : own[0]?.captureId ?? pages[0]?.captureId ?? ''; });
  const [bId, setBId] = useState(() => pickB(aId));
  const a = useAudit(aId), b = useAudit(bId);
  const refA = pages.find((p) => p.captureId === aId), refB = pages.find((p) => p.captureId === bId);
  const prevA = refA ? previousOf(refA, all) : null;
  const relation: 'before' | 'reference' | 'other' = refA && refB && prevA?.captureId === refB.captureId ? 'before' : refB?.reference ? 'reference' : 'other';
  const cmp = a && b && a !== 'missing' && b !== 'missing' ? compareAudits(a.audit, b.audit, weights) : null;

  if (pages.length < 2) return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Compare" description="Two analyses side by side: a page before and after a change, or yours against a competitor’s." />
      <div className={cx(WIDTH.working, 'p-4 sm:p-6 lg:p-8')}>
        <EmptyState title="Two analyses are needed" body="Analyze the page again after a change, or capture a competitor’s page and mark it as a reference page (Page audits → Analysis → Mark as a reference page)." actions={<Btn variant="primary" onClick={() => onAnalyze('live')}>Analyze a page</Btn>} />
      </div>
    </div>
  );

  const label = relation === 'before' ? ['Now', 'Before'] : relation === 'reference' ? ['Yours', 'Reference'] : ['This', 'Against'];
  const sel = (id: string, v: string, on: (v: string) => void, text: string) => (
    <div className="min-w-0 flex-1 space-y-1">
      <label htmlFor={id} className="block text-xs font-medium text-subtle-foreground">{text}</label>
      <select id={id} value={v} onChange={(e) => on(e.target.value)} className={cx(controlCls, 'h-9')}>
        {pages.map((p) => <option key={p.captureId} value={p.captureId}>{nameOf(p)}</option>)}
      </select>
    </div>
  );
  const open = (id: string) => { requestAuditOpen(id); writeRoute({ mode: 'audit', id, params: {} }, true); navigate('audit'); };
  const ov = cmp?.overall;
  const verdict = !cmp || ov!.a === null || ov!.b === null ? null
    : relation === 'before' ? `${refA!.title} ${ov!.diff! > 0 ? `gained ${ov!.diff} points` : ov!.diff! < 0 ? `lost ${-ov!.diff!} points` : 'kept the same score'} since ${day(refB!.capturedAt)}: ${cmp.onlyB.length} problem${cmp.onlyB.length === 1 ? '' : 's'} fixed, ${cmp.onlyA.length} new.`
    : `${refA!.title} scores ${ov!.a}, ${ov!.diff! === 0 ? 'the same as' : `${Math.abs(ov!.diff!)} point${Math.abs(ov!.diff!) === 1 ? '' : 's'} ${ov!.diff! > 0 ? 'above' : 'below'}`} ${refB!.title} (${ov!.b}).`;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader title="Compare" description="The same checks on both sides, so a difference is in the pages, not in the method." />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(WIDTH.working, 'space-y-5 p-4 sm:p-6 lg:p-8')}>
          <div className="flex flex-wrap items-end gap-3">
            {sel('cmp-a', aId, (v) => { setAId(v); setBId(pickB(v)); }, 'This analysis')}
            <span aria-hidden className="pb-2 text-sm text-muted-foreground">against</span>
            {sel('cmp-b', bId, setBId, 'Against')}
          </div>
          <p className="text-xs text-muted-foreground">
            {prevA && prevA.captureId !== bId && <><button type="button" className="font-medium text-primary-text underline" onClick={() => setBId(prevA.captureId)}>Against its earlier capture ({day(prevA.capturedAt)})</button> · </>}
            {pages.some((p) => p.reference) ? 'Reference pages are marked in the list.' : 'Tip: capture a competitor’s page and mark it as a reference page to compare against it.'}
          </p>

          {aId === bId ? <p role="alert" className="text-sm text-warning-text">Choose two different analyses.</p>
            : (a === 'missing' || b === 'missing') ? <p role="alert" className="text-sm text-destructive-text">One of these analyses has no stored capture in this browser, so it can’t be audited again here.</p>
            : !cmp ? <p role="status" className="text-sm text-muted-foreground">Auditing both…</p>
            : (
              <>
                {verdict && <p className="text-base font-medium text-foreground">{verdict}</p>}
                <div className="grid gap-4 sm:grid-cols-2">
                  {[{ r: refA!, v: a as { thumb: string | null }, l: label[0] }, { r: refB!, v: b as { thumb: string | null }, l: label[1] }].map(({ r, v, l }) => (
                    <figure key={r.captureId} className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
                      <div className="aspect-[16/10] overflow-hidden bg-muted">{v.thumb ? <img src={v.thumb} alt={`First screen of ${r.title}`} className="h-full w-full object-cover object-top" /> : null}</div>
                      <figcaption className="flex items-center justify-between gap-2 px-4 py-2.5 text-sm">
                        <span className="min-w-0"><span className="block text-xs text-muted-foreground">{l}</span><span className="block truncate font-medium text-foreground">{r.title}</span></span>
                        <Btn size="sm" variant="ghost" onClick={() => open(r.captureId)}>Open</Btn>
                      </figcaption>
                    </figure>
                  ))}
                </div>
                <StatStrip className="grid-cols-3">
                  <Stat flat label={label[0]} value={<span className={scoreToneCls(ov!.a)}>{ov!.a ?? '–'}</span>} sub="overall score" />
                  <Stat flat label={label[1]} value={<span className={scoreToneCls(ov!.b)}>{ov!.b ?? '–'}</span>} sub="overall score" />
                  <Stat flat label="Difference" value={ov!.diff === null ? '–' : `${ov!.diff > 0 ? '+' : ov!.diff < 0 ? '−' : ''}${Math.abs(ov!.diff)}`} tone={ov!.diff === null || ov!.diff === 0 ? undefined : ov!.diff > 0 ? 'good' : 'bad'} sub={relation === 'before' && refB ? changeSince(ov!.a, ov!.b, refB.capturedAt) ?? '' : 'points, same weights'} />
                </StatStrip>

                <Card title="By area" description="Each of the twelve areas scored the same way on both sides. Bars run from 0 to 100." bodyClass="px-0 pb-2">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Scores by area</caption>
                    <thead className="text-left text-xs text-subtle-foreground"><tr><th scope="col" className="px-5 py-2 font-medium">Area</th><th scope="col" className="w-24 px-2 py-2 text-right font-medium">{label[0]}</th><th scope="col" className="w-24 px-2 py-2 text-right font-medium">{label[1]}</th><th scope="col" className="w-24 px-5 py-2 text-right font-medium">Difference</th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {cmp.dims.filter((d) => d.a !== null || d.b !== null).sort((x, y) => (x.diff ?? 0) - (y.diff ?? 0)).map((d) => (
                        <tr key={d.id}>
                          <th scope="row" className="px-5 py-2 text-left font-normal text-foreground">{d.label}
                            <span aria-hidden className="mt-1 flex gap-1"><span className="h-1 overflow-hidden rounded-full bg-muted" style={{ width: '50%' }}><span className={cx('block h-full rounded-full', scoreFillCls(d.a))} style={{ width: `${d.a ?? 0}%` }} /></span><span className="h-1 overflow-hidden rounded-full bg-muted" style={{ width: '50%' }}><span className="block h-full rounded-full bg-border-strong" style={{ width: `${d.b ?? 0}%` }} /></span></span>
                          </th>
                          <td className={cx('px-2 py-2 text-right tabular-nums', scoreToneCls(d.a))}>{d.a ?? '–'}</td>
                          <td className="px-2 py-2 text-right tabular-nums text-subtle-foreground">{d.b ?? '–'}</td>
                          <td className={cx('px-5 py-2 text-right font-medium tabular-nums', d.diff === null || d.diff === 0 ? 'text-muted-foreground' : d.diff > 0 ? 'text-success-text' : 'text-destructive-text')}>{d.diff === null ? '–' : `${d.diff > 0 ? '+' : d.diff < 0 ? '−' : ''}${Math.abs(d.diff)}`}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>

                <div className="grid gap-4 lg:grid-cols-3">
                  <Card title={relation === 'before' ? 'New since before' : `Only on ${label[0].toLowerCase()}`} description={relation === 'before' ? 'Found now, not before' : 'Where this page is behind'}><IssueRows items={cmp.onlyA} empty="Nothing found here that the other side doesn’t also have." /></Card>
                  <Card title={relation === 'before' ? 'Fixed since before' : `Only on ${label[1].toLowerCase()}`} description={relation === 'before' ? 'Found before, gone now' : 'Where this page is ahead'}><IssueRows items={cmp.onlyB} empty="Nothing." /></Card>
                  <Card title="On both" description="The same check found a problem on both sides"><IssueRows items={cmp.both.map((x) => x.a)} empty="No shared problems." /></Card>
                </div>
                <p className="text-xs text-muted-foreground">Scores use this project’s weights. A page with fewer checks that apply (a short page, a Figma frame) can score differently for that reason alone; the “By area” rows show where. Lower-confidence checks and notes are left out of the lists.</p>
              </>
            )}
        </div>
      </div>
    </div>
  );
}
