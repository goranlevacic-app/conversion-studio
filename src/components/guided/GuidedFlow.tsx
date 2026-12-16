// Guided mode: five plain-language steps that cover the whole workflow.
// Every step reuses the same engine as the full workspace, so nothing is lost by switching.
import { useMemo, useState, type ReactNode } from 'react';
import type { CTAConfig, Purpose, Platform, Placement, Weights } from '../../engine/types';
import type { DeepPartial } from '../../engine/defaults';
import { mergeCTA, clone } from '../../engine/defaults';
import { evaluate, applyAllFixes, scoreBand, CATEGORIES } from '../../engine/scoring';
import { accessibilityChecks } from '../../engine/accessibility';
import { analyzeCopy } from '../../engine/copy';
import { advise } from '../../engine/advisor';
import { generate } from '../../engine/generator';
import { BUILT_IN_PRESETS, fromPreset } from '../../engine/presets';
import { bestTextOn, darken } from '../../engine/color';
import { htmlDocument, reactComponent, cssFor, htmlSnippet, evaluationReport, fileName } from '../../engine/export';
import { SCENARIOS } from '../../scenarios/scenarios';
import { Simulator, type SimSettings, type Viewport } from '../Simulator';
import { CTAButton } from '../CTAButton';
import { CompareView } from '../Workspace';
import { Experiment } from '../Experiment';
import { BehaviorWorkspace } from '../behavior/BehaviorWorkspace';
import { ExportPanel, download } from '../ExportPanel';
import type { Project } from '../../lib/storage';
import { Btn, Icon, I, cx, Segmented } from '../ui';
import { PURPOSE_LABEL, PLATFORM_LABEL, PLACEMENT_LABEL, pickScenario, viewportFor } from './labels';

export interface GuidedApi {
  project: Project;
  active: CTAConfig;
  update: (p: DeepPartial<CTAConfig>) => void;
  replace: (c: CTAConfig, label: string) => void;
  addVariants: (vs: CTAConfig[]) => void;
  select: (id: string) => void;
  setPlan: (p: Partial<Project['plan']>) => void;
  setResults: (r: Project['results']) => void;
  weights: Weights;
  onFullMode: () => void;
}

const STEPS = [
  { id: 'start', title: 'Start', hint: 'Describe it or pick a template' },
  { id: 'design', title: 'Design', hint: 'Words, look and placement' },
  { id: 'review', title: 'Review', hint: 'Score and quick fixes' },
  { id: 'test', title: 'Test', hint: 'Compare or test with people' },
  { id: 'export', title: 'Export', hint: 'Code and reports' },
] as const;
type StepId = (typeof STEPS)[number]['id'];

export function GuidedFlow(api: GuidedApi) {
  const [step, setStep] = useState<StepId>('start');
  const idx = STEPS.findIndex((s) => s.id === step);
  const go = (d: number) => { const n = STEPS[idx + d]; if (n) { setStep(n.id); const m = document.getElementById('guided-main'); if (m) m.scrollTop = 0; } };
  const ev = useMemo(() => evaluate(api.active, api.weights), [api.active, api.weights]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <nav aria-label="Steps" className="border-b border-border bg-card">
        <ol className="mx-auto flex max-w-5xl items-stretch gap-1 overflow-x-auto px-3">
          {STEPS.map((s, i) => (
            <li key={s.id} className="flex-1">
              <button type="button" onClick={() => setStep(s.id)} aria-current={step === s.id ? 'step' : undefined}
                className={cx('flex w-full min-w-[120px] items-center gap-2 border-b-2 px-2 py-2.5 text-left focus:outline-none focus-visible:bg-primary-soft', step === s.id ? 'border-primary' : 'border-transparent hover:bg-hover')}>
                <span className={cx('grid h-6 w-6 flex-none place-items-center rounded-full text-xs font-bold', step === s.id ? 'bg-primary text-ink-50' : i < idx ? 'bg-ink-800 text-ink-50' : 'bg-muted text-subtle-foreground')}>{i < idx ? '✓' : i + 1}</span>
                <span className="min-w-0"><span className={cx('block text-sm font-semibold', step === s.id ? 'text-foreground' : 'text-subtle-foreground')}>{s.title}</span><span className="hidden truncate text-2xs text-muted-foreground md:block">{s.hint}</span></span>
              </button>
            </li>
          ))}
        </ol>
      </nav>

      <div id="guided-main" className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx('mx-auto px-4 py-5', step === 'design' || step === 'test' ? 'max-w-7xl' : 'max-w-5xl')}>
          {step === 'start' && <StartStep api={api} onDone={() => setStep('design')} />}
          {step === 'design' && <DesignStep api={api} score={ev.overall} draft={!!ev.draft?.length} issues={ev.findings.length} onReview={() => setStep('review')} />}
          {step === 'review' && <ReviewStep api={api} />}
          {step === 'test' && <TestStep api={api} />}
          {step === 'export' && <ExportStep api={api} />}
        </div>
      </div>

      <footer className="border-t border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 py-2.5">
          <Btn onClick={() => go(-1)} disabled={idx === 0} className="whitespace-nowrap">← Back</Btn>
          <span className="hidden text-xs text-muted-foreground sm:inline">Step {idx + 1} of {STEPS.length} · <span className="font-medium text-subtle-foreground">{api.active.name}</span> · score {ev.overall}</span>
          <div className="ml-auto">{idx < STEPS.length - 1 ? <Btn variant="primary" className="whitespace-nowrap" onClick={() => go(1)}>Next: {STEPS[idx + 1].title} →</Btn> : <Btn variant="primary" onClick={() => setStep('start')}>Start another CTA</Btn>}</div>
        </div>
      </footer>
    </div>
  );
}

