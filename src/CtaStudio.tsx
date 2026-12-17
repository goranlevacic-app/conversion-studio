import { useEffect, useMemo, useRef, useState } from 'react';
import type { CTAConfig, Weights } from './engine/types';
import { clone, mergeCTA, uid, type DeepPartial } from './engine/defaults';
import { BUILT_IN_PRESETS, fromPreset, type Preset } from './engine/presets';
import { evaluate } from './engine/scoring';
import { THEMES } from './scenarios/scenarios';
import { ShareDialog } from './components/ShareDialog';
import { makeShareLink } from './lib/share';
import { inProject, stamp, useActiveProject } from './project/store';
import { useOnSynced } from './cloud/onSynced';
import { loadProjects, saveProjects, loadActiveId, saveActiveId, newProject, loadPresets, savePresets, validateProject, type Project } from './lib/storage';
import { ConfigPanel } from './components/ConfigPanel';
import { AnalysisPanel } from './components/AnalysisPanel';
import { Simulator, useDefaultSim } from './components/Simulator';
import { PreviewToolbar, StatesGallery, CompareView } from './components/Workspace';
import { Experiment } from './components/Experiment';
import { Generator } from './components/Generator';
import { ExportPanel, download } from './components/ExportPanel';
import { BehaviorWorkspace } from './components/behavior/BehaviorWorkspace';
import { Btn, Icon, I, Modal, Tabs, Segmented, Toggle, Menu, cx, Toaster } from './components/ui';
import { GuidedFlow } from './components/guided/GuidedFlow';
import { bestTextOn, contrast } from './engine/color';
import { persist } from './lib/persist';
import { TopBarSlot, type Slots } from './components/shell/Nav';

type WTab = 'preview' | 'states' | 'compare' | 'experiment' | 'behavior' | 'generate' | 'export';

