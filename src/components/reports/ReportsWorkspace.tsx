// Reports: choose audited pages and flows, then download one shareable HTML report (self-contained,
// prints to PDF), or Markdown and CSV per item.
import { useMemo, useState } from 'react';
import { readIndex, loadCaptures } from '../../audit/pages';
import { inProject, useActiveProject } from '../../project/store';
import { auditPage } from '../../audit/engine';
import { auditReportMarkdown, auditIssuesCsv } from '../../audit/report';
import { readFlows, flowFacts } from '../../flows/store';
import { analyzeFlow } from '../../flows/analyze';
import { flowReportMarkdown } from '../../flows/report';
import { auditSection, flowSection, reportDocument } from '../../reports/html';
import type { Capture } from '../../live/capture';
import { navigate, type Slots } from '../shell/Nav';
import { Btn, PageHeader } from '../ui';
import { PublishedReports } from '../cloud/PublishedReports';
import { PRESETS, weightsFor } from '../../scoring/weights';
import { activeProjectId } from '../../project/store';

const save = (name: string, body: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
const slug = (s: string) => s.replace(/[^\w]+/g, '-').toLowerCase().replace(/^-|-$/g, '').slice(0, 40) || 'report';

/** Builds the HTML report for the chosen pages and flows. */
export async function buildReport(pageIds: string[], flowIds: string[], title: string): Promise<string> {
  const caps = await loadCaptures(pageIds);
  const ws = weightsFor(activeProjectId()), weights = { weights: ws.weights, label: PRESETS.find((p) => p.id === ws.preset)?.label ?? 'Custom' };
  const sections: string[] = [];
  for (const c of caps) sections.push(await auditSection(c, auditPage(c), weights));
  const flows = readFlows().filter((f) => flowIds.includes(f.id));
  if (flows.length) {
    const need = [...new Set(flows.flatMap((f) => f.nodes.map((n) => n.captureId).filter(Boolean) as string[]))];
    const map = new Map((await loadCaptures(need)).map((c) => [c.id, c] as [string, Capture]));
    for (const f of flows) sections.push(flowSection(f, analyzeFlow(f, flowFacts(f, map))));
  }
  return reportDocument(title, sections, `${caps.length} page${caps.length === 1 ? '' : 's'}, ${flows.length} flow${flows.length === 1 ? '' : 's'}`);
}

export function ReportsWorkspace({ flash, slots: _slots }: { flash: (m: string) => void; slots?: Slots }) {
  const project = useActiveProject();
  const pages = useMemo(() => readIndex().filter((p) => inProject(p, project.id)), [project.id]), flows = useMemo(() => readFlows().filter((f) => inProject(f, project.id)), [project.id]);
  const [pp, setPP] = useState<Set<string>>(() => new Set(pages.filter((p) => !p.variant).map((p) => p.captureId)));
  const [ff, setFF] = useState<Set<string>>(() => new Set(flows.map((f) => f.id)));
  const [title, setTitle] = useState('Design & UX audit');
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const run = async (mode: 'html' | 'print') => {
    setBusy(true); setErr('');
    // The print window has to open inside the click.
    const w = mode === 'print' ? window.open('', '_blank') : null;
    try {
      const html = await buildReport([...pp], [...ff], title);
      if (mode === 'html') { save(`${slug(title)}.html`, html, 'text/html'); flash('Report downloaded'); }
      else if (w) { w.document.open(); w.document.write(html); w.document.close(); setTimeout(() => w.print(), 600); }
      else setErr('Your browser blocked the print window. Download the HTML report and print it from there.');
    } catch (e) { setErr((e as Error).message); w?.close(); } finally { setBusy(false); }
  };
  const one = async (id: string, kind: 'md' | 'csv') => { const [c] = await loadCaptures([id]); if (!c) { setErr('That capture isn’t stored in this browser.'); return; } const a = auditPage(c); if (kind === 'md') save(`audit-${slug(a.title)}.md`, auditReportMarkdown(a, c), 'text/markdown'); else save(`audit-${slug(a.title)}-issues.csv`, auditIssuesCsv(a), 'text/csv'); };
  const flowMd = async (id: string) => { const f = flows.find((x) => x.id === id)!; const map = new Map((await loadCaptures(f.nodes.map((n) => n.captureId!).filter(Boolean))).map((c) => [c.id, c] as [string, Capture])); save(`flow-${slug(f.name)}.md`, flowReportMarkdown(f, analyzeFlow(f, flowFacts(f, map))), 'text/markdown'); };
  const box = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => <input type="checkbox" className="h-4 w-4 accent-accent-600" checked={set.has(id)} onChange={(e) => { const n = new Set(set); if (e.target.checked) n.add(id); else n.delete(id); setter(n); }} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto bg-canvas text-[12.5px]">
        <PageHeader title="Reports" description="Share what the audits found: one self-contained HTML report, a living report link for your team, or Markdown and CSV per page." />
        <div className="max-w-3xl space-y-5 p-4 sm:p-6">
          <section aria-label="Shareable report" className="rounded-xl border border-ink-200 bg-surface p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
            <h2 className="text-[14px] font-semibold text-ink-950">Shareable report</h2>
            <p className="mt-0.5 text-ink-600">One HTML file with everything chosen below: scores, a quick-wins roadmap, annotated screenshots, every issue with its evidence and basis, what passed, flows, and the limits of each audit. It works offline, needs nothing else to open, and prints to PDF.</p>
            <label className="mt-3 block text-[12px] font-medium text-ink-600">Title<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-ink-200 bg-surface px-2.5 text-[13px] text-ink-950 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/25" /></label>
            <div className="mt-2 flex flex-wrap gap-2"><Btn variant="primary" disabled={busy || (!pp.size && !ff.size)} onClick={() => void run('html')}>{busy ? 'Building…' : 'Download HTML report'}</Btn><Btn disabled={busy || (!pp.size && !ff.size)} onClick={() => void run('print')}>Print or save as PDF</Btn></div>
            {err && <p role="alert" className="mt-1.5 text-red-700">{err}</p>}
            <PublishedReports pages={[...pp]} flows={[...ff]} title={title} flash={flash} />
          </section>
          <section aria-label="Audited pages">
            <h2 className="text-[13px] font-semibold text-ink-950">Audited pages <span className="font-normal text-ink-500">{pages.length}</span></h2>
            {!pages.length ? <p className="text-ink-600">None yet. <button type="button" className="font-medium text-accent-700 hover:underline" onClick={() => navigate('audit')}>Audit a page</button></p> : (
              <ul className="mt-1.5 divide-y divide-ink-200 rounded-xl border border-ink-200 bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04)]">{pages.map((p) => (
                <li key={p.captureId} className="flex items-center gap-2 px-3 py-2"><label className="flex min-w-0 flex-1 items-center gap-2">{box(pp, setPP, p.captureId)}<span className="truncate font-medium">{p.title}</span><span className="flex-none text-ink-500">{p.source === 'figma' ? 'Figma' : p.pageType}{p.overall !== null ? ` · ${p.overall}` : ''}</span></label><Btn size="xs" onClick={() => void one(p.captureId, 'md')}>Markdown</Btn><Btn size="xs" onClick={() => void one(p.captureId, 'csv')}>CSV</Btn></li>
              ))}</ul>
            )}
          </section>
          <section aria-label="User flows">
            <h2 className="text-[13px] font-semibold text-ink-950">User flows <span className="font-normal text-ink-500">{flows.length}</span></h2>
            {!flows.length ? <p className="text-ink-600">None yet. <button type="button" className="font-medium text-accent-700 hover:underline" onClick={() => navigate('flows')}>Map a flow</button></p> : (
              <ul className="mt-1.5 divide-y divide-ink-200 rounded-xl border border-ink-200 bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04)]">{flows.map((f) => (
                <li key={f.id} className="flex items-center gap-2 px-3 py-2"><label className="flex min-w-0 flex-1 items-center gap-2">{box(ff, setFF, f.id)}<span className="truncate font-medium">{f.name}</span><span className="flex-none text-ink-500">{f.nodes.length} screens</span></label><Btn size="xs" onClick={() => void flowMd(f.id)}>Markdown</Btn></li>
              ))}</ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
