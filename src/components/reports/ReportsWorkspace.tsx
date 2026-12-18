// Reports: choose audited pages and flows, then download one shareable HTML report (self-contained,
// prints to PDF), or Markdown and CSV per item.
import { useMemo, useState } from 'react';
import { readIndex, loadCaptures, isActive } from '../../audit/pages';
import { inProject, useActiveProject } from '../../project/store';
import { auditPage } from '../../audit/engine';
import { auditReportMarkdown, auditIssuesCsv } from '../../audit/report';
import { readFlows, flowFacts } from '../../flows/store';
import { analyzeFlow } from '../../flows/analyze';
import { flowReportMarkdown } from '../../flows/report';
import { auditSection, flowSection, reportDocument } from '../../reports/html';
import { designSection, designReportJson, pageReport, picturesOf, type PageReport } from '../../reports/design';
import { extensionAtLeast } from '../../live/extension';
import type { Capture } from '../../live/capture';
import { navigate, type Slots } from '../shell/Nav';
import { Btn, Modal, PageHeader, WIDTH, cx } from '../ui';
import { PublishedReports } from '../cloud/PublishedReports';
import { PRESETS, weightsFor } from '../../scoring/weights';
import { activeProjectId, listProjects } from '../../project/store';
import { projectSummarySection } from '../../reports/project';
import { collectFindings } from '../../evidence/collect';
import { readDecisions, readExperiments } from '../../decisions/store';
import { readRechecks } from '../../audit/recheck';
import { allTests, readStudies, readPaywallList } from '../../decisions/tests';
import { weightedOverall } from '../../scoring/weights';

const save = (name: string, body: string, type: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([body], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000); };
const slug = (s: string) => s.replace(/[^\w]+/g, '-').toLowerCase().replace(/^-|-$/g, '').slice(0, 40) || 'report';

export interface ReportOptions { design?: boolean; pictures?: boolean; project?: boolean; onProgress?: (t: string) => void }
/** Builds the HTML report for the chosen pages and flows (with the design analysis unless turned off). */
export async function buildReport(pageIds: string[], flowIds: string[], title: string, o: ReportOptions = {}): Promise<string> {
  return (await buildFull(pageIds, flowIds, title, o)).html;
}
export async function buildFull(pageIds: string[], flowIds: string[], title: string, o: ReportOptions = {}): Promise<{ html: string; pages: PageReport[] }> {
  const caps = await loadCaptures(pageIds);
  const ws = weightsFor(activeProjectId()), weights = { weights: ws.weights, label: PRESETS.find((p) => p.id === ws.preset)?.label ?? 'Custom' };
  const sections: string[] = [], pages: PageReport[] = [];
  for (const [i, c] of caps.entries()) {
    o.onProgress?.(`Analysing ${c.title} (${i + 1} of ${caps.length})…`);
    const pr = await pageReport(c, auditPage(c), o.design !== false);
    pages.push(pr);
    const pics = o.design !== false ? await picturesOf(c, pr.design, { capture: !!o.pictures, onProgress: o.onProgress }) : [];
    sections.push(await auditSection(c, pr.audit, weights, o.design !== false ? designSection(pr.design, pr.roadmap, pr.tests, pics) : ''));
  }
  const flows = readFlows().filter((f) => flowIds.includes(f.id));
  if (flows.length) {
    const need = [...new Set(flows.flatMap((f) => f.nodes.map((n) => n.captureId).filter(Boolean) as string[]))];
    const map = new Map((await loadCaptures(need)).map((c) => [c.id, c] as [string, Capture]));
    for (const f of flows) sections.push(flowSection(f, analyzeFlow(f, flowFacts(f, map))));
  }
  if (o.project !== false) {
    // Project report: the summary across pages, decisions with before/after and tests come first; pages and flows are appendices.
    o.onProgress?.('Summarising the project…');
    const pid = activeProjectId(), proj = listProjects().find((x) => x.id === pid);
    const { findings } = await collectFindings(pid);
    const experiments = readExperiments().filter((x) => inProject(x, pid));
    sections.unshift(projectSummarySection({
      name: proj?.name ?? 'Project', goal: proj?.goal, sample: proj?.sample,
      pages: pages.map((r) => ({ id: r.cap.id, title: r.audit.title, overall: weightedOverall(r.audit.dimensions, ws.weights), anchor: `page-${r.cap.id}` })),
      flows: flows.map((f) => ({ name: f.name, anchor: `flow-${f.id}` })),
      findings, decisions: readDecisions().filter((x) => inProject(x, pid)), experiments, rechecks: readRechecks(),
      tests: allTests(pid, experiments, readStudies(), readPaywallList()),
    }));
  }
  return { html: reportDocument(title, sections, `${caps.length} page${caps.length === 1 ? '' : 's'}, ${flows.length} flow${flows.length === 1 ? '' : 's'}`), pages };
}

