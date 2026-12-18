// The active project: shown at the top of the sidebar (and in the phone top bar). Switching project
// changes what every workspace lists: pages, flows, designs, CTA projects, studies, decisions, data.
import { useState, type ReactNode } from 'react';
import { Btn, Menu, Modal, Text, cx } from '../ui';
import { CloudPanel } from '../cloud/CloudPanel';
import { useCloud } from '../../cloud/session';
import { syncOf } from '../../cloud/sync';
import { createProject, removeProject, setActiveProject, updateProject, projectCounts, useActiveProject, useProjects, listProjects, DEFAULT_PROJECT, type Project } from '../../project/store';
import { ContextFields, saveContext } from './ProjectContext';
import type { ProjectContext } from '../../project/goal';

const initial = (n: string) => (n.trim()[0] ?? 'P').toUpperCase();

export function ProjectSwitcher({ collapsed, compact, flash }: { collapsed?: boolean; compact?: boolean; flash?: (m: string) => void }) {
  const active = useActiveProject();
  const list = useProjects();
  const [modal, setModal] = useState<null | 'new' | 'edit' | 'delete' | 'share'>(null);
  const cloud = useCloud();
  const shared = !!syncOf(active.id);
  const counts = modal === 'delete' ? projectCounts(active.id) : null;
  const total = counts ? Object.values(counts).reduce((a, b) => a + b, 0) : 0;
  const label: ReactNode = collapsed
    ? <span aria-hidden className="grid h-8 w-8 place-items-center rounded-md bg-primary text-sm font-semibold text-primary-foreground">{initial(active.name)}</span>
    : <span aria-hidden className="flex min-w-0 items-center gap-2"><span className="grid h-6 w-6 flex-none place-items-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">{initial(active.name)}</span><span className="min-w-0 text-left"><span className={cx('block text-xs font-medium text-muted-foreground', compact && 'sr-only')}>Project</span><span className="block max-w-[150px] truncate text-sm font-semibold text-foreground">{active.name}{shared && <span className="ml-1 text-2xs font-medium text-primary-text">{cloud.syncing ? 'syncing' : 'shared'}</span>}</span></span></span>;
  return (
    <div className={cx('group relative', !compact && !collapsed && 'w-full')} title={collapsed ? `Project: ${active.name}` : undefined}>
      <Menu label={<><span className="sr-only">Project: {active.name}{shared ? ' (shared)' : ''}</span>{label}</>} buttonClass={cx('flex items-center gap-1 rounded-lg text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', collapsed ? 'h-11 w-full justify-center hover:bg-card/70' : compact ? 'h-8 px-1.5 hover:bg-hover' : 'h-12 w-full justify-between border border-border bg-card px-2.5 shadow-xs hover:border-border-strong')}
        items={[
          ...list.map((p: Project) => ({ label: `${p.id === active.id ? '✓ ' : '    '}${p.name}`, hint: p.goal, onSelect: () => { if (p.id !== active.id) { setActiveProject(p.id); flash?.(`Switched to “${p.name}”`); } } })),
          'sep' as const,
          { label: shared ? 'Share and sync…' : 'Share or sync…', onSelect: () => setModal('share') },
          { label: 'New project…', onSelect: () => setModal('new') },
          { label: 'Rename or set goal and audience…', onSelect: () => setModal('edit') },
          ...(active.id !== DEFAULT_PROJECT ? [{ label: 'Delete this project…', danger: true, onSelect: () => setModal('delete') }] : []),
        ]} />
      {modal === 'share' && <Modal size="xl" title={`Share and sync · ${active.name}`} onClose={() => setModal(null)}><CloudPanel flash={(m) => flash?.(m)} /></Modal>}
      {modal === 'new' && <ProjectForm title="New project" onClose={() => setModal(null)} onSave={(name, goal, ctx) => { const p = createProject(name, goal); const preset = saveContext(listProjects().find((x) => x.id === p.id) ?? p, ctx); setModal(null); flash?.(`Project “${p.name}” created${preset ? ` with “${preset}” score weights` : ''}. New pages, flows and designs go into it.`); }} />}
      {modal === 'edit' && <ProjectForm title="Edit project" project={active} onClose={() => setModal(null)} onSave={(name, goal, ctx) => { updateProject(active.id, { name, goal: goal || undefined }); const preset = saveContext(active, ctx); setModal(null); if (preset) flash?.(`Saved. Scores now use the “${preset}” weights; change them in Settings.`); }} />}
      {modal === 'delete' && counts && (
        <Modal title={`Delete “${active.name}”?`} onClose={() => setModal(null)} footer={<><Btn onClick={() => setModal(null)}>Cancel</Btn><Btn variant="danger" disabled={total > 0} onClick={() => { removeProject(active.id); setModal(null); flash?.('Project deleted'); }}>Delete project</Btn></>}>
          {total > 0
            ? <p>This project still has {Object.entries(counts).filter(([, n]) => n).map(([k, n]) => `${n} ${({ pages: 'page', flows: 'flow', paywalls: 'design', cta: 'CTA project', studies: 'study', decisions: 'decision', experiments: 'experiment', datasets: 'dataset' } as Record<string, string>)[k]}${n === 1 ? '' : 's'}`).join(', ')}. Remove them first; nothing is deleted with the project by accident.</p>
            : <p>The project is empty. Deleting it can’t be undone.</p>}
        </Modal>
      )}
    </div>
  );
}

function ProjectForm({ title, project, onClose, onSave }: { title: string; project?: Project; onClose: () => void; onSave: (name: string, goal: string, ctx: ProjectContext) => void }) {
  const [name, setName] = useState(project?.name ?? '');
  const [goal, setGoal] = useState(project?.goal ?? '');
  const [ctx, setCtx] = useState<ProjectContext>({ outcome: project?.outcome, device: project?.device, audience: project?.audience });
  return (
    <Modal title={title} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={!name.trim()} onClick={() => onSave(name, goal, ctx)}>Save</Btn></>}>
      <div className="space-y-3">
        <Text label="Name" value={name} onChange={setName} placeholder="e.g. Acme checkout" autoFocus />
        <ContextFields value={ctx} onChange={setCtx} idPrefix="pf-ctx" />
        <Text label="Notes on the goal (optional)" value={goal} onChange={setGoal} multiline placeholder="e.g. More trial sign-ups from the pricing page" />
        <p className="text-xs text-muted-foreground">A project keeps one product’s pages, flows, designs, decisions, experiments and data together. Everything stays in this browser.</p>
      </div>
    </Modal>
  );
}