function H({ title, sub }: { title: string; sub?: string }) {
  return <div className="mb-4"><h2 className="text-2xl font-bold tracking-tight">{title}</h2>{sub && <p className="mt-1 max-w-2xl text-base text-subtle-foreground">{sub}</p>}</div>;
}
function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('rounded-xl border border-border bg-card p-4', className)}>{children}</div>;
}

// ---------------------------------------------------------------- Step 1
const EXAMPLES = [
  'Open a bank account in a mobile banking app, for first-time users',
  'Add to cart on a fashion product page',
  'Free trial button on a SaaS landing page',
  'Newsletter sign-up for a news site',
];

function StartStep({ api, onDone }: { api: GuidedApi; onDone: () => void }) {
  const [prompt, setPrompt] = useState('');
  const create = (text: string) => { const r = generate(text); api.replace({ ...r.config, id: api.active.id, name: api.active.name }, 'Created from your description'); onDone(); };
  return (
    <>
      <H title="What are you making?" sub="Pick one way to begin. You can change everything in the next step." />
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card>
          <h3 className="text-lg font-semibold">Describe it in your own words</h3>
          <p className="mb-2 text-sm text-subtle-foreground">Say what the button is for, where it appears and who sees it.</p>
          <label className="sr-only" htmlFor="g-prompt">Describe your button</label>
          <textarea id="g-prompt" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. A button to book a table on a restaurant’s mobile website" className="w-full rounded-lg border border-border-strong p-3 text-lg focus:border-primary focus:outline-none focus:ring-4 focus:ring-ring/20" />
          <div className="mt-2 flex flex-wrap gap-1.5">{EXAMPLES.map((e) => <button key={e} type="button" onClick={() => setPrompt(e)} className="rounded-full border border-border px-2.5 py-1 text-xs text-subtle-foreground hover:border-primary">{e}</button>)}</div>
          <button type="button" disabled={!prompt.trim()} onClick={() => create(prompt)} className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-primary px-5 text-lg font-semibold text-white hover:bg-primary/90 focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/40 disabled:opacity-40"><Icon d={I.wand} size={16} />Create my button</button>
        </Card>
        <Card>
          <h3 className="text-lg font-semibold">…or start from a template</h3>
          <ul className="mt-2 space-y-2">
            {BUILT_IN_PRESETS.filter((p) => p.id !== 'dark-pattern').map((p) => { const c = fromPreset(p); return (
              <li key={p.id} className="relative flex items-center gap-3 rounded-lg border border-border p-2.5 hover:border-primary hover:bg-primary-soft/40 focus-within:ring-2 focus-within:ring-ring">
                {/* The live button preview is decoration: kept outside the real button and inert, so no control sits inside another. */}
                <span className="pointer-events-none w-[150px] flex-none overflow-hidden" aria-hidden="true" {...{ inert: '' }}><span className="block origin-left scale-75"><CTAButton config={c} showSupporting={false} tabIndex={-1} /></span></span>
                <button type="button" onClick={() => { api.replace({ ...c, id: api.active.id, name: api.active.name }, `Template: ${p.name}`); onDone(); }} className="min-w-0 text-left after:absolute after:inset-0 after:rounded-lg after:content-[''] focus:outline-none">
                  <span className="block text-sm font-medium">{p.name}</span><span className="block text-xs text-muted-foreground">{p.description}</span>
                </button>
              </li>); })}
          </ul>
        </Card>
      </div>
      <p className="mt-4 text-sm text-subtle-foreground">Already working on one? <button type="button" onClick={onDone} className="font-medium text-primary-text underline">Continue with “{api.active.copy.label}”</button></p>
    </>
  );
}

