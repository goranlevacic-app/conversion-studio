// Live participant testing: consent → task → scenario (instrumented) → completion flow → survey.
// The participant never sees the design tool, variant names or which element is evaluated.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { CTAConfig, Placement } from '../../engine/types';
import type { Session, Study, SurveyAnswers } from '../../behavior/types';
import { Recorder } from '../../behavior/tracker';
import { assign, participantCode } from '../../behavior/study';
import { SCENARIOS, THEMES, OVERLAY_PLACEMENTS } from '../../scenarios/scenarios';
import { CTAButton } from '../CTAButton';
import { initialDisplay, initialSession, stepDisplay, dismiss, type DisplayState } from '../../engine/triggers';
import { uid } from '../../engine/defaults';

type Phase = 'consent' | 'declined' | 'task' | 'stage' | 'survey' | 'thanks';

interface Props { study: Study; variants: CTAConfig[]; sessions: Session[]; onSave: (s: Session) => void; onExit: () => void }

export function ParticipantRunner({ study, variants, sessions, onSave, onExit }: Props) {
  const [phase, setPhase] = useState<Phase>('consent');
  const participant = useMemo(participantCode, []);
  const queue = useMemo(() => assign(study, sessions).map((id) => variants.find((v) => v.id === id)).filter(Boolean) as CTAConfig[], []); // eslint-disable-line react-hooks/exhaustive-deps
  const [idx, setIdx] = useState(0);
  const [pending, setPending] = useState<Session | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => { titleRef.current?.focus(); }, [phase, idx]);

  const finishTask = (s: Session) => {
    if (study.survey) { setPending(s); setPhase('survey'); }
    else { onSave(s); next(); }
  };
  const next = () => {
    if (idx + 1 < queue.length) { setIdx(idx + 1); setPhase('task'); } else setPhase('thanks');
  };
  const card = (children: ReactNode) => (
    <div className="grid min-h-full place-items-center bg-muted p-4"><div className="w-full max-w-lg rounded-2xl bg-card p-6 shadow-md">{children}</div></div>
  );
  useEffect(() => {
    // Hide the design tool from assistive tech and keyboard while the participant view is open.
    const root = document.getElementById('root');
    root?.setAttribute('aria-hidden', 'true');
    root?.setAttribute('inert', '');
    return () => { root?.removeAttribute('aria-hidden'); root?.removeAttribute('inert'); };
  }, []);
  const big = 'inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 text-lg font-semibold focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/40';

  return createPortal(
    <div className="theme-light fixed inset-0 z-[60] overflow-auto bg-card font-sans text-foreground" role="main" aria-label="Participant test">
      {phase === 'consent' && card(<>
        <h1 ref={titleRef} tabIndex={-1} className="mb-3 text-xl font-bold outline-none">Before you start</h1>
        <div className="whitespace-pre-line text-base leading-relaxed text-subtle-foreground">{study.consent}</div>
        <p className="mt-3 text-xs text-muted-foreground">Anonymous participant code: <span className="font-mono">{participant}</span> · Data kept for {study.retentionDays} days</p>
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" className={`${big} bg-ink-900 text-ink-50`} onClick={() => setPhase('task')}>I agree, start</button>
          <button type="button" className={`${big} border border-border-strong`} onClick={() => setPhase('declined')}>No thanks</button>
        </div>
      </>)}
      {phase === 'declined' && card(<>
        <h1 ref={titleRef} tabIndex={-1} className="mb-2 text-xl font-bold outline-none">No problem</h1>
        <p className="text-base text-subtle-foreground">Nothing was recorded.</p>
        <button type="button" className={`${big} mt-4 border border-border-strong`} onClick={onExit}>Close</button>
      </>)}
      {phase === 'task' && card(<>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Task {queue.length > 1 ? `${idx + 1} of ${queue.length}` : ''}</p>
        <h1 ref={titleRef} tabIndex={-1} className="mb-3 mt-1 text-xl font-bold outline-none">{study.task}</h1>
        <p className="text-sm text-subtle-foreground">There are no right or wrong answers. Behave as you normally would. If you would leave the page, use “I’d leave this page” at the top.</p>
        <button type="button" className={`${big} mt-5 bg-ink-900 text-ink-50`} onClick={() => setPhase('stage')}>Start task</button>
      </>)}
      {phase === 'stage' && queue[idx] && <Stage key={idx} study={study} config={queue[idx]} order={idx} participant={participant} onDone={finishTask} />}
      {phase === 'survey' && pending && <Survey titleRef={titleRef} onSubmit={(a) => { onSave({ ...pending, survey: a }); setPending(null); next(); }} />}
      {phase === 'thanks' && card(<>
        <h1 ref={titleRef} tabIndex={-1} className="mb-2 text-xl font-bold outline-none">Thank you!</h1>
        <p className="text-base text-subtle-foreground">Your anonymous responses were saved on this device.</p>
        <button type="button" className={`${big} mt-4 bg-ink-900 text-ink-50`} onClick={onExit}>Finish</button>
      </>)}
      {queue.length === 0 && phase !== 'consent' && phase !== 'declined' && card(<p>No variants are selected for this study.</p>)}
    </div>,
    document.body,
  );
}

