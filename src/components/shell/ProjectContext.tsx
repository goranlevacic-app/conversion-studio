// What the project is for and who it is for: the three answers that re-rank findings.
import { useState } from 'react';
import { OUTCOMES, DEVICE_LABEL, outcomeInfo, type Outcome, type DeviceFocus, type ProjectContext } from '../../project/goal';
import { updateProject, type Project } from '../../project/store';
import { PRESETS, setWeights, weightsFor } from '../../scoring/weights';
import { Btn, Segmented, Card, notify, controlCls, cx } from '../ui';
import { track } from '../../lib/usage';

export function ContextFields({ value, onChange, idPrefix = 'ctx' }: { value: ProjectContext; onChange: (v: ProjectContext) => void; idPrefix?: string }) {
  const o = outcomeInfo(value.outcome);
  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-outcome`} className="block text-xs font-medium text-subtle-foreground">What should these pages make people do?</label>
        <select id={`${idPrefix}-outcome`} value={value.outcome ?? ''} onChange={(e) => onChange({ ...value, outcome: (e.target.value || undefined) as Outcome | undefined })} className={cx(controlCls, 'h-9')}>
          <option value="">Not set</option>
          {OUTCOMES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
        </select>
        {o && <p className="text-xs text-muted-foreground">{o.hint}.</p>}
      </div>
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-subtle-foreground" id={`${idPrefix}-device-l`}>Where do visitors mostly come from?</span>
        <Segmented label="Where visitors mostly come from" value={value.device ?? 'both'} onChange={(v: DeviceFocus) => onChange({ ...value, device: v })} options={(['phone', 'desktop', 'both'] as const).map((d) => ({ value: d, label: DEVICE_LABEL[d] }))} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-audience`} className="block text-xs font-medium text-subtle-foreground">Who is it for? (optional)</label>
        <input id={`${idPrefix}-audience`} value={value.audience ?? ''} maxLength={200} onChange={(e) => onChange({ ...value, audience: e.target.value })} placeholder="e.g. Small agencies trying the product for the first time" className={cx(controlCls, 'h-9')} />
      </div>
    </div>
  );
}

/** Saves the context and, when the project still uses balanced weights, switches to the outcome's preset. */
export function saveContext(p: Project, ctx: ProjectContext): string | null {
  updateProject(p.id, { outcome: ctx.outcome, device: ctx.device, audience: ctx.audience ?? '' });
  if (ctx.outcome) track('goal_set', { outcome: ctx.outcome, device: ctx.device ?? 'both' });
  const o = outcomeInfo(ctx.outcome);
  if (!o || weightsFor(p.id).preset !== 'balanced') return null;
  const preset = PRESETS.find((x) => x.id === o.preset);
  if (!preset) return null;
  setWeights(p.id, { preset: preset.id, weights: preset.weights });
  return preset.label;
}

/** On the Overview while a project has no outcome: one question, answered in place. */
export function GoalPrompt({ project }: { project: Project }) {
  const [v, setV] = useState<ProjectContext>({ outcome: project.outcome, device: project.device, audience: project.audience });
  return (
    <Card title="What is this project for?" description="Two answers put the findings that matter for your goal first. Nothing is hidden and no measurement changes.">
      <ContextFields value={v} onChange={setV} idPrefix="ov-ctx" />
      <div className="mt-4 flex justify-end">
        <Btn variant="primary" disabled={!v.outcome} onClick={() => {
          const preset = saveContext(project, v);
          notify(preset ? `Saved. Findings are now ranked for ${outcomeInfo(v.outcome)!.label.toLowerCase()}, and scores use the “${preset}” weights.` : 'Saved. Findings are now ranked for this goal.', { tone: 'success' });
        }}>Save</Btn>
      </div>
    </Card>
  );
}