function useProjects() {
  // CTA projects live inside the active workspace project (project/store.ts).
  const ws = useActiveProject();
  const [all, setProjects] = useState<Project[]>(() => { const p = loadProjects(); return p.length ? p : [newProject('My first CTA project')]; });
  const [activeId, setActiveId] = useState<string>(() => { const id = loadActiveId(); return id && loadProjects().some((p) => p.id === id) ? id : all[0].id; });
  useEffect(() => { const t = setTimeout(() => saveProjects(all), 250); return () => clearTimeout(t); }, [all]);
  useEffect(() => { saveActiveId(activeId); }, [activeId]);
  useOnSynced('cta', () => setProjects(loadProjects()));
  const projects = all.filter((p) => inProject(p, ws.id));
  useEffect(() => {
    if (!projects.length) { const p = stamp(newProject('My first CTA project'), ws.id); setProjects((ps) => [...ps, p]); setActiveId(p.id); }
    else if (!projects.some((p) => p.id === activeId)) setActiveId(projects[0].id);
  }, [ws.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const project = projects.find((p) => p.id === activeId) ?? projects[0] ?? all[0];
  return { projects, setProjects, project, activeId, setActiveId, wsId: ws.id };
}

export function CtaStudio({ flash: shellFlash, incoming, slots }: { flash?: (m: string) => void; incoming?: { design: unknown; nonce: number } | null; slots?: Slots } = {}) {
  const { projects, setProjects, project, setActiveId, wsId } = useProjects();
  const [past, setPast] = useState<Project[]>([]);
  const [future, setFuture] = useState<Project[]>([]);
  const last = useRef<{ key: string; t: number }>({ key: '', t: 0 });
  const [tab, setTab] = useState<WTab>('preview');
  const [mode, setModeState] = useState<'guided' | 'full'>(() => { try { return (localStorage.getItem('cta-lab/mode/v1') as 'guided' | 'full') || 'guided'; } catch { return 'guided'; } });
  const setMode = (m: 'guided' | 'full') => { setModeState(m); persist('cta-lab/mode/v1', m); };
  const [mobilePane, setMobilePane] = useState<'config' | 'work' | 'analysis'>('work');
  const [advanced, setAdvanced] = useState(false);
  const [sim, setSim] = useDefaultSim();
  const [userPresets, setUserPresets] = useState<Preset[]>(loadPresets);
  const [modal, setModal] = useState<null | 'rename' | 'delete' | 'preset' | 'import' | 'about' | 'share'>(null);
  const [draftName, setDraftName] = useState('');
  const [importErr, setImportErr] = useState('');
  const [customImage, setCustomImage] = useState<string | null>(null);
  const [customPos, setCustomPos] = useState({ x: 50, y: 60 });
  const [toast, setToast] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const active = project.variants.find((v) => v.id === project.activeId) ?? project.variants[0];
  const flash = (m: string) => { if (shellFlash) { shellFlash(m); return; } setToast(m); window.setTimeout(() => setToast(''), 2200); };

  /** Commit a new project state into history. Rapid edits with the same key coalesce into one undo step. */
  const commit = (next: Project, key = String(Math.random())) => {
    const now = Date.now();
    const coalesce = last.current.key === key && now - last.current.t < 700;
    last.current = { key, t: now };
    const cur = projects.find((p) => p.id === next.id);
    if (cur && !coalesce) { setPast((h) => [...h.slice(-80), cur]); setFuture([]); }
    setProjects((ps) => ps.map((p) => (p.id === next.id ? { ...next, updatedAt: now } : p)));
  };

  const updateActive = (patch: DeepPartial<CTAConfig>) => {
    const key = 'edit:' + JSON.stringify(Object.keys(patch)) + JSON.stringify(Object.keys((Object.values(patch)[0] as object) || {}));
    commit({ ...project, variants: project.variants.map((v) => (v.id === active.id ? mergeCTA(v, patch) : v)) }, key);
  };
  const replaceActive = (c: CTAConfig, label: string) => { commit({ ...project, variants: project.variants.map((v) => (v.id === active.id ? { ...c, id: active.id, name: active.name } : v)) }); flash(label); };
  const addVariants = (vs: CTAConfig[]) => {
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    const added = vs.map((v, i) => ({ ...clone(v), id: v.id && !project.variants.some((x) => x.id === v.id) ? v.id : uid(), name: v.name && v.name !== 'Generated' && !project.variants.some((x) => x.name === v.name) ? v.name : `Variant ${letters[project.variants.length + i] ?? project.variants.length + i + 1}` }));
    commit({ ...project, variants: [...project.variants, ...added], activeId: added[0].id });
    flash(`Added ${added.length} variant${added.length > 1 ? 's' : ''}`);
  };
  const undo = () => {
    const prev = past[past.length - 1];
    if (!prev) return;
    const cur = projects.find((p) => p.id === prev.id);
    setPast(past.slice(0, -1));
    if (cur) setFuture([cur, ...future]);
    setProjects((ps) => ps.map((p) => (p.id === prev.id ? prev : p)));
    last.current = { key: '', t: 0 };
  };
  const redo = () => {
    const nxt = future[0];
    if (!nxt) return;
    const cur = projects.find((p) => p.id === nxt.id);
    setFuture(future.slice(1));
    if (cur) setPast([...past, cur]);
    setProjects((ps) => ps.map((p) => (p.id === nxt.id ? nxt : p)));
    last.current = { key: '', t: 0 };
  };

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const switchProject = (id: string) => { setActiveId(id); setPast([]); setFuture([]); };
  const createProject = () => { const p = stamp(newProject(`Project ${projects.length + 1}`), wsId); setProjects((ps) => [...ps, p]); switchProject(p.id); flash('New project created'); };
  const duplicateProject = () => { const p: Project = { ...clone(project), id: uid(), name: `${project.name} (copy)`, projectId: wsId }; setProjects((ps) => [...ps, p]); switchProject(p.id); flash('Project duplicated'); };
  const deleteProject = () => { try { localStorage.removeItem(`cta-lab/behavior/v1/${project.id}`); } catch { /* ignore */ } const rest = projects.filter((p) => p.id !== project.id); const fresh = rest.length ? null : stamp(newProject(), wsId); setProjects((ps) => [...ps.filter((p) => p.id !== project.id), ...(fresh ? [fresh] : [])]); switchProject((rest[0] ?? fresh!).id); setModal(null); flash('Project deleted'); };
  const importProject = (text: string) => {
    try {
      const data = JSON.parse(text);
      if (validateProject(data)) { const p = { ...data, id: uid(), name: data.name + ' (imported)', projectId: wsId }; setProjects((ps) => [...ps, p]); switchProject(p.id); setModal(null); flash('Project imported'); return; }
      if (data && data.visual && data.copy && data.context) { addVariants([{ ...data, id: uid() }]); setModal(null); return; }
      setImportErr('Not a CTA Lab project or configuration file.');
    } catch { setImportErr('Invalid JSON.'); }
  };

  const [auditNote, setAuditNote] = useState('');
  useEffect(() => {
    if (!incoming) return;
    const d = incoming.design as Project & { fromAudit?: string };
    if (validateProject(d) && d.fromAudit) { const { fromAudit, ...rest } = d; const p = { ...rest, id: uid(), projectId: wsId }; setProjects((ps) => [...ps, p]); switchProject(p.id); setAuditNote(fromAudit); flash('Opened the button from the audit'); }
    else if (validateProject(d)) { const p = { ...d, id: uid(), name: `${d.name} (shared)`, projectId: wsId }; setProjects((ps) => [...ps, p]); switchProject(p.id); flash('Opened a copy of the shared project'); }
    else flash('That link doesn’t contain a valid CTA project');
  }, [incoming?.nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyPreset = (p: Preset) => { const c = fromPreset(p); replaceActive({ ...c, id: active.id, name: active.name }, `Preset “${p.name}” applied`); };
  const saveAsPreset = () => {
    const name = draftName.trim() || `${active.copy.label} preset`;
    const { id: _id, name: _n, ...rest } = clone(active);
    void _id; void _n;
    const p: Preset = { id: uid(), name, description: `${active.context.purpose} · ${active.context.placement}`, patch: rest as DeepPartial<CTAConfig> };
    const next = [...userPresets, p]; setUserPresets(next); savePresets(next); setModal(null); flash('Saved to component library');
  };
  const onTheme = (t: 'light' | 'dark') => {
    const bg = THEMES[t].page;
    const v = active.visual;
    const patch: DeepPartial<CTAConfig> = { visual: { surfaceBg: bg } };
    if (v.variant !== 'solid' && contrast(v.fg, bg) < 3) (patch.visual as any).fg = t === 'dark' ? '#ffffff' : bestTextOn(bg) === '#ffffff' ? v.bg : '#1a1d24';
    updateActive(patch);
  };

  const scoreBadge = useMemo(() => project.variants.map((v) => evaluate(v, project.weights).overall), [project.variants, project.weights]);
  const setWeights = (w: Weights) => commit({ ...project, weights: w }, 'weights');

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* Top bar: kept deliberately small */}
      <TopBarSlot slots={slots} left={<><Menu label={<span className="font-semibold max-w-[110px] sm:max-w-[200px] truncate">{project.name}</span>} items={[
          ...projects.filter((p) => p.id !== project.id).map((p) => ({ label: `Open “${p.name}”`, onSelect: () => switchProject(p.id) })),
          ...(projects.length > 1 ? ['sep' as const] : []),
          { label: 'New project', onSelect: createProject },
          { label: 'Rename…', onSelect: () => { setDraftName(project.name); setModal('rename'); } },
          { label: 'Duplicate', onSelect: duplicateProject },
          'sep',
          { label: 'Save to file', hint: 'Back up or move to another device', onSelect: async () => flash(await download(`${project.name.replace(/\W+/g, '-').toLowerCase()}.ctalab.json`, JSON.stringify(project, null, 2), 'application/json')) },
          { label: 'Open from file…', onSelect: () => { setImportErr(''); setModal('import'); } },
          { label: 'Share link…', hint: 'Anyone with the link gets a copy', onSelect: () => setModal('share') },
          'sep',
          { label: 'How the CTA studio works', onSelect: () => setModal('about') },
          'sep',
          { label: 'Delete project…', danger: true, onSelect: () => setModal('delete') },
        ]} /><div className="flex items-center gap-0.5 max-sm:hidden">
          <Btn size="sm" variant="ghost" onClick={undo} disabled={!past.length} aria-label="Undo" title="Undo (Ctrl/⌘ Z)"><Icon d={I.undo} size={15} /></Btn>
          <Btn size="sm" variant="ghost" onClick={redo} disabled={!future.length} aria-label="Redo" title="Redo (Ctrl/⌘ Shift Z)"><Icon d={I.redo} size={15} /></Btn>
        </div></>} right={<><Segmented label="Mode" value={mode} onChange={setMode} options={[{ value: 'guided', label: 'Guided', title: 'Step-by-step, essentials only' }, { value: 'full', label: <>Full{' '}<span className="max-sm:hidden">workspace</span></>, title: 'Every setting and tool' }]} />
          <span className="max-md:hidden"><Btn size="sm" variant="ghost" onClick={() => setModal('about')}>How it works</Btn></span></>} />
      {auditNote && <div role="note" className="flex items-start gap-2 border-b border-info-200 bg-info-50 px-3 py-1.5 text-xs text-info-text"><span className="flex-1">{auditNote}</span><button type="button" className="font-medium underline" onClick={() => setAuditNote('')}>Dismiss</button></div>}

      {mode === 'guided' ? (
        <GuidedFlow project={project} active={active} weights={project.weights} update={updateActive} replace={replaceActive} addVariants={addVariants}
          select={(id) => commit({ ...project, activeId: id }, 'select')} setPlan={(p) => commit({ ...project, plan: { ...project.plan, ...p } }, 'plan:' + Object.keys(p)[0])}
          setResults={(results) => commit({ ...project, results }, 'results')} onFullMode={() => setMode('full')} />
      ) : (<>
      {/* Variant bar */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border bg-card px-3 py-1">
        <span className="mr-1 text-2xs font-medium text-muted-foreground">Versions</span>
        {project.variants.map((v, i) => (
          <button key={v.id} type="button" aria-pressed={v.id === active.id} onClick={() => commit({ ...project, activeId: v.id }, 'select')}
            className={cx('flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', v.id === active.id ? 'bg-ink-900 text-ink-50' : 'text-subtle-foreground hover:bg-hover')}>
            {v.name}<span className={cx('rounded px-1 text-2xs font-bold tabular-nums', v.id === active.id ? 'bg-card-2/20' : 'bg-muted')}>{scoreBadge[i]}</span>
          </button>
        ))}
        <Menu label="Version" buttonClass="inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium text-subtle-foreground hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" items={[
          { label: 'Duplicate as new version', onSelect: () => addVariants([{ ...clone(active), name: '' }]) },
          { label: 'Rename…', onSelect: () => { setDraftName(active.name); setModal('rename'); } },
          ...(project.variants.length > 1 ? [{ label: 'Remove this version', danger: true, onSelect: () => { const rest = project.variants.filter((v) => v.id !== active.id); commit({ ...project, variants: rest, activeId: rest[0].id }); flash('Version removed (undo available)'); } }] : []),
        ]} />
        <Menu label="Templates" buttonClass="inline-flex h-6 items-center gap-1 rounded-md px-2 text-xs font-medium text-subtle-foreground hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring" items={[
          ...BUILT_IN_PRESETS.map((p) => ({ label: p.name, hint: p.description, onSelect: () => applyPreset(p) })),
          ...(userPresets.length ? ['sep' as const, ...userPresets.map((p) => ({ label: p.name, hint: 'My component', onSelect: () => applyPreset(p) }))] : []),
          'sep',
          { label: 'Save current as component…', onSelect: () => { setDraftName(active.copy.label); setModal('preset'); } },
        ]} />
        <div className="ml-auto lg:hidden"><Segmented label="Pane" value={mobilePane} onChange={setMobilePane} size="xs" options={[{ value: 'config', label: 'Configure' }, { value: 'work', label: 'Preview' }, { value: 'analysis', label: 'Analysis' }]} /></div>
      </div>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[300px_minmax(0,1fr)_340px]">
        {/* Left: configuration */}
        <aside aria-label="Configuration" className={cx('min-h-0 overflow-y-auto border-r border-border bg-card', mobilePane === 'config' ? 'block' : 'hidden lg:block')}>
          <h2 className="sr-only">Configuration</h2>
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-card px-3 py-2">
            <span className="text-xs font-semibold">Configure <span className="font-normal text-muted-foreground">· {active.name}</span></span>
            <Toggle label="Advanced" checked={advanced} onChange={setAdvanced} />
          </div>
          <ConfigPanel config={active} onChange={updateActive} advanced={advanced} locale={sim.locale} onLocale={(locale) => setSim({ locale })} />
        </aside>

        {/* Center: workspace */}
        <section aria-label="Workspace" className={cx('min-h-0 min-w-0 flex-col', mobilePane === 'work' ? 'flex' : 'hidden lg:flex')}>
          <div className="border-b border-border bg-card px-3"><Tabs label="Workspace" value={tab} onChange={setTab} tabs={[{ id: 'preview', label: 'Scenario preview' }, { id: 'states', label: 'States' }, { id: 'compare', label: 'A/B compare' }, { id: 'experiment', label: 'Experiment' }, { id: 'behavior', label: 'Behaviour lab' }, { id: 'generate', label: 'Smart generator' }, { id: 'export', label: 'Export' }]} /></div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {tab === 'preview' && <div className="space-y-2"><PreviewToolbar s={sim} set={setSim} onTheme={onTheme} onUpload={setCustomImage} /><Simulator config={active} settings={sim} customImage={customImage} customPos={customPos} onCustomPos={setCustomPos} /></div>}
            {tab === 'states' && <StatesGallery config={active} locale={sim.locale} reducedMotion={sim.reducedMotion} />}
            {tab === 'compare' && <div className="space-y-2"><PreviewToolbar s={sim} set={setSim} onTheme={onTheme} onUpload={setCustomImage} /><CompareView variants={project.variants} activeId={active.id} settings={sim} weights={project.weights} onSelect={(id) => commit({ ...project, activeId: id }, 'select')} onAdd={addVariants} /></div>}
            {tab === 'experiment' && <Experiment variants={project.variants} plan={project.plan} onPlan={(p) => commit({ ...project, plan: { ...project.plan, ...p } }, 'plan:' + Object.keys(p)[0])} results={project.results} onResults={(results) => commit({ ...project, results }, 'results')} />}
            {tab === 'generate' && <Generator active={active} onApply={replaceActive} onAddVariants={addVariants} />}
            {tab === 'behavior' && <BehaviorWorkspace projectId={project.id} projectName={project.name} variants={project.variants} active={active} onApply={replaceActive} />}
            {tab === 'export' && <ExportPanel config={active} variants={project.variants} weights={project.weights} plan={project.plan} projectId={project.id} />}
          </div>
        </section>

        {/* Right: analysis */}
        <aside aria-label="Analysis" className={cx('min-h-0 border-l border-border bg-card', mobilePane === 'analysis' ? 'block' : 'hidden lg:block')}>
          <h2 className="sr-only">Analysis</h2>
          <AnalysisPanel config={active} weights={project.weights} onWeights={setWeights} onReplace={replaceActive} onAddVariant={(c) => addVariants([c])} />
        </aside>
      </div>
      </>)}

      <Toaster message={toast} className="bottom-20" />

      {modal === 'rename' && (
        <Modal title="Rename" onClose={() => setModal(null)} footer={<Btn variant="primary" onClick={() => setModal(null)}>Done</Btn>}>
          <div className="space-y-3">
            <label className="block text-xs">Project name<input className="mt-1 w-full rounded border border-border px-2 py-1.5" defaultValue={project.name} onBlur={(e) => e.target.value.trim() && commit({ ...project, name: e.target.value.trim() }, 'rename-p')} /></label>
            <label className="block text-xs">Variant name ({active.name})<input className="mt-1 w-full rounded border border-border px-2 py-1.5" defaultValue={active.name} onBlur={(e) => e.target.value.trim() && commit({ ...project, variants: project.variants.map((v) => (v.id === active.id ? { ...v, name: e.target.value.trim() } : v)) }, 'rename-v')} /></label>
            <p className="text-2xs text-muted-foreground">Changes save when you leave the field.</p>
          </div>
        </Modal>
      )}
      {modal === 'delete' && (
        <Modal title={`Delete “${project.name}”?`} onClose={() => setModal(null)} footer={<><Btn onClick={() => setModal(null)}>Cancel</Btn><Btn variant="danger" onClick={deleteProject}>Delete project</Btn></>}>
          This removes the project and its {project.variants.length} variant(s) from this browser. Save a file first if you want a backup.
        </Modal>
      )}
      {modal === 'preset' && (
        <Modal title="Save as reusable component" onClose={() => setModal(null)} footer={<><Btn onClick={() => setModal(null)}>Cancel</Btn><Btn variant="primary" onClick={saveAsPreset}>Save</Btn></>}>
          <label className="block text-xs">Name<input autoFocus className="mt-1 w-full rounded border border-border px-2 py-1.5" value={draftName} onChange={(e) => setDraftName(e.target.value)} /></label>
          {userPresets.length > 0 && <div className="mt-3"><p className="text-2xs font-medium text-muted-foreground">Your components</p><ul className="mt-1 space-y-1">{userPresets.map((p) => <li key={p.id} className="flex items-center justify-between text-xs"><span>{p.name}</span><Btn size="xs" variant="ghost" onClick={() => { const n = userPresets.filter((x) => x.id !== p.id); setUserPresets(n); savePresets(n); }}>Remove</Btn></li>)}</ul></div>}
        </Modal>
      )}
      {modal === 'share' && <ShareDialog title={`Share “${project.name}”`} what="this CTA project (all versions)" onClose={() => setModal(null)} makeLink={() => makeShareLink('cta', { ...project, results: [] })} />}
      {modal === 'import' && (
        <Modal title="Import project or CTA configuration" onClose={() => setModal(null)}>
          <input ref={fileRef} type="file" accept=".json,application/json" className="block text-xs" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; f.text().then(importProject); }} />
          <p className="mt-2 text-2xs text-muted-foreground">Accepts <code>.ctalab.json</code> project files and <code>.cta.json</code> configuration exports.</p>
          {importErr && <p className="mt-2 text-xs text-destructive-text" role="alert">{importErr}</p>}
        </Modal>
      )}
      {modal === 'about' && (
        <Modal title="How the CTA studio works" onClose={() => setModal(null)}>
          <div className="space-y-3 text-sm">
            <p><strong>Guided mode</strong> walks you through five steps: <em>Start</em> (describe your button or pick a template), <em>Design</em> (words, look, situation), <em>Review</em> (score and one-click fixes), <em>Test</em> (compare versions or test with people) and <em>Export</em> (copy the code).</p>
            <p><strong>Full workspace</strong> shows every setting: interaction states, triggers, scenario simulator, behaviour lab, experiment planner and all export formats. Switch any time; your work carries over.</p>
            <p className="rounded-md bg-card-2 p-2 text-xs">Scores are design assessments based on WCAG 2.2, platform guidelines and usability research. They are not predictions of conversion. Only tests with real people show real impact.</p>
            <p className="text-xs text-muted-foreground">Everything stays in this browser. Shortcuts: Ctrl/⌘ Z undo · Ctrl/⌘ Shift Z redo.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
