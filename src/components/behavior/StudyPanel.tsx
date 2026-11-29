import { useRef, useState } from 'react';
import type { CTAConfig } from '../../engine/types';
import type { Session, Study } from '../../behavior/types';
import { SCENARIOS } from '../../scenarios/scenarios';
import { Btn, Range, Text, Toggle, Segmented, Icon, I, Modal, cx } from '../ui';
import { validSession } from '../../behavior/study';
import { SourceLinks } from '../AnalysisPanel';

interface Props {
  study: Study;
  onStudy: (s: Study) => void;
  variants: CTAConfig[];
  sessions: Session[];
  onStart: () => void;
  onImport: (s: Session[]) => void;
  onClear: () => void;
}

export function StudyPanel({ study, onStudy, variants, sessions, onStart, onImport, onClear }: Props) {
  const set = (p: Partial<Study>) => onStudy({ ...study, ...p });
  const mine = sessions.filter((s) => s.studyId === study.id);
  const file = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const chosen = study.variantIds.filter((id) => variants.some((v) => v.id === id));
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <section className="space-y-3 rounded-lg border border-ink-200 bg-surface p-3">
        <h3 className="text-[13px] font-semibold">Study setup</h3>
        <Text label="Study name" value={study.name} onChange={(name) => set({ name })} />
        <Text label="Task shown to participants (don’t mention the button or design being tested)" multiline value={study.task} onChange={(task) => set({ task })} />
        {/\b(button|cta|click|call to action)\b/i.test(study.task) && <p className="text-[11px] text-amber-800">The task mentions the button or clicking. That primes participants and biases the measurement. Describe the goal instead.</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="text-[11px] font-medium text-ink-500">Scenario
            <select className="mt-1 h-8 w-full rounded-md border border-ink-200 bg-surface px-2 text-[12px] text-ink-900" value={study.scenario} onChange={(e) => set({ scenario: e.target.value })}>{SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
          </label>
          <div className="space-y-1"><span className="block text-[11px] font-medium text-ink-500">Design</span>
            <Segmented size="xs" label="Study design" value={study.design} onChange={(design) => set({ design })} options={[{ value: 'between', label: 'Between-subject' }, { value: 'within', label: 'Within (counterbalanced)' }]} />
          </div>
        </div>
        <p className="text-[11px] text-ink-500">{study.design === 'between' ? 'Each participant sees one variant. Assignment is random, with the least-filled variant first, so groups stay balanced. No carryover, but you need more participants.' : 'Each participant sees every variant, ordered by a balanced Latin square so each variant appears in each position equally. Needs fewer people, but learning carries over between tasks.'} <SourceLinks ids={['nng-between-within']} /></p>
        <fieldset><legend className="mb-1 text-[11px] font-medium text-ink-500">Variants in this study</legend>
          <div className="flex flex-wrap gap-1">{variants.map((v) => { const on = study.variantIds.includes(v.id); return <button key={v.id} type="button" aria-pressed={on} onClick={() => set({ variantIds: on ? study.variantIds.filter((x) => x !== v.id) : [...study.variantIds, v.id] })} className={cx('rounded-full border px-2.5 py-0.5 text-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', on ? 'border-accent-600 bg-accent-50 text-accent-700' : 'border-ink-200 text-ink-600')}>{v.name} · “{v.copy.label}”</button>; })}</div>
        </fieldset>
        <fieldset className="space-y-2 rounded-md border border-ink-100 p-2"><legend className="px-1 text-[11px] font-semibold text-ink-600">Completion flow after the CTA</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            <Range label="Steps" value={study.flow.steps} min={1} max={6} onChange={(steps) => set({ flow: { ...study.flow, steps } })} />
            <Range label="Fields per step" value={study.flow.fieldsPerStep} min={0} max={6} onChange={(fieldsPerStep) => set({ flow: { ...study.flow, fieldsPerStep } })} />
          </div>
          <Toggle label="Require account creation step" checked={study.flow.requireAccount} onChange={(requireAccount) => set({ flow: { ...study.flow, requireAccount } })} />
          <Toggle label="Validate fields (records validation errors)" checked={study.flow.validation} onChange={(validation) => set({ flow: { ...study.flow, validation } })} />
          <p className="text-[10.5px] text-ink-500">Field contents are never stored. Only focus, first input and validation events are recorded.</p>
        </fieldset>
        <Toggle label="Ask the post-task questions" checked={study.survey} onChange={(survey) => set({ survey })} />
        <Toggle label="Record pointer path (for replay)" checked={study.recordPointer} onChange={(recordPointer) => set({ recordPointer })} hint="Sampled every 100 ms inside the test page only" />
        <Range label="Data retention" value={study.retentionDays} min={1} max={365} unit="days" onChange={(retentionDays) => set({ retentionDays })} />
        <Text label="Consent text" multiline value={study.consent} onChange={(consent) => set({ consent })} />
      </section>

      <aside className="space-y-3">
        <div className="rounded-lg border border-ink-200 bg-surface p-3">
          <p className="text-[13px] font-semibold">Run a session</p>
          <p className="mt-1 text-[11.5px] text-ink-600">Opens a full-screen test that hides the design tool. Hand the device to the participant. Each run records one anonymous participant.</p>
          <Btn className="mt-2 w-full" variant="primary" disabled={!chosen.length} onClick={onStart}><Icon d={I.play} size={12} />Start participant session</Btn>
          {!chosen.length && <p className="mt-1 text-[11px] text-red-700">Select at least one variant.</p>}
          <p className="mt-2 text-[11px] text-ink-500">{mine.length} session(s) · {new Set(mine.map((s) => s.participant)).size} participant(s) in this study{chosen.length > 1 && study.design === 'between' ? ` · per variant: ${chosen.map((id) => `${variants.find((v) => v.id === id)?.name} ${mine.filter((s) => s.variantId === id).length}`).join(', ')}` : ''}</p>
        </div>
        <div className="rounded-lg border border-ink-200 bg-surface p-3 text-[11.5px] text-ink-600">
          <p className="text-[12px] font-semibold text-ink-900">Testing on other devices</p>
          <p className="mt-1">Sessions are stored only in the browser that ran them. To collect from several devices, open the app there (for example the standalone HTML file), run sessions, export them, then import the files here.</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <input ref={file} type="file" accept="application/json,.json" multiple className="hidden" onChange={async (e) => {
              const files = Array.from(e.target.files ?? []); let added: Session[] = [];
              for (const fl of files) { try { const d = JSON.parse(await fl.text()); const arr = Array.isArray(d) ? d : d.sessions; if (Array.isArray(arr)) added = added.concat(arr.filter(validSession).map((s: Session) => ({ ...s, studyId: study.id }))); } catch { /* skip */ } }
              onImport(added); setMsg(added.length ? `Imported ${added.length} session(s). Duplicates are skipped and variants are matched by id.` : 'No valid sessions found in the file.'); e.target.value = '';
            }} />
            <Btn size="xs" onClick={() => file.current?.click()}><Icon d={I.upload} size={12} />Import sessions (JSON)</Btn>
          </div>
          {msg && <p className="mt-1 text-[11px] text-ink-700" role="status">{msg}</p>}
        </div>
        <div className="rounded-lg border border-ink-200 bg-surface p-3 text-[11.5px] text-ink-600">
          <p className="text-[12px] font-semibold text-ink-900">Privacy</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            <li>Anonymous random codes; no names, emails, IP addresses or user-agent strings.</li>
            <li>No keystrokes or field values. Passwords and payment details are never captured.</li>
            <li>Sessions older than the retention period are deleted on load.</li>
          </ul>
          <Btn size="xs" variant="danger" className="mt-2" disabled={!sessions.length} onClick={() => setConfirmClear(true)}>Delete all participant data</Btn>
        </div>
      </aside>
      {confirmClear && <Modal title="Delete all participant data?" onClose={() => setConfirmClear(false)} footer={<><Btn onClick={() => setConfirmClear(false)}>Cancel</Btn><Btn variant="danger" onClick={() => { onClear(); setConfirmClear(false); }}>Delete {sessions.length} session(s)</Btn></>}>This permanently removes every recorded session in this project from this browser. Export them first if you need a copy. This can’t be undone.</Modal>}
    </div>
  );
}
