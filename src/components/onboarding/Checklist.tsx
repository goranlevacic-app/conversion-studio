// The getting-started checklist: four steps that tick themselves from real work (onboarding/checklist.ts).
// Small and out of the way: bottom right, collapsible, closable (Help opens it again). Never a modal.
// In the sample project it doubles as a short guided walk: one finding, one decision, one planned test.
import { useEffect, useId, useRef, useState } from 'react';
import { useOnboarding, writeOnboarding, nextStep, countOwn, STEPS, type StepId } from '../../onboarding/checklist';
import { useActiveProject, listProjects, setActiveProject, createProject } from '../../project/store';
import { writeRoute } from '../../lib/route';
import type { AnalysisKind, Mode } from '../shell/Nav';
import { Btn, cx } from '../ui';

const SAMPLE_HOW: Record<StepId, string> = {
  open: 'The sample already has two pages. Open Page audits to see them.',
  finding: 'In Page audits, open any finding, for example the low-contrast grey text.',
  decision: 'On that finding, choose Make a decision, write what you’d do, and mark it Accepted.',
  test: 'In Decisions, choose Plan an experiment on your accepted decision. The sample size is worked out for you.',
};

/** docked: in the sidebar, in the flow of the page (desktop). Otherwise it floats bottom right, collapsed until opened, so it never covers the work. */
export function Checklist({ onMode, onAnalyze, docked = false }: { onMode: (m: Mode) => void; onAnalyze: (k: AnalysisKind) => void; docked?: boolean }) {
  const { state, progress } = useOnboarding();
  const project = useActiveProject();
  const [open, setOpen] = useState(docked);
  const uid = useId(), titleId = `gs-title${uid}`, bodyId = `gs-body${uid}`;
  const own = countOwn(progress);
  const inSample = !!project.sample;
  // In the sample the walk goes through all four once; elsewhere, the first step not yet done on your own work.
  const walkDone = inSample && STEPS.every((s) => progress[s.id]);
  const next = inSample ? (STEPS.find((s) => !progress[s.id])?.id ?? null) : nextStep(progress);
  // Each tick is announced once, when it happens.
  const [said, setSaid] = useState('');
  const prev = useRef(progress);
  useEffect(() => {
    const done = STEPS.find((s) => progress[s.id] && !prev.current[s.id]);
    if (done) setSaid(`Done: ${done.title}${progress[done.id] === 'sample' ? ' (in the sample)' : ''}.`);
    prev.current = progress;
  }, [progress]);

  if (!state.started || state.dismissed) return null;
  const ownProject = () => { const mine = listProjects().find((p) => !p.sample); setActiveProject(mine ? mine.id : createProject('My first project').id); };
  const go = (id: StepId) => {
    if (id === 'open') return inSample ? onMode('audit') : onAnalyze(state.path === 'live' ? 'live' : 'figma');
    if (id === 'finding' || id === 'decision') return onMode(progress.open ? 'audit' : 'home');
    writeRoute({ mode: 'decisions', params: { tab: 'decisions' } }); onMode('decisions');
  };
  const tryOwn = (k: AnalysisKind) => { ownProject(); onAnalyze(k); };
  const close = () => writeOnboarding({ dismissed: true });

  return (
    <section aria-labelledby={titleId} data-checklist={docked ? 'docked' : 'floating'} className={cx('rounded-xl border border-border', docked ? 'w-full bg-card-2' : 'fixed bottom-3 right-3 z-40 w-[min(320px,calc(100vw-24px))] bg-card shadow-lg max-sm:bottom-2 max-sm:right-2', !docked && !open && 'w-auto')}>
      <div className="flex items-center gap-1 px-3 py-2">
        <button type="button" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen(!open)} className="flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <span aria-hidden className="relative grid h-7 w-7 flex-none place-items-center">
            <svg viewBox="0 0 28 28" className="absolute inset-0 -rotate-90"><circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" strokeWidth="3" className="text-muted" /><circle cx="14" cy="14" r="11" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className="text-primary" strokeDasharray={`${(own / 4) * 69.1} 69.1`} /></svg>
            <span className="text-2xs font-semibold text-foreground">{own}</span>
          </span>
          <span className="min-w-0"><span id={titleId} className="block text-sm font-semibold text-foreground">Getting started</span><span className="block text-2xs text-muted-foreground">{own} of 4 done on your own work</span></span>
        </button>
        <button type="button" onClick={close} aria-label="Close the getting-started checklist" title="Close (Help opens it again)" className="grid h-8 w-8 flex-none place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <p className="sr-only" role="status">{said}</p>
      {open && (
        <div id={bodyId} className={cx('border-t border-border px-3 pb-3 pt-2', docked ? 'max-h-[34vh] overflow-y-auto' : 'max-h-[60vh] overflow-y-auto')}>
          {inSample && <p className="mb-2 rounded-md bg-info-50 p-2 text-xs leading-relaxed text-info-text">You’re in the <strong>sample project</strong> (fictional). Practise here: steps tick “in the sample” and never count as your own.</p>}
          <ol className="space-y-1.5">
            {STEPS.map((s, i) => {
              const d = progress[s.id], isNext = s.id === next;
              return (
                <li key={s.id} className={cx('rounded-lg px-2 py-1.5', isNext && 'bg-card-2')}>
                  <div className="flex items-start gap-2">
                    <span aria-hidden className={cx('mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full border text-2xs font-bold', d === 'own' ? 'border-success-500 bg-success-500 text-white' : d === 'sample' ? 'border-info-500 text-info-text' : 'border-border-strong text-muted-foreground')}>{d === 'own' ? '✓' : d === 'sample' ? '✓' : i + 1}</span>
                    <div className="min-w-0 flex-1">
                      <p className={cx('text-sm', d === 'own' ? 'text-muted-foreground line-through decoration-1' : 'font-medium text-foreground')}>
                        <span className="sr-only">{d === 'own' ? 'Done: ' : d === 'sample' ? 'Done in the sample: ' : 'To do: '}</span>{s.title}
                        {d === 'sample' && <span className="ml-1 rounded bg-info-100 px-1 text-2xs font-medium text-info-text no-underline">in the sample</span>}
                      </p>
                      {isNext && <p className="mt-0.5 text-xs leading-relaxed text-subtle-foreground">{inSample ? SAMPLE_HOW[s.id] : s.how}</p>}
                      {isNext && (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {s.id === 'open' && !inSample && !state.path ? <>
                            <Btn size="xs" variant="primary" onClick={() => onAnalyze('figma')}>Import from Figma</Btn>
                            <Btn size="xs" onClick={() => onAnalyze('live')}>Capture a live page</Btn>
                          </> : <Btn size="xs" variant="primary" onClick={() => go(s.id)}>{s.id === 'open' && !inSample ? (state.path === 'live' ? 'Capture a live page' : 'Import from Figma') : 'Show me'}</Btn>}
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
          {walkDone && (
            <div className="mt-2 rounded-md border border-border p-2 text-xs leading-relaxed text-subtle-foreground">
              <p><strong className="text-foreground">That’s the whole loop.</strong> Now try it on your own work, in a project of your own:</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5"><Btn size="xs" variant="primary" onClick={() => tryOwn('figma')}>Import from Figma</Btn><Btn size="xs" onClick={() => tryOwn('live')}>Capture a live page</Btn></div>
            </div>
          )}
          {!inSample && next === null && <p className="mt-2 text-sm text-foreground">All four done. <button type="button" onClick={close} className="font-medium text-primary-text underline">Close the checklist</button></p>}
        </div>
      )}
    </section>
  );
}