// ---------------------------------------------------------------- Step 2
const SWATCHES = ['#2853e0', '#15803d', '#111318', '#6d28d9', '#c2410c', '#b42318', '#0f766e'];
const SIZES = { S: { height: 40, fontSize: 14, padX: 16, padY: 8 }, M: { height: 48, fontSize: 16, padX: 24, padY: 12 }, L: { height: 56, fontSize: 18, padX: 28, padY: 14 } } as const;

function Q({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="space-y-1.5"><p className="text-sm font-medium text-foreground">{label}</p>{children}{hint && <p className="text-xs text-muted-foreground">{hint}</p>}</div>;
}
const sel = 'h-10 w-full rounded-lg border border-border-strong bg-card px-3 text-base focus:border-primary focus:outline-none focus:ring-4 focus:ring-ring/20';

function DesignStep({ api, score, draft, issues, onReview }: { api: GuidedApi; score: number; draft: boolean; issues: number; onReview: () => void }) {
  const c = api.active;
  const [vp, setVp] = useState<Viewport>(() => (typeof window !== 'undefined' && window.innerWidth < 700 ? 'mobile' : viewportFor(c)));
  const [part, setPart] = useState<'words' | 'look' | 'situation'>('words');
  const scenario = pickScenario(c);
  const sc = SCENARIOS.find((s) => s.id === scenario)!;
  const settings: SimSettings = { scenario, viewport: vp, theme: 'light', headline: sc.defaults.headline, body: sc.defaults.body, competing: c.context.competingActions > 0, locale: c.copy.locale, reducedMotion: false, triggers: false, showHidden: false };
  const alts = analyzeCopy(c).alternatives;
  const size = (Object.entries(SIZES).find(([, v]) => v.height === c.visual.height)?.[0] ?? 'custom') as keyof typeof SIZES | 'custom';
  const corner = c.visual.radius >= 99 ? 'pill' : c.visual.radius <= 3 ? 'square' : 'rounded';
  const setColour = (bg: string) => api.update({ visual: c.visual.variant === 'solid' ? { bg, borderColor: bg, fg: bestTextOn(bg), focusColor: darken(bg, 0.3), gradient: { ...c.visual.gradient, enabled: false } } : { bg, borderColor: bg, fg: bg, focusColor: darken(bg, 0.3) } });
  const band = scoreBand(score, draft);

  return (
    <div className="grid gap-5 lg:grid-cols-[400px_minmax(0,1fr)]">
      <div className="space-y-4">
        <H title="Design your button" />
        <Segmented label="Design section" value={part} onChange={setPart} options={[{ value: 'words', label: '1 · Words' }, { value: 'look', label: '2 · Look' }, { value: 'situation', label: '3 · Situation' }]} />
        {part === 'words' && <Card className="space-y-4">
          <Q label="Button text" hint="Start with a verb and say what happens, e.g. “Book a table”.">
            <input aria-label="Button text" className={sel} value={c.copy.label} onChange={(e) => api.update({ copy: { label: e.target.value } })} />
            {alts.length > 0 && <div className="flex flex-wrap items-center gap-1.5"><span className="text-xs text-muted-foreground">Ideas:</span>{alts.slice(0, 3).map((a) => <button key={a} type="button" onClick={() => api.update({ copy: { label: a } })} className="rounded-full border border-border px-2.5 py-0.5 text-xs hover:border-primary">{a}</button>)}</div>}
          </Q>
          <Q label="Small print under the button (optional)" hint="Remove doubts: price, effort, how to cancel.">
            <input aria-label="Small print" className={sel} value={c.copy.supporting} placeholder="e.g. No credit card required" onChange={(e) => api.update({ copy: { supporting: e.target.value } })} />
          </Q>
        </Card>}
        {part === 'look' && <Card className="space-y-4">
          <Q label="Style"><Segmented label="Style" value={c.visual.variant === 'solid' ? 'solid' : c.visual.variant === 'outline' ? 'outline' : 'text'} onChange={(v) => api.update({ visual: v === 'solid' ? { variant: 'solid', fg: bestTextOn(c.visual.bg) } : v === 'outline' ? { variant: 'outline', borderWidth: 2, fg: c.visual.bg, borderColor: c.visual.bg } : { variant: 'text', fg: c.visual.bg } })} options={[{ value: 'solid', label: 'Filled' }, { value: 'outline', label: 'Outline' }, { value: 'text', label: 'Text link' }]} /></Q>
          <Q label="Colour">
            <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Colour">
              {SWATCHES.map((s) => <button key={s} type="button" role="radio" aria-checked={c.visual.bg.toLowerCase() === s} aria-label={s} onClick={() => setColour(s)} className={cx('h-9 w-9 rounded-full ring-offset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', c.visual.bg.toLowerCase() === s && 'ring-2 ring-ink-900')} style={{ background: s }} />)}
              <label className="flex items-center gap-1.5 text-xs text-subtle-foreground">Custom<input type="color" value={c.visual.bg} onChange={(e) => setColour(e.target.value)} className="h-9 w-10 cursor-pointer rounded border border-border" /></label>
            </div>
          </Q>
          <div className="grid grid-cols-2 gap-4">
            <Q label="Size"><Segmented label="Size" value={size === 'custom' ? 'M' : size} onChange={(s) => api.update({ visual: { ...SIZES[s], minTarget: Math.max(c.visual.minTarget, 44) } })} options={[{ value: 'S', label: 'S' }, { value: 'M', label: 'M' }, { value: 'L', label: 'L' }]} /></Q>
            <Q label="Corners"><Segmented label="Corners" value={corner} onChange={(v) => api.update({ visual: { radius: v === 'pill' ? 999 : v === 'square' ? 2 : 10 } })} options={[{ value: 'square', label: 'Square' }, { value: 'rounded', label: 'Round' }, { value: 'pill', label: 'Pill' }]} /></Q>
          </div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={c.visual.layout === 'full'} onChange={(e) => api.update({ visual: { layout: e.target.checked ? 'full' : 'content' } })} />Stretch to full width</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-primary" checked={c.visual.icon !== 'none'} onChange={(e) => api.update({ visual: { icon: e.target.checked ? 'arrow-right' : 'none', iconPos: 'right' } })} />Show an arrow icon</label>
        </Card>}
        {part === 'situation' && <Card className="space-y-4">
          <Q label="What should the button do?"><select aria-label="Purpose" className={sel} value={c.context.purpose} onChange={(e) => api.update({ context: { purpose: e.target.value as Purpose } })}>{Object.entries(PURPOSE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Q>
          <Q label="Where will it appear?"><select aria-label="Platform" className={sel} value={c.context.platform} onChange={(e) => { const platform = e.target.value as Platform; api.update({ context: { platform } }); }}>{Object.entries(PLATFORM_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Q>
          <Q label="Position on the page"><select aria-label="Placement" className={sel} value={c.context.placement} onChange={(e) => api.update({ context: { placement: e.target.value as Placement } })}>{Object.entries(PLACEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Q>
          <Q label="Who will see it?"><Segmented label="Visitor type" value={c.context.user.visitor} onChange={(visitor) => api.update({ context: { user: { ...c.context.user, visitor } } })} options={[{ value: 'first-time', label: 'New visitors' }, { value: 'returning', label: 'Returning visitors' }]} /></Q>
          <Q label="How ready are they to act?"><Segmented label="Intent" value={c.context.user.intent} onChange={(intent) => api.update({ context: { user: { ...c.context.user, intent } } })} options={[{ value: 'low', label: 'Just browsing' }, { value: 'medium', label: 'Interested' }, { value: 'high', label: 'Ready' }]} /></Q>
        </Card>}
        <p className="text-xs text-muted-foreground">Need states, triggers, animation or more? <button type="button" onClick={api.onFullMode} className="font-medium text-primary-text underline">Open the full workspace</button>. Your work carries over.</p>
      </div>

      <div className="min-w-0 space-y-3 lg:sticky lg:top-0 lg:self-start">
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <span className="text-sm font-medium text-subtle-foreground">Live preview</span>
          <Segmented size="xs" label="Device" value={vp} onChange={setVp} options={[{ value: 'desktop', label: 'Desktop' }, { value: 'tablet', label: 'Tablet' }, { value: 'mobile', label: 'Mobile' }]} />
          <span className="text-xs text-muted-foreground">Shown in: {sc.name}. Click the button to try it.</span>
          <button type="button" onClick={onReview} className={cx('ml-auto flex items-center gap-2 rounded-full px-3 py-1 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', band.tone === 'good' ? 'bg-success-100 text-success-text' : band.tone === 'ok' ? 'bg-lime-100 text-lime-900' : band.tone === 'warn' ? 'bg-warning-100 text-warning-text' : 'bg-danger-100 text-destructive-text')}>
            Score {score}{issues > 0 ? ` · ${issues} suggestion${issues > 1 ? 's' : ''}` : ' · no issues'} →
          </button>
        </div>
        <Simulator config={c} settings={settings} compact maxHeight={620} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- Step 3
function ReviewStep({ api }: { api: GuidedApi }) {
  const c = api.active;
  const ev = useMemo(() => evaluate(c, api.weights), [c, api.weights]);
  const fixed = useMemo(() => applyAllFixes(c, api.weights), [c, api.weights]);
  const fixedScore = useMemo(() => evaluate(fixed.config, api.weights).overall, [fixed, api.weights]);
  const checks = accessibilityChecks(c);
  const fails = checks.filter((x) => x.status === 'fail' || x.status === 'warn');
  const [more, setMore] = useState(false);
  const [why, setWhy] = useState(false);
  const band = scoreBand(ev.overall, !!ev.draft?.length);
  const shown = more ? ev.findings : ev.findings.slice(0, 4);
  return (
    <>
      <H title="How good is it?" sub="A quick check against accessibility standards, platform guidelines and usability research. It rates the design; it doesn’t predict clicks." />
      <div className="grid gap-4 md:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="text-center">
          <div className={cx('mx-auto grid h-28 w-28 place-items-center rounded-full border-[10px] text-4xl font-bold tabular-nums', band.tone === 'good' ? 'border-success-500' : band.tone === 'ok' ? 'border-lime-500' : band.tone === 'warn' ? 'border-warning-500' : 'border-danger-500')} role="img" aria-label={`Score ${ev.overall} out of 100`}>{ev.overall}</div>
          <p className="mt-2 text-lg font-semibold">{band.label}</p>
          <div className="my-3 rounded-lg bg-card-2 p-3"><CTAButton config={c} showSupporting={false} /></div>
          {fixed.applied.length > 0 ? <button type="button" onClick={() => api.replace(fixed.config, `Fixed ${fixed.applied.length} issues`)} className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-base font-semibold text-white hover:bg-primary/90 focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/40"><Icon d={I.wand} size={15} />Fix all ({ev.overall} → {fixedScore})</button>
            : <p className="text-sm text-success-text">Nothing left to fix automatically.</p>}
          <p className="mt-2 text-2xs text-muted-foreground">You can undo any fix with Ctrl/⌘ Z.</p>
        </Card>
        <div className="space-y-4">
          <Card>
            <h3 className="mb-2 text-lg font-semibold">{ev.findings.length ? `${ev.findings.length} suggestion${ev.findings.length > 1 ? 's' : ''}, most important first` : 'No suggestions. Nice work.'}</h3>
            <ul className="space-y-2">
              {shown.map((f) => (
                <li key={f.ruleId} className="flex items-start gap-3 rounded-lg border border-border p-3">
                  <span aria-hidden="true" className={cx('mt-1 h-2.5 w-2.5 flex-none rounded-full', f.severity === 'critical' ? 'bg-destructive' : f.severity === 'high' ? 'bg-orange-500' : f.severity === 'medium' ? 'bg-yellow-500' : 'bg-ink-300')} />
                  <div className="min-w-0 flex-1"><p className="text-base font-medium">{f.title}<span className="sr-only"> ({f.severity})</span></p><p className="text-sm text-subtle-foreground">{f.suggestion}</p></div>
                  {f.fix && <Btn onClick={() => api.replace(f.fix!(c), f.fixLabel || 'Fixed')}>{f.fixLabel ?? 'Fix'}</Btn>}
                </li>
              ))}
            </ul>
            {ev.findings.length > 4 && <button type="button" onClick={() => setMore(!more)} className="mt-2 text-sm font-medium text-primary-text underline">{more ? 'Show fewer' : `Show ${ev.findings.length - 4} more`}</button>}
          </Card>
          <Card>
            <h3 className="text-lg font-semibold">Accessibility: {checks.length - fails.length} of {checks.length} checks pass</h3>
            {fails.length ? <ul className="mt-2 space-y-1 text-sm">{fails.map((f) => <li key={f.id} className="flex gap-2"><span className={f.status === 'fail' ? 'text-destructive-text' : 'text-warning-text'} aria-hidden="true">{f.status === 'fail' ? '✕' : '!'}</span>{f.name}{f.value ? ` (${f.value})` : ''}</li>)}</ul> : <p className="mt-1 text-sm text-success-text">All automated WCAG 2.2 checks pass. Still try it with a keyboard and a screen reader.</p>}
          </Card>
          <Card>
            <button type="button" aria-expanded={why} onClick={() => setWhy(!why)} className="flex w-full items-center justify-between text-left text-lg font-semibold">Advice for this situation <span className="text-sm font-normal text-primary-text">{why ? 'Hide' : 'Show'}</span></button>
            {why && <dl className="mt-3 space-y-2 text-sm">{advise(c).map((a) => <div key={a.q}><dt className="font-semibold">{a.q === 'Next' ? 'After the click' : a.q}</dt><dd className="text-subtle-foreground">{a.text}</dd></div>)}</dl>}
          </Card>
          <details className="rounded-xl border border-border bg-card p-4"><summary className="cursor-pointer text-lg font-semibold">Score breakdown</summary>
            <ul className="mt-3 space-y-1.5">{ev.categories.map((cs) => <li key={cs.category} className="grid grid-cols-[1fr_120px_32px] items-center gap-2 text-sm"><span>{CATEGORIES.find((x) => x.id === cs.category)!.label}</span><span className="h-2 rounded-full bg-muted"><span className={cx('block h-full rounded-full', cs.score >= 85 ? 'bg-success' : cs.score >= 60 ? 'bg-yellow-500' : 'bg-destructive')} style={{ width: `${cs.score}%` }} /></span><span className="text-right tabular-nums">{cs.score}</span></li>)}</ul>
          </details>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- Step 4
function TestStep({ api }: { api: GuidedApi }) {
  const [open, setOpen] = useState<null | 'compare' | 'people' | 'abplan'>(null);
  const p = api.project;
  const settings: SimSettings = { scenario: pickScenario(api.active), viewport: 'mobile', theme: 'light', headline: '', body: '', competing: false, locale: 'en', reducedMotion: false, triggers: false, showHidden: false };
  const sc = SCENARIOS.find((s) => s.id === settings.scenario)!;
  settings.headline = sc.defaults.headline; settings.body = sc.defaults.body;
  const ensureB = () => { if (p.variants.length < 2) { const b = mergeCTA(clone(api.active), { name: '', copy: { label: analyzeCopy(api.active).alternatives[0] ?? api.active.copy.label } }); api.addVariants([b]); } };
  const options = [
    { id: 'compare' as const, title: 'Compare two versions', text: 'See two versions side by side with their scores and differences.', action: () => { ensureB(); setOpen('compare'); } },
    { id: 'people' as const, title: 'Test with real people', text: 'Give someone a task and measure how they find, click and complete it.', action: () => setOpen('people') },
    { id: 'abplan' as const, title: 'Plan a live A/B test', text: 'Work out how many visitors and days you need, then analyse the results.', action: () => setOpen('abplan') },
  ];
  if (open) {
    const o = options.find((x) => x.id === open)!;
    return (
      <>
        <button type="button" onClick={() => setOpen(null)} className="mb-3 text-sm font-medium text-primary-text underline">← All testing options</button>
        <H title={o.title} />
        {open === 'compare' && <CompareView variants={p.variants} activeId={api.active.id} settings={settings} weights={api.weights} onSelect={api.select} onAdd={api.addVariants} />}
        {open === 'people' && <BehaviorWorkspace projectId={p.id} projectName={p.name} variants={p.variants} active={api.active} onApply={api.replace} initialSub="study" sections={['study', 'dashboard', 'reports']} />}
        {open === 'abplan' && <Experiment variants={p.variants} plan={p.plan} onPlan={api.setPlan} results={p.results} onResults={api.setResults} />}
      </>
    );
  }
  return (
    <>
      <H title="Test it" sub="Optional, but it’s the only way to know how real people respond. Pick one." />
      <div className="grid gap-4 md:grid-cols-3">
        {options.map((o) => (
          <button key={o.id} type="button" onClick={o.action} className="rounded-xl border border-border bg-card p-5 text-left hover:border-primary hover:shadow-md focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/30">
            <span className="block text-lg font-semibold">{o.title}</span>
            <span className="mt-1 block text-sm text-subtle-foreground">{o.text}</span>
            <span className="mt-3 inline-block text-sm font-medium text-primary-text">Open →</span>
          </button>
        ))}
      </div>
      {p.variants.length > 1 && <p className="mt-4 text-sm text-subtle-foreground">You have {p.variants.length} versions: {p.variants.map((v) => v.name).join(', ')}.</p>}
    </>
  );
}

// ---------------------------------------------------------------- Step 5
function ExportStep({ api }: { api: GuidedApi }) {
  const c = api.active;
  const [msg, setMsg] = useState('');
  const [all, setAll] = useState(false);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 3000); };
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); flash(`${what} copied`); } catch { flash('Copy was blocked. Use download instead.'); } };
  const actions = [
    { label: 'Copy HTML + CSS', hint: 'Paste into any website', run: () => copy(`<style>\n${cssFor(c)}\n</style>\n${htmlSnippet(c)}`, 'HTML + CSS') },
    { label: 'Copy React component', hint: 'With loading, success and error states', run: () => copy(reactComponent(c), 'React component') },
    { label: 'Download a demo page', hint: 'A working HTML file', run: async () => flash(await download(fileName(c, 'html'), htmlDocument(c), 'text/html')) },
    { label: 'Download the report', hint: 'Score, issues and advice (Markdown)', run: async () => flash(await download(fileName(c, 'evaluation.md'), evaluationReport(c, evaluate(c, api.weights)), 'text/markdown')) },
  ];
  return (
    <>
      <H title="Take it with you" sub="Your button is ready. Copy the code or download it." />
      <div className="grid gap-4 md:grid-cols-[280px_minmax(0,1fr)]">
        <Card className="grid place-items-center bg-card-2 py-8"><CTAButton config={c} /></Card>
        <div className="grid gap-3 sm:grid-cols-2">
          {actions.map((a) => <button key={a.label} type="button" onClick={a.run} className="rounded-xl border border-border bg-card p-4 text-left hover:border-primary focus:outline-none focus-visible:ring-4 focus-visible:ring-ring/30"><span className="block text-lg font-semibold">{a.label}</span><span className="text-sm text-subtle-foreground">{a.hint}</span></button>)}
        </div>
      </div>
      <p role="status" aria-live="polite" className="mt-2 h-5 text-sm text-success-text">{msg}</p>
      <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="text-sm font-medium text-primary-text underline">{all ? 'Hide all formats' : 'More formats: Tailwind, design tokens, SVG/PNG, specs, accessibility report…'}</button>
      {all && <div className="mt-3"><ExportPanel config={c} variants={api.project.variants} weights={api.weights} plan={api.project.plan} projectId={api.project.id} /></div>}
    </>
  );
}