export function ReportsWorkspace({ flash, slots: _slots }: { flash: (m: string) => void; slots?: Slots }) {
  const project = useActiveProject();
  const pages = useMemo(() => readIndex().filter((p) => inProject(p, project.id) && isActive(p)), [project.id]), flows = useMemo(() => readFlows().filter((f) => inProject(f, project.id)), [project.id]);
  const [pp, setPP] = useState<Set<string>>(() => new Set(pages.filter((p) => !p.variant).map((p) => p.captureId)));
  const [ff, setFF] = useState<Set<string>>(() => new Set(flows.map((f) => f.id)));
  const [title, setTitle] = useState(() => `${project.name.replace(/^Sample: /, '')}: project report`);
  const [withProject, setWithProject] = useState(true);
  // The last built report, so Download after Preview doesn't build it again.
  const [built, setBuilt] = useState<{ key: string; html: string; pages: PageReport[] } | null>(null);
  const [preview, setPreview] = useState(false), [previewMs, setPreviewMs] = useState(0);
  const [busy, setBusy] = useState(false), [err, setErr] = useState(''), [progress, setProgress] = useState('');
  const [design, setDesign] = useState(true), [pictures, setPictures] = useState(false);
  const canPicture = extensionAtLeast(2, 8);
  const key = JSON.stringify([[...pp], [...ff], title, design, pictures && canPicture, withProject]);
  const run = async (mode: 'html' | 'print' | 'json' | 'preview') => {
    setBusy(true); setErr('');
    // The print window has to open inside the click.
    const w = mode === 'print' ? window.open('', '_blank') : null;
    try {
      const t0 = performance.now();
      const fresh = built?.key === key && mode !== 'json' ? built : { key, ...(await buildFull([...pp], [...ff], title, { design, project: withProject, pictures: pictures && canPicture && mode !== 'json', onProgress: setProgress })) };
      setBuilt(fresh);
      const { html, pages: built_ } = fresh; const builtPages = built_;
      if (mode === 'preview') { setPreview(true); setPreviewMs(Math.round(performance.now() - t0)); return; }
      if (mode === 'json') { save(`${slug(title)}.json`, await designReportJson(title, builtPages), 'application/json'); flash('Report data downloaded'); }
      else if (mode === 'html') { save(`${slug(title)}.html`, html, 'text/html'); flash('Report downloaded'); }
      else if (w) { w.document.open(); w.document.write(html); w.document.close(); setTimeout(() => w.print(), 600); }
      else setErr('Your browser blocked the print window. Download the HTML report and print it from there.');
    } catch (e) { setErr((e as Error).message); w?.close(); } finally { setBusy(false); setProgress(''); }
  };
  const one = async (id: string, kind: 'md' | 'csv') => { const [c] = await loadCaptures([id]); if (!c) { setErr('That capture isn’t stored in this browser.'); return; } const a = auditPage(c); if (kind === 'md') save(`audit-${slug(a.title)}.md`, auditReportMarkdown(a, c), 'text/markdown'); else save(`audit-${slug(a.title)}-issues.csv`, auditIssuesCsv(a), 'text/csv'); };
  const flowMd = async (id: string) => { const f = flows.find((x) => x.id === id)!; const map = new Map((await loadCaptures(f.nodes.map((n) => n.captureId!).filter(Boolean))).map((c) => [c.id, c] as [string, Capture])); save(`flow-${slug(f.name)}.md`, flowReportMarkdown(f, analyzeFlow(f, flowFacts(f, map))), 'text/markdown'); };
  const box = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => <input type="checkbox" className="h-4 w-4 accent-primary" checked={set.has(id)} onChange={(e) => { const n = new Set(set); if (e.target.checked) n.add(id); else n.delete(id); setter(n); }} />;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto bg-background text-sm">
        <PageHeader title="Reports" description="One project report: a summary across pages, what was decided with its before/after, the tests, then each page and flow. Preview it, download it as one HTML file, print it to PDF or share a link." />
        <div className={cx(WIDTH.reading, 'space-y-5 p-4 sm:p-6 lg:p-8')}>
          <section aria-label="Project report" className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <h2 className="text-base font-semibold text-foreground">Project report</h2>
            <p className="mt-0.5 text-subtle-foreground">One HTML file with everything chosen below: scores, annotated screenshots, every issue with its evidence and basis, the design analysis (hierarchy, composition, typography, colour, components, element intent, proposals), a roadmap by effort and impact, a testing plan, flows, and the limits of each audit. It works offline, needs nothing else to open, and prints to PDF. The same content is available as JSON.</p>
            <label className="mt-3 block text-xs font-medium text-subtle-foreground">Title<input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 h-9 w-full rounded-md border border-border bg-card px-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/25" /></label>
            <fieldset className="mt-3 space-y-1.5">
              <legend className="text-xs font-medium text-subtle-foreground">Include</legend>
              <label className="flex min-h-7 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={withProject} onChange={(e) => setWithProject(e.target.checked)} /><span>Project summary, decisions and tests, first<br /><span className="text-xs text-muted-foreground">One summary across the pages, each decision with its measured before/after (re-checks, test results), and every test. The pages and flows follow as appendices.</span></span></label>
              <label className="flex min-h-7 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={design} onChange={(e) => setDesign(e.target.checked)} /><span>Design analysis, roadmap and testing plan<br /><span className="text-xs text-muted-foreground">Runs the design analyses on each page’s copy (a few seconds per page).</span></span></label>
              <label className="flex min-h-7 items-start gap-2"><input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={pictures && canPicture} disabled={!design || !canPicture} onChange={(e) => setPictures(e.target.checked)} /><span>Original and proposed pictures<br /><span className="text-xs text-muted-foreground">{canPicture ? 'Captures each page again with the proposals applied, at its widest size (about 15 s per page). Captured canvas edits are always included.' : 'Needs the Reader extension 2.8 or later in this browser. Captured canvas edits are still included.'}</span></span></label>
            </fieldset>
            <div className="mt-2 flex flex-wrap gap-2"><Btn variant="primary" disabled={busy || (!pp.size && !ff.size)} onClick={() => void run('preview')}>{busy ? 'Building…' : 'Preview report'}</Btn><Btn disabled={busy || (!pp.size && !ff.size)} onClick={() => void run('html')}>Download HTML</Btn><Btn disabled={busy || (!pp.size && !ff.size)} onClick={() => void run('print')}>Print or save as PDF</Btn><Btn variant="ghost" disabled={busy || !pp.size} onClick={() => void run('json')}>Download JSON</Btn></div>
            {busy && progress && <p role="status" className="mt-1.5 text-xs text-subtle-foreground">{progress}</p>}
            {err && <p role="alert" className="mt-1.5 text-destructive-text">{err}</p>}
            <PublishedReports pages={[...pp]} flows={[...ff]} title={title} flash={flash} />
            {preview && built && (
              <Modal size="full" title={`Preview: ${title}`} onClose={() => setPreview(false)} footer={<><span className="mr-auto text-xs text-muted-foreground">Built in {(previewMs / 1000).toFixed(1)} s · what you download is exactly this</span><Btn onClick={() => void run('print')}>Print or save as PDF</Btn><Btn variant="primary" onClick={() => { save(`${slug(title)}.html`, built.html, 'text/html'); flash('Report downloaded'); }}>Download HTML</Btn></>}>
                <iframe title={`Report preview: ${title}`} srcDoc={built.html} sandbox="allow-same-origin" className="h-[70vh] w-full rounded-md border border-border bg-white" />
              </Modal>
            )}
          </section>
          <section aria-label="Audited pages">
            <h2 className="text-sm font-semibold text-foreground">Audited pages <span className="font-normal text-muted-foreground">{pages.length}</span></h2>
            {!pages.length ? <p className="text-subtle-foreground">None yet. <button type="button" className="font-medium text-primary-text hover:underline" onClick={() => navigate('audit')}>Audit a page</button></p> : (
              <ul className="mt-1.5 divide-y divide-border rounded-xl border border-border bg-card shadow-xs">{pages.map((p) => (
                <li key={p.captureId} className="flex items-center gap-2 px-3 py-2"><label className="flex min-w-0 flex-1 items-center gap-2">{box(pp, setPP, p.captureId)}<span className="truncate font-medium">{p.title}</span><span className="flex-none text-muted-foreground">{p.source === 'figma' ? 'Figma' : p.pageType}{p.overall !== null ? ` · ${p.overall}` : ''}</span></label><Btn size="xs" onClick={() => void one(p.captureId, 'md')}>Markdown</Btn><Btn size="xs" onClick={() => void one(p.captureId, 'csv')}>CSV</Btn></li>
              ))}</ul>
            )}
          </section>
          <section aria-label="User flows">
            <h2 className="text-sm font-semibold text-foreground">User flows <span className="font-normal text-muted-foreground">{flows.length}</span></h2>
            {!flows.length ? <p className="text-subtle-foreground">None yet. <button type="button" className="font-medium text-primary-text hover:underline" onClick={() => navigate('flows')}>Map a flow</button></p> : (
              <ul className="mt-1.5 divide-y divide-border rounded-xl border border-border bg-card shadow-xs">{flows.map((f) => (
                <li key={f.id} className="flex items-center gap-2 px-3 py-2"><label className="flex min-w-0 flex-1 items-center gap-2">{box(ff, setFF, f.id)}<span className="truncate font-medium">{f.name}</span><span className="flex-none text-muted-foreground">{f.nodes.length} screens</span></label><Btn size="xs" onClick={() => void flowMd(f.id)}>Markdown</Btn></li>
              ))}</ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
