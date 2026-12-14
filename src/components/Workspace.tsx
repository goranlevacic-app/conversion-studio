import { useRef, useState } from 'react';
import type { CTAConfig, Placement, Weights } from '../engine/types';
import { Simulator, type SimSettings } from './Simulator';
import { SCENARIOS, THEMES } from '../scenarios/scenarios';
import { CTAButton, type ForcedState } from './CTAButton';
import { Btn, Icon, I, Segmented, Toggle, cx } from './ui';
import { evaluate } from '../engine/scoring';
import { diffConfigs } from '../engine/export';
import { mergeCTA, uid } from '../engine/defaults';

const PLACEMENT_LABEL: Record<string, string> = { hero: 'Hero', header: 'Header', 'product-card': 'Product card', pdp: 'Product page', pricing: 'Pricing', form: 'Form', modal: 'Modal', 'sticky-footer': 'Sticky footer', fab: 'FAB', sidebar: 'Sidebar', inline: 'Inline', checkout: 'Checkout', 'empty-state': 'Empty state', notification: 'Notification', onboarding: 'Onboarding' };

export function PreviewToolbar({ s, set, onTheme, onUpload }: { s: SimSettings; set: (p: Partial<SimSettings>) => void; onTheme: (t: 'light' | 'dark') => void; onUpload: (dataUrl: string) => void }) {
  const [edit, setEdit] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor="scn">Scenario</label>
        <select id="scn" value={s.scenario} onChange={(e) => set({ scenario: e.target.value })} className="h-7 rounded-md border border-border bg-card px-2 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-ring/30">
          {SCENARIOS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          <option value="custom">Custom screenshot…</option>
        </select>
        <Segmented label="Viewport" value={s.viewport} onChange={(viewport) => set({ viewport })} options={[{ value: 'desktop', label: 'Desktop' }, { value: 'tablet', label: 'Tablet' }, { value: 'mobile', label: 'Mobile' }]} />
        <Segmented label="Theme" value={s.theme} onChange={(t) => { set({ theme: t }); onTheme(t); }} options={[{ value: 'light', label: <Icon d={I.sun} size={13} />, title: 'Light theme' }, { value: 'dark', label: <Icon d={I.moon} size={13} />, title: 'Dark theme' }]} />
        {s.scenario === 'custom' && <><input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; const r = new FileReader(); r.onload = () => onUpload(String(r.result)); r.readAsDataURL(f); }} /><Btn size="xs" onClick={() => file.current?.click()}><Icon d={I.upload} size={12} />Upload screenshot</Btn></>}
        <Btn size="xs" variant="ghost" aria-pressed={edit} onClick={() => setEdit(!edit)}>Edit surrounding content</Btn>
        <div className="ml-auto flex flex-wrap items-center gap-3 text-xs">
          <MiniToggle label="Triggers" checked={s.triggers} onChange={(triggers) => set({ triggers })} title="When off, the CTA is always shown" />
          <MiniToggle label="Competing CTA" checked={s.competing} onChange={(competing) => set({ competing })} />
          <MiniToggle label="Reduced motion" checked={s.reducedMotion} onChange={(reducedMotion) => set({ reducedMotion })} title="Simulate prefers-reduced-motion" />
        </div>
      </div>
      {edit && (
        <div className="grid gap-2 rounded-md border border-border bg-card p-2 md:grid-cols-2">
          <label className="text-2xs font-medium text-muted-foreground">Headline<input className="mt-0.5 w-full rounded border border-border px-2 py-1 text-xs text-foreground" value={s.headline} onChange={(e) => set({ headline: e.target.value })} /></label>
          <label className="text-2xs font-medium text-muted-foreground">Body text<input className="mt-0.5 w-full rounded border border-border px-2 py-1 text-xs text-foreground" value={s.body} onChange={(e) => set({ body: e.target.value })} /></label>
          <div className="md:col-span-2"><Toggle label="Show placeholder where a hidden CTA would appear" checked={s.showHidden} onChange={(showHidden) => set({ showHidden })} /></div>
        </div>
      )}
    </div>
  );
}

function MiniToggle({ label, checked, onChange, title }: { label: string; checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-subtle-foreground" title={title}>
      <input type="checkbox" className="h-3.5 w-3.5 accent-primary" checked={checked} onChange={(e) => onChange(e.target.checked)} />{label}
    </label>
  );
}

const STATES: ForcedState[] = ['default', 'hover', 'pressed', 'focus', 'disabled', 'loading', 'success', 'error'];

export function StatesGallery({ config, locale, reducedMotion }: { config: CTAConfig; locale: string; reducedMotion: boolean }) {
  const surfaces = [{ n: 'Configured surface', bg: config.visual.surfaceBg, fg: config.visual.surfaceBg === THEMES.dark.page ? THEMES.dark.text : '#1a1d24' }, { n: 'Light', bg: THEMES.light.page, fg: THEMES.light.text }, { n: 'Dark', bg: THEMES.dark.page, fg: THEMES.dark.text }].filter((sf, i) => i === 0 || sf.bg.toLowerCase() !== config.visual.surfaceBg.toLowerCase());
  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-border bg-card p-4">
        <p className="mb-2 text-xs font-semibold text-foreground">Interactive: click, Tab to focus, Enter/Space to activate</p>
        <div className="rounded-md p-6" style={{ background: config.visual.surfaceBg }}><CTAButton config={config} locale={locale} simulateReducedMotion={reducedMotion} /></div>
      </div>
      {surfaces.map((sf) => (
        <div key={sf.n} className="rounded-lg border border-border bg-card">
          <p className="border-b border-border px-3 py-1.5 text-2xs font-semibold text-subtle-foreground">{sf.n} <span className="font-mono font-normal text-muted-foreground">{sf.bg}</span></p>
          <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4" style={{ background: sf.bg, color: sf.fg }}>
            {STATES.map((st) => (
              <div key={st} className="flex min-w-0 flex-col items-start gap-2">
                <span className="text-2xs font-semibold uppercase tracking-wide opacity-60">{st}</span>
                <CTAButton config={sf.n === 'Configured surface' ? config : mergeCTA(config, { visual: { surfaceBg: sf.bg } })} forced={st} locale={locale} showSupporting={false} tabIndex={-1} simulateReducedMotion={reducedMotion} />
              </div>
            ))}
          </div>
        </div>
      ))}
      <p className="text-2xs text-muted-foreground">Forced states are static renders for review and are removed from tab order. Text colour on dark surfaces is not auto-adjusted, so use it to spot theme issues.</p>
    </div>
  );
}