function Stage({ study, config: c, order, participant, onDone }: { study: Study; config: CTAConfig; order: number; participant: string; onDone: (s: Session) => void }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const outerRef = useRef<HTMLDivElement>(null);
  const rec = useMemo(() => new Recorder(study.recordPointer), []); // eslint-disable-line react-hooks/exhaustive-deps
  const startedAt = useMemo(() => Date.now(), []);
  const [display, setDisplay] = useState<DisplayState>(initialDisplay);
  const sess = useRef(initialSession());
  const [flowOpen, setFlowOpen] = useState(false);
  const [mobile, setMobile] = useState(() => window.innerWidth < 640);
  const done = useRef(false);
  const scenario = SCENARIOS.find((s) => s.id === study.scenario) ?? SCENARIOS[0];
  const overlay = OVERLAY_PLACEMENTS.includes(c.context.placement);
  const effective: Placement = overlay || scenario.slots.includes(c.context.placement) ? c.context.placement : scenario.defaultSlot;
  const th = THEMES.light;

  useEffect(() => {
    rec.push('task-start');
    rec.attach(outerRef.current!, stageRef.current!);
    const onResize = () => setMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    const id = window.setInterval(() => {
      const t = rec.now() / 1000;
      sess.current = { ...sess.current, timeOnPageS: t };
      setDisplay((d) => stepDisplay(d, c.trigger, sess.current, t));
    }, 250);
    return () => { clearInterval(id); window.removeEventListener('resize', onResize); rec.detach(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Real inactivity & scroll feed the trigger engine.
  useEffect(() => {
    const el = stageRef.current!;
    let last = performance.now();
    const act = () => { last = performance.now(); sess.current = { ...sess.current, inactiveS: 0 }; };
    const tick = window.setInterval(() => { sess.current = { ...sess.current, inactiveS: (performance.now() - last) / 1000 }; }, 250);
    const sc = () => { act(); const d = el.scrollHeight <= el.clientHeight ? 100 : Math.round((el.scrollTop / (el.scrollHeight - el.clientHeight)) * 100); sess.current = { ...sess.current, scrollDepth: Math.max(sess.current.scrollDepth, d), sectionVisible: sess.current.sectionVisible || d >= 40 }; };
    el.addEventListener('scroll', sc, { passive: true }); el.addEventListener('pointermove', act, { passive: true }); el.addEventListener('keydown', act);
    const leave = (e: MouseEvent) => { if (e.clientY <= 0) sess.current = { ...sess.current, exitIntent: true }; };
    document.addEventListener('mouseleave', leave);
    return () => { clearInterval(tick); el.removeEventListener('scroll', sc); el.removeEventListener('pointermove', act); el.removeEventListener('keydown', act); document.removeEventListener('mouseleave', leave); };
  }, []);

  const visible = display.phase === 'visible' || display.phase === 'converted';
  const end = (outcome: Session['outcome']) => {
    if (done.current) return;
    done.current = true;
    rec.finish(outcome === 'completed' ? 'complete' : 'abandon');
    const flags = [...rec.flags];
    onDone({
      id: uid(), studyId: study.id, participant, variantId: c.id, variantName: c.name, order, startedAt,
      durationMs: Math.round(rec.now()), hiddenMs: Math.round(rec.hiddenMs), outcome: flags.includes('tab-hidden') && outcome !== 'completed' ? 'interrupted' : outcome,
      events: rec.events, ctaRect: rec.ctaRect, stage: { w: outerRef.current?.clientWidth ?? 0, h: outerRef.current?.clientHeight ?? 0 }, device: rec.device, flags,
    });
  };

  const ctaRef = (el: HTMLDivElement | null) => rec.setCta(el);
  const cta = (full?: boolean) => (
    <div ref={ctaRef} data-cta-root style={{ display: full || c.visual.layout === 'full' ? 'block' : 'inline-block', width: full ? '100%' : undefined }}>
      <CTAButton config={c} fullWidthOverride={full}
        onClickStart={() => rec.activate()}
        onConfirmOpen={() => rec.push('confirm-open')}
        onConfirmCancel={() => rec.push('confirm-cancel')}
        onResult={(o) => { if (o === 'success') { setDisplay((d) => ({ ...d, phase: 'converted' })); setFlowOpen(true); rec.push('flow-step', { d: 1 }); } else { rec.push('action-error'); rec.activated = false; } }} />
    </div>
  );
  const slot = (p: Placement) => (overlay || p !== effective || !visible ? null : cta());
  const noop = () => undefined;

  return (
    <div className="flex h-full flex-col">
      <div data-participant-chrome className="flex flex-none items-center justify-between gap-3 border-b border-border bg-card-2 px-4 py-2 text-sm">
        <span className="min-w-0 truncate text-subtle-foreground"><strong>Task:</strong> {study.task}</span>
        <button type="button" onClick={() => end('abandoned')} className="min-h-[40px] flex-none rounded-lg border border-border-strong bg-card px-3 font-medium focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/40">I’d leave this page</button>
      </div>
      <div ref={outerRef} className="relative min-h-0 flex-1">
        <div ref={stageRef} className="absolute inset-0 overflow-y-auto overflow-x-hidden" style={{ background: th.page, color: th.text, fontFamily: 'Inter, system-ui, sans-serif' }}>
          {scenario.render({ slot, th, headline: scenario.defaults.headline, body: scenario.defaults.body, competing: true, mobile,
            onProduct: () => { sess.current = { ...sess.current, productSelected: true }; }, onField: () => { sess.current = { ...sess.current, formFields: sess.current.formFields + 1 }; }, onCart: noop, onStep: () => { sess.current = { ...sess.current, onboardingStep: sess.current.onboardingStep + 1 }; } })}
          {effective === 'sticky-footer' && <div style={{ height: 110 }} />}
          {overlay && visible && effective === 'sticky-footer' && (
            <div style={{ position: 'sticky', bottom: 0, background: th.page, borderTop: `1px solid ${th.border}`, padding: '12px 16px', boxShadow: '0 -8px 24px -12px rgba(0,0,0,.25)' }}>{cta(mobile)}</div>
          )}
          {overlay && visible && effective === 'fab' && <div style={{ position: 'sticky', bottom: 24, display: 'flex', justifyContent: 'flex-end', paddingRight: 20 }}>{cta()}</div>}
        </div>
        {overlay && visible && effective === 'modal' && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/40 p-4" onKeyDown={(e) => { if (e.key === 'Escape' && c.trigger.dismissible) { setDisplay((d) => dismiss(d, c.trigger, rec.now() / 1000)); } }}>
            <div role="dialog" aria-modal="true" aria-label={c.copy.valueProp || 'Offer'} className="relative grid w-full max-w-sm gap-3 rounded-2xl bg-card p-6 shadow-lg">
              {c.trigger.dismissible && <button type="button" data-dismiss aria-label="Close" className="absolute right-2 top-2 h-10 w-10 rounded-lg text-xl text-muted-foreground" onClick={() => setDisplay((d) => dismiss(d, c.trigger, rec.now() / 1000))}>×</button>}
              <strong className="pr-8 text-xl">{c.copy.valueProp || scenario.defaults.headline}</strong>
              {cta(true)}
              {c.copy.dismissLabel && <button type="button" data-dismiss className="min-h-[40px] text-base text-muted-foreground underline" onClick={() => c.trigger.dismissible && setDisplay((d) => dismiss(d, c.trigger, rec.now() / 1000))}>{c.copy.dismissLabel}</button>}
            </div>
          </div>
        )}
        {overlay && visible && effective === 'notification' && (
          <div role="region" aria-label="Notification" className="absolute right-3 top-3 z-10 grid w-[min(380px,calc(100%-24px))] gap-2 rounded-xl border border-border bg-card p-4 shadow-md">
            <div className="flex justify-between gap-2"><strong className="text-base">{c.copy.valueProp || scenario.defaults.headline}</strong>{c.trigger.dismissible && <button type="button" data-dismiss aria-label="Dismiss" className="h-8 w-8" onClick={() => setDisplay((d) => dismiss(d, c.trigger, rec.now() / 1000))}>×</button>}</div>
            {cta()}
          </div>
        )}
        {flowOpen && <CompletionFlow study={study} config={c} rec={rec} onComplete={() => end('completed')} onCancel={() => end('reversed')} />}
      </div>
    </div>
  );
}

const FIELDS: Record<string, string[]> = {
  account: ['Preferred name', 'Email (made-up is fine)', 'City', 'Occupation', 'Monthly income band', 'Preferred branch'],
  purchase: ['Name on order', 'Email (made-up is fine)', 'Street (made-up)', 'City', 'Postcode', 'Delivery note'],
  default: ['Your name (any)', 'Email (made-up is fine)', 'Company (any)', 'Role', 'Team size', 'How did you hear about us?'],
};

function CompletionFlow({ study, config: c, rec, onComplete, onCancel }: { study: Study; config: CTAConfig; rec: Recorder; onComplete: () => void; onCancel: () => void }) {
  const steps = study.flow.steps + (study.flow.requireAccount ? 1 : 0);
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<string[]>([]);
  const formRef = useRef<HTMLFormElement>(null);
  const touched = useRef(new Set<string>());
  const id = useId();
  const pool = FIELDS[c.context.purpose] ?? FIELDS.default;
  const isAccount = study.flow.requireAccount && step === 0;
  const fields = isAccount ? ['Username (made-up)', 'Choose a password (not your real one)'] : step === steps - 1 && steps > 1 ? [] : Array.from({ length: study.flow.fieldsPerStep }, (_, i) => pool[((isAccount ? 0 : step - (study.flow.requireAccount ? 1 : 0)) * study.flow.fieldsPerStep + i) % pool.length]);
  const last = step === steps - 1;
  useEffect(() => { formRef.current?.querySelector<HTMLElement>('input, button')?.focus(); setErrors([]); }, [step]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (study.flow.validation) {
      const errs: string[] = [];
      formRef.current?.querySelectorAll<HTMLInputElement>('input[data-field]').forEach((inp) => {
        if (!inp.value.trim()) errs.push(`${inp.dataset.field} is required`);
        else if (/email/i.test(inp.dataset.field!) && !/^\S+@\S+\.\S+$/.test(inp.value)) errs.push('Enter an email like name@example.com');
      });
      if (errs.length) { setErrors(errs); rec.push('validation-error', { d: step, note: `${errs.length} error(s)` }); return; }
    }
    if (last) { onComplete(); return; }
    setStep(step + 1); rec.push('flow-step', { d: step + 2 });
  };

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/40 p-4" data-flow>
      <form ref={formRef} onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} className="grid w-full max-w-md gap-3 rounded-2xl bg-card p-6 shadow-lg" autoComplete="off">
        <p className="text-xs text-muted-foreground">Step {step + 1} of {steps}</p>
        <h2 id={`${id}-t`} className="text-xl font-bold">{isAccount ? 'Create an account' : last ? 'Review and confirm' : c.copy.label}</h2>
        {last && !fields.length && <p className="text-base text-subtle-foreground">Everything looks good. Confirm to finish “{c.copy.label}”.</p>}
        <p className="text-xs text-warning-text">This is a test. Please use made-up details. Nothing you type is stored.</p>
        {fields.map((f, i) => (
          <label key={f + i} className="grid gap-1 text-sm font-medium">{f}
            <input data-field={f} type={/password/i.test(f) ? 'password' : 'text'} autoComplete="off" className="h-11 rounded-lg border border-border-strong px-3 text-lg font-normal"
              onFocus={() => rec.push('field-focus', { d: i, note: f })} onInput={() => { if (!touched.current.has(f)) { touched.current.add(f); rec.push('field-input', { d: i }); } }} />
          </label>
        ))}
        <div role="alert" aria-live="assertive" className="text-sm text-destructive-text">{errors.length > 0 && <ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}</div>
        <div className="flex flex-wrap justify-between gap-2 pt-1">
          <div className="flex gap-2">
            <button type="button" className="min-h-[44px] rounded-lg border border-border-strong px-4 text-base" onClick={() => { rec.push('flow-cancel'); onCancel(); }}>Cancel</button>
            {step > 0 && <button type="button" className="min-h-[44px] rounded-lg border border-border-strong px-4 text-base" onClick={() => { rec.push('flow-back', { d: step }); setStep(step - 1); }}>Back</button>}
          </div>
          <button type="submit" className="min-h-[44px] rounded-lg bg-ink-900 px-5 text-base font-semibold text-ink-50">{last ? 'Confirm' : 'Continue'}</button>
        </div>
      </form>
    </div>
  );
}

const QUESTIONS: { k: keyof SurveyAnswers; q: string; lo: string; hi: string }[] = [
  { k: 'clarity', q: 'How clear was the intended action?', lo: 'Not clear', hi: 'Very clear' },
  { k: 'confidence', q: 'How confident were you in your decision?', lo: 'Not confident', hi: 'Very confident' },
  { k: 'understoodNext', q: 'Did you understand what would happen next?', lo: 'Not at all', hi: 'Completely' },
  { k: 'trust', q: 'How trustworthy did the interface feel?', lo: 'Not trustworthy', hi: 'Very trustworthy' },
  { k: 'ease', q: 'How easy was it to complete the task?', lo: 'Very difficult', hi: 'Very easy' },
];

function Survey({ onSubmit, titleRef }: { onSubmit: (a: SurveyAnswers) => void; titleRef: React.RefObject<HTMLHeadingElement> }) {
  const [a, setA] = useState<SurveyAnswers>({});
  return (
    <div className="grid min-h-full place-items-center bg-muted p-4">
      <form className="w-full max-w-xl rounded-2xl bg-card p-6 shadow-md" onSubmit={(e) => { e.preventDefault(); onSubmit(a); }}>
        <h1 ref={titleRef} tabIndex={-1} className="text-xl font-bold outline-none">A few quick questions</h1>
        <p className="mb-4 text-sm text-subtle-foreground">All optional. Skip any you prefer not to answer.</p>
        {QUESTIONS.map((q) => (
          <fieldset key={q.k} className="mb-4">
            <legend className="mb-1.5 text-base font-medium">{q.q}</legend>
            <div className="flex items-center gap-1">
              <span className="w-20 text-right text-2xs text-muted-foreground">{q.lo}</span>
              {[1, 2, 3, 4, 5, 6, 7].map((v) => (
                <label key={v} className="grid cursor-pointer place-items-center">
                  <input type="radio" name={q.k} value={v} checked={a[q.k] === v} onChange={() => setA({ ...a, [q.k]: v })} className="peer sr-only" />
                  <span className="grid h-10 w-10 place-items-center rounded-lg border border-border-strong text-base peer-checked:border-ink-900 peer-checked:bg-ink-900 peer-checked:text-ink-50 peer-focus-visible:ring-4 peer-focus-visible:ring-ring/40">{v}</span>
                </label>
              ))}
              <span className="w-20 text-2xs text-muted-foreground">{q.hi}</span>
            </div>
          </fieldset>
        ))}
        <label className="block text-base font-medium">Did anything make you hesitate? <span className="font-normal text-muted-foreground">(optional, please don’t include personal information)</span>
          <textarea maxLength={500} rows={3} className="mt-1 w-full rounded-lg border border-border-strong p-2 text-base font-normal" value={a.hesitation ?? ''} onChange={(e) => setA({ ...a, hesitation: e.target.value })} />
        </label>
        <div className="mt-4 flex gap-2">
          <button type="submit" className="min-h-[44px] rounded-lg bg-ink-900 px-5 text-lg font-semibold text-ink-50">Submit</button>
          <button type="button" className="min-h-[44px] rounded-lg border border-border-strong px-5 text-lg" onClick={() => onSubmit({})}>Skip</button>
        </div>
      </form>
    </div>
  );
}