export function CompareView({ variants, activeId, settings, weights, onSelect, onAdd }: { variants: CTAConfig[]; activeId: string; settings: SimSettings; weights: Weights; onSelect: (id: string) => void; onAdd: (vs: CTAConfig[]) => void }) {
  const [ids, setIds] = useState<string[]>(() => variants.slice(0, 3).map((v) => v.id));
  const chosen = ids.map((id) => variants.find((v) => v.id === id)).filter(Boolean) as CTAConfig[];
  const shown = chosen.length >= 1 ? chosen : variants.slice(0, 2);
  const base = shown[0];
  const active = variants.find((v) => v.id === activeId)!;
  const placementAlts = (['hero', 'inline', 'sticky-footer', 'modal', 'header'] as Placement[]).filter((p) => p !== active.context.placement).slice(0, 2);
  const scores = shown.map((v) => evaluate(v, weights));
  const best = Math.max(...scores.map((s) => s.overall));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-medium text-subtle-foreground">Compare (up to 3):</span>
        {variants.map((v) => { const on = ids.includes(v.id); return (
          <button key={v.id} type="button" aria-pressed={on} onClick={() => setIds(on ? ids.filter((x) => x !== v.id) : [...ids, v.id].slice(-3))} className={cx('rounded-full border px-2.5 py-0.5 text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', on ? 'border-primary bg-primary-soft text-primary-text' : 'border-border bg-card text-subtle-foreground')}>{v.name}</button>); })}
        <Btn size="xs" className="ml-auto" onClick={() => { const nv = placementAlts.map((p) => { const x = mergeCTA(active, { name: `${active.name} @ ${PLACEMENT_LABEL[p]}`, context: { placement: p }, trigger: p === 'modal' ? { dismissible: true, frequencyCap: 1, rules: [{ id: uid(), type: 'scroll-depth', op: 'gte', value: 50 }] } : {} }); x.id = uid(); return x; }); onAdd(nv); setIds([active.id, ...nv.map((x) => x.id)]); }}>Compare placements of {active.name}</Btn>
      </div>
      <div className="rounded-md bg-warning-50 px-3 py-1.5 text-2xs text-warning-text border border-warning-200">Simulated heuristic comparison. These scores are <strong>not</strong> experiment results. Use the Experiment tab to plan a test and analyse real data.</div>
      <div className={cx('grid gap-3', shown.length === 3 ? 'lg:grid-cols-3' : shown.length === 2 ? 'md:grid-cols-2' : '')}>
        {shown.map((v, i) => (
          <div key={v.id} className={cx('rounded-lg border bg-card p-2', v.id === activeId ? 'border-primary' : 'border-border')}>
            <div className="mb-2 flex items-center justify-between gap-2">
              <button type="button" className="truncate text-xs font-semibold text-foreground hover:underline" onClick={() => onSelect(v.id)} title="Edit this variant">{v.name}</button>
              <span className={cx('rounded px-1.5 py-0.5 text-xs font-bold tabular-nums', scores[i].overall === best ? 'bg-success-100 text-success-text' : 'bg-muted text-subtle-foreground')}>{scores[i].overall}</span>
            </div>
            <Simulator config={v} settings={{ ...settings, viewport: shown.length > 1 && settings.viewport === 'desktop' ? 'mobile' : settings.viewport, triggers: false }} compact maxHeight={520} />
            <ul className="mt-2 space-y-0.5 text-2xs">
              {scores[i].categories.map((cs) => { const b = scores[0].categories.find((x) => x.category === cs.category)!.score; return <li key={cs.category} className="flex justify-between"><span className="text-muted-foreground">{cs.category}</span><span className={cx('tabular-nums', i > 0 && cs.score > b && 'font-semibold text-success-text', i > 0 && cs.score < b && 'font-semibold text-destructive-text')}>{cs.score}</span></li>; })}
            </ul>
            {i > 0 && base && (
              <details className="mt-2 text-2xs" open>
                <summary className="cursor-pointer font-medium text-subtle-foreground">Differences vs {base.name}</summary>
                <ul className="mt-1 space-y-0.5">{diffConfigs(base, v).slice(0, 14).map((d) => <li key={d.path} className="break-words"><span className="font-mono text-muted-foreground">{d.path}</span>: <span className="bg-danger-50 text-destructive-text line-through">{d.a}</span> → <span className="bg-success-50 text-success-text">{d.b}</span></li>)}{diffConfigs(base, v).length === 0 && <li className="text-muted-foreground">Identical configuration</li>}</ul>
              </details>
            )}
            {scores[i].findings.slice(0, 3).length > 0 && <div className="mt-2"><p className="text-2xs font-medium text-subtle-foreground">Top issues</p><ul className="list-disc pl-4 text-2xs text-subtle-foreground">{scores[i].findings.slice(0, 3).map((f) => <li key={f.ruleId}>{f.title}</li>)}</ul></div>}
          </div>
        ))}
      </div>
    </div>
  );
}
