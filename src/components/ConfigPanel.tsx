import { useState } from 'react';
import type { CTAConfig, TriggerType, A11yNeed } from '../engine/types';
import type { DeepPartial } from '../engine/defaults';
import { uid } from '../engine/defaults';
import { Section, Select, Range, Color, Toggle, Text, Segmented, Btn, Icon, I, cx } from './ui';
import { analyzeCopy } from '../engine/copy';
import { TRIGGER_META } from '../engine/triggers';
import { ICON_NAMES } from '../engine/icons';
import { bestTextOn, contrast } from '../engine/color';
import { evaluate } from '../engine/scoring';
import { mergeCTA } from '../engine/defaults';

const PURPOSES = ['purchase', 'lead', 'registration', 'subscription', 'download', 'booking', 'contact', 'navigation', 'discovery', 'trial', 'activation', 'onboarding', 'account', 'confirmation', 'destructive'] as const;
const PLATFORMS = [{ value: 'desktop-web', label: 'Desktop website' }, { value: 'mobile-web', label: 'Mobile website' }, { value: 'tablet', label: 'Tablet' }, { value: 'native-mobile', label: 'Native mobile app' }, { value: 'saas', label: 'SaaS application' }, { value: 'ecommerce', label: 'E-commerce platform' }, { value: 'landing', label: 'Landing page' }, { value: 'email', label: 'Email campaign' }, { value: 'dashboard', label: 'Dashboard' }, { value: 'kiosk', label: 'Digital kiosk' }] as const;
const PLACEMENTS = [{ value: 'hero', label: 'Hero section' }, { value: 'header', label: 'Navigation header' }, { value: 'product-card', label: 'Product card' }, { value: 'pdp', label: 'Product detail page' }, { value: 'pricing', label: 'Pricing table' }, { value: 'form', label: 'Form' }, { value: 'modal', label: 'Modal / dialog' }, { value: 'sticky-footer', label: 'Sticky footer' }, { value: 'fab', label: 'Floating action button' }, { value: 'sidebar', label: 'Sidebar' }, { value: 'inline', label: 'Inline content' }, { value: 'checkout', label: 'Checkout flow' }, { value: 'empty-state', label: 'Empty state' }, { value: 'notification', label: 'Notification' }, { value: 'onboarding', label: 'Onboarding screen' }] as const;
const JOURNEYS = ['awareness', 'discovery', 'consideration', 'evaluation', 'decision', 'conversion', 'onboarding', 'retention', 're-engagement'] as const;
const LEVELS = [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Med' }, { value: 'high', label: 'High' }] as const;
const NEEDS: { v: A11yNeed; l: string }[] = [{ v: 'screen-reader', l: 'Screen reader' }, { v: 'low-vision', l: 'Low vision' }, { v: 'motor', l: 'Motor' }, { v: 'reduced-motion', l: 'Reduced motion' }, { v: 'keyboard-only', l: 'Keyboard only' }, { v: 'cognitive', l: 'Cognitive' }];

interface Props { config: CTAConfig; onChange: (p: DeepPartial<CTAConfig>) => void; advanced: boolean; locale: string; onLocale: (l: string) => void }

export function ConfigPanel({ config: c, onChange, advanced, locale, onLocale }: Props) {
  const v = c.visual, ix = c.interaction, cp = c.copy, ctx = c.context, tr = c.trigger;
  const setV = (p: DeepPartial<CTAConfig['visual']>) => onChange({ visual: p });
  const setI = (p: DeepPartial<CTAConfig['interaction']>) => onChange({ interaction: p });
  const setC = (p: DeepPartial<CTAConfig['copy']>) => onChange({ copy: p });
  const setX = (p: DeepPartial<CTAConfig['context']>) => onChange({ context: p });
  const setU = (p: Partial<CTAConfig['context']['user']>) => onChange({ context: { user: { ...ctx.user, ...p } } });
  const setT = (p: DeepPartial<CTAConfig['trigger']>) => onChange({ trigger: p });
  const copy = analyzeCopy(c);
  const copyScore = evaluate(c).categories.find((x) => x.category === 'copy')!.score;

  return (
    <div>
      <Section title="Context & purpose">
        <div className="grid grid-cols-2 gap-2">
          <Select label="CTA purpose" value={ctx.purpose} onChange={(purpose) => setX({ purpose })} options={PURPOSES} />
          <Select label="Journey stage" value={ctx.journey} onChange={(journey) => setX({ journey })} options={JOURNEYS} />
          <Select label="Platform" value={ctx.platform} onChange={(platform) => setX({ platform })} options={PLATFORMS} />
          <Select label="Placement" value={ctx.placement} onChange={(placement) => setX({ placement })} options={PLACEMENTS} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Range label="Primary CTAs in view" value={ctx.primaryCount} min={1} max={6} onChange={(primaryCount) => setX({ primaryCount })} />
          <Range label="Competing actions" value={ctx.competingActions} min={0} max={10} onChange={(competingActions) => setX({ competingActions })} />
        </div>
        <fieldset className="space-y-2 rounded-md border border-border p-2">
          <legend className="px-1 text-2xs font-semibold text-subtle-foreground">Audience (behaviour &amp; context, not demographics)</legend>
          <div className="grid grid-cols-2 gap-x-2 gap-y-2">
            <Row label="Visitor"><Segmented size="xs" label="Visitor" value={ctx.user.visitor} onChange={(visitor) => setU({ visitor })} options={[{ value: 'first-time', label: 'First' }, { value: 'returning', label: 'Returning' }]} /></Row>
            <Row label="Auth"><Segmented size="xs" label="Authentication" value={ctx.user.auth} onChange={(auth) => setU({ auth })} options={[{ value: 'anonymous', label: 'Anon' }, { value: 'authenticated', label: 'Signed in' }]} /></Row>
            <Row label="Intent"><Segmented size="xs" label="Purchase intent" value={ctx.user.intent} onChange={(intent) => setU({ intent })} options={LEVELS} /></Row>
            <Row label="Commitment"><Segmented size="xs" label="Commitment required" value={ctx.user.commitment} onChange={(commitment) => setU({ commitment })} options={LEVELS} /></Row>
            {advanced && <>
              <Row label="Experience"><Segmented size="xs" label="Experience" value={ctx.user.experience} onChange={(experience) => setU({ experience })} options={[{ value: 'new', label: 'New' }, { value: 'experienced', label: 'Expert' }]} /></Row>
              <Row label="Trust"><Segmented size="xs" label="Trust" value={ctx.user.trust} onChange={(trust) => setU({ trust })} options={LEVELS} /></Row>
              <Row label="Familiarity"><Segmented size="xs" label="Familiarity" value={ctx.user.familiarity} onChange={(familiarity) => setU({ familiarity })} options={LEVELS} /></Row>
              <Select label="Input method" value={ctx.user.input} onChange={(input) => setU({ input })} options={['touch', 'mouse', 'keyboard', 'mixed'] as const} />
            </>}
          </div>
          {advanced && (
            <div>
              <p className="mb-1 text-2xs font-medium text-muted-foreground">Accessibility requirements</p>
              <div className="flex flex-wrap gap-1">
                {NEEDS.map((n) => { const on = ctx.user.a11yNeeds.includes(n.v); return (
                  <button key={n.v} type="button" aria-pressed={on} onClick={() => setU({ a11yNeeds: on ? ctx.user.a11yNeeds.filter((x) => x !== n.v) : [...ctx.user.a11yNeeds, n.v] })}
                    className={cx('rounded-full border px-2 py-0.5 text-2xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', on ? 'border-primary bg-primary-soft text-primary-text' : 'border-border text-subtle-foreground')}>{n.l}</button>); })}
              </div>
            </div>
          )}
        </fieldset>
      </Section>

      <Section title="Visual design">
        <div className="grid grid-cols-2 gap-2">
          <Select label="Hierarchy" value={v.hierarchy} onChange={(hierarchy) => setV({ hierarchy })} options={['primary', 'secondary', 'tertiary', 'destructive'] as const} />
          <Select label="Variant" value={v.variant} onChange={(variant) => setV(variant === 'outline' ? { variant, borderWidth: Math.max(2, v.borderWidth), borderColor: v.bg, fg: v.variant === 'solid' ? v.bg : v.fg } : variant === 'solid' ? { variant, fg: bestTextOn(v.bg) } : { variant, fg: v.variant === 'solid' ? v.bg : v.fg })} options={['solid', 'outline', 'ghost', 'text'] as const} />
        </div>
        <div className="flex items-center justify-between">
          <span className="text-2xs font-medium text-muted-foreground">Layout</span>
          <Segmented size="xs" label="Layout" value={v.layout} onChange={(layout) => setV({ layout })} options={[{ value: 'content', label: 'Adaptive' }, { value: 'fixed', label: 'Fixed' }, { value: 'full', label: 'Full width' }]} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Color label={v.variant === 'solid' ? 'Background' : 'Accent'} value={v.bg} onChange={(bg) => setV({ bg, borderColor: v.variant === 'solid' ? bg : v.borderColor })} />
          <Color label="Text" value={v.fg} onChange={(fg) => setV({ fg })} />
        </div>
        <p className="text-2xs text-muted-foreground">Label contrast <strong className={contrast(v.fg, v.variant === 'solid' ? v.bg : v.surfaceBg) >= 4.5 ? 'text-success-text' : 'text-destructive-text'}>{contrast(v.fg, v.variant === 'solid' ? v.bg : v.surfaceBg).toFixed(2)}:1</strong>{v.variant === 'solid' && <> · <button type="button" className="underline" onClick={() => setV({ fg: bestTextOn(v.bg) })}>auto text colour</button></>}</p>
        <div className="grid grid-cols-2 gap-2">
          <Range label="Height" value={v.height} min={24} max={88} onChange={(height) => setV({ height })} unit="px" />
          <Range label="Corner radius" value={Math.min(v.radius, 48)} min={0} max={48} onChange={(radius) => setV({ radius })} unit="px" />
          <Range label="Font size" value={v.fontSize} min={11} max={28} onChange={(fontSize) => setV({ fontSize })} unit="px" />
          <Range label="Font weight" value={v.fontWeight} min={300} max={900} step={100} onChange={(fontWeight) => setV({ fontWeight })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select label="Icon" value={v.icon} onChange={(icon) => setV({ icon })} options={['none', ...ICON_NAMES] as any} />
          <Select label="Shadow / elevation" value={v.shadow} onChange={(shadow) => setV({ shadow })} options={['none', 'sm', 'md', 'lg'] as const} />
        </div>
        {advanced && <>
          {v.layout === 'fixed' && <Range label="Fixed width" value={v.width} min={80} max={600} onChange={(width) => setV({ width })} unit="px" />}
          <div className="grid grid-cols-2 gap-2">
            <Range label="Min touch target" value={v.minTarget} min={16} max={72} onChange={(minTarget) => setV({ minTarget })} unit="px" />
            <Range label="Gap" value={v.gap} min={0} max={24} onChange={(gap) => setV({ gap })} unit="px" />
            <Range label="Padding X" value={v.padX} min={4} max={48} onChange={(padX) => setV({ padX })} unit="px" />
            <Range label="Padding Y" value={v.padY} min={2} max={28} onChange={(padY) => setV({ padY })} unit="px" />
            <Range label="Border width" value={v.borderWidth} min={0} max={6} onChange={(borderWidth) => setV({ borderWidth })} unit="px" />
            <Select label="Border style" value={v.borderStyle} onChange={(borderStyle) => setV({ borderStyle })} options={['solid', 'dashed', 'none'] as const} />
            <Color label="Border colour" value={v.borderColor} onChange={(borderColor) => setV({ borderColor })} />
            <Color label="Surface behind CTA" value={v.surfaceBg} onChange={(surfaceBg) => setV({ surfaceBg })} />
          </div>
          <Toggle label="Gradient fill" checked={v.gradient.enabled} onChange={(enabled) => setV({ gradient: { ...v.gradient, enabled } })} />
          {v.gradient.enabled && <div className="grid grid-cols-2 gap-2"><Color label="Gradient end" value={v.gradient.to} onChange={(to) => setV({ gradient: { ...v.gradient, to } })} /><Range label="Angle" value={v.gradient.angle} min={0} max={360} onChange={(angle) => setV({ gradient: { ...v.gradient, angle } })} unit="°" /></div>}
          <div className="grid grid-cols-2 gap-2">
            <Select label="Font family" value={v.fontFamily} onChange={(fontFamily) => setV({ fontFamily })} options={[{ value: 'Inter, system-ui, sans-serif', label: 'Inter / system' }, { value: 'Georgia, serif', label: 'Georgia (serif)' }, { value: 'ui-monospace, monospace', label: 'Monospace' }, { value: '"Segoe UI", Roboto, sans-serif', label: 'Segoe / Roboto' }]} />
            <Select label="Text case" value={v.textTransform} onChange={(textTransform) => setV({ textTransform })} options={['none', 'uppercase', 'capitalize'] as const} />
            <Range label="Letter spacing" value={v.letterSpacing} min={-0.05} max={0.2} step={0.01} onChange={(letterSpacing) => setV({ letterSpacing })} unit="em" />
            <Range label="Icon size" value={v.iconSize} min={12} max={32} onChange={(iconSize) => setV({ iconSize })} unit="px" />
          </div>
          <div className="flex items-center justify-between"><span className="text-2xs font-medium text-muted-foreground">Icon placement</span><Segmented size="xs" label="Icon placement" value={v.iconPos} onChange={(iconPos) => setV({ iconPos })} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} /></div>
          <div className="grid grid-cols-3 gap-2">
            <Color label="Focus ring" value={v.focusColor} onChange={(focusColor) => setV({ focusColor })} />
            <Range label="Ring width" value={v.focusWidth} min={0} max={6} onChange={(focusWidth) => setV({ focusWidth })} unit="px" />
            <Range label="Offset" value={v.focusOffset} min={0} max={6} onChange={(focusOffset) => setV({ focusOffset })} unit="px" />
          </div>
        </>}
      </Section>

      <Section title="Copy & messaging" right={<span className={cx('rounded px-1.5 text-2xs font-semibold tabular-nums', copyScore >= 85 ? 'bg-success-100 text-success-text' : copyScore >= 60 ? 'bg-yellow-100 text-yellow-800' : 'bg-danger-100 text-destructive-text')} title="Copy category score">{copyScore}</span>}>
        <Text label="Button label" value={cp.label} onChange={(label) => setC({ label })} hint={`${copy.words} words · ${copy.chars} chars · ${copy.startsWithVerb ? 'verb-led ✓' : 'no leading verb'}${copy.generic ? ' · generic ✗' : ''}`} />
        {copy.alternatives.length > 0 && (
          <div>
            <p className="mb-1 text-2xs text-muted-foreground">Suggested labels for {ctx.purpose} (hypotheses, so A/B test them):</p>
            <div className="flex flex-wrap gap-1">{copy.alternatives.map((a) => {
              const delta = evaluate(mergeCTA(c, { copy: { label: a } })).overall - evaluate(c).overall;
              return <button key={a} type="button" onClick={() => setC({ label: a })} className="rounded-full border border-border bg-card px-2 py-0.5 text-2xs text-subtle-foreground hover:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">{a}{delta !== 0 && <span className={delta > 0 ? 'ml-1 text-success-text' : 'ml-1 text-destructive-text'}>{delta > 0 ? '+' : ''}{delta}</span>}</button>;
            })}</div>
          </div>
        )}
        <Text label="Supporting text" value={cp.supporting} onChange={(supporting) => setC({ supporting })} placeholder="e.g. No credit card required" />
        <Text label="Value proposition" value={cp.valueProp} onChange={(valueProp) => setC({ valueProp })} placeholder="What the user gets" />
        <div className="grid grid-cols-2 gap-2">
          <Select label="Tone of voice" value={cp.tone} onChange={(tone) => setC({ tone })} options={['neutral', 'friendly', 'formal', 'playful', 'urgent'] as const} />
          <Select label="Personalisation" value={cp.personalization} onChange={(personalization) => setC({ personalization })} options={[{ value: 'none', label: 'None' }, { value: 'first-person', label: 'First person (my)' }, { value: 'second-person', label: 'Second person (your)' }, { value: 'name', label: 'User name' }]} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Select label="Urgency / scarcity" value={cp.urgency} onChange={(urgency) => setC({ urgency })} options={[{ value: 'none', label: 'None' }, { value: 'genuine', label: 'Genuine (real deadline)' }, { value: 'artificial', label: 'Artificial (flagged)' }]} />
          <Text label="Urgency text" value={cp.urgencyText} onChange={(urgencyText) => setC({ urgencyText })} placeholder="Sale ends 30 Nov" />
        </div>
        <Text label="Decline / dismiss label" value={cp.dismissLabel} onChange={(dismissLabel) => setC({ dismissLabel })} hint="Checked for confirmshaming" />
        {advanced && <>
          <Text label="aria-label override (optional)" value={cp.ariaLabel} onChange={(ariaLabel) => setC({ ariaLabel })} hint="Must contain the visible label (WCAG 2.5.3)" />
          <Localization config={c} onChange={onChange} locale={locale} onLocale={onLocale} />
        </>}
      </Section>

      <Section title="Interaction & states" defaultOpen={false}>
        <div className="grid grid-cols-2 gap-2">
          <Select label="Hover feedback" value={ix.hover} onChange={(hover) => setI({ hover })} options={['darken', 'lighten', 'lift', 'glow', 'none'] as const} />
          <Select label="Loading indicator" value={ix.loading} onChange={(loading) => setI({ loading })} options={['spinner', 'dots', 'progress', 'none'] as const} />
          <Range label="Duration" value={ix.durationMs} min={0} max={1000} step={10} onChange={(durationMs) => setI({ durationMs })} unit="ms" />
          <Range label="Press scale" value={ix.pressScale} min={0.85} max={1} step={0.01} onChange={(pressScale) => setI({ pressScale })} />
        </div>
        <Text label="Loading label" value={ix.loadingLabel} onChange={(loadingLabel) => setI({ loadingLabel })} />
        <div className="grid grid-cols-2 gap-2">
          <Text label="Success label" value={ix.successLabel} onChange={(successLabel) => setI({ successLabel })} />
          <Text label="Error label" value={ix.errorLabel} onChange={(errorLabel) => setI({ errorLabel })} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Range label="Simulated latency" value={ix.simulatedLatencyMs} min={0} max={6000} step={100} onChange={(simulatedLatencyMs) => setI({ simulatedLatencyMs })} unit="ms" />
          <Select label="Simulated outcome" value={ix.simulatedOutcome} onChange={(simulatedOutcome) => setI({ simulatedOutcome })} options={['success', 'error'] as const} />
        </div>
        <Toggle label="Announce status to screen readers" checked={ix.announceStatus} onChange={(announceStatus) => setI({ announceStatus })} />
        <Toggle label="Prevent double submit" checked={ix.preventDoubleSubmit} onChange={(preventDoubleSubmit) => setI({ preventDoubleSubmit })} />
        <Toggle label="Require confirmation step" checked={ix.confirmStep} onChange={(confirmStep) => setI({ confirmStep })} />
        <Toggle label="Visible focus indicator" checked={ix.focusVisible} onChange={(focusVisible) => setI({ focusVisible })} />
        <Toggle label="Respect reduced motion" checked={ix.respectReducedMotion} onChange={(respectReducedMotion) => setI({ respectReducedMotion })} />
        {advanced && <>
          <div className="grid grid-cols-2 gap-2">
            <Select label="Easing" value={ix.easing} onChange={(easing) => setI({ easing })} options={['ease-out', 'ease-in-out', 'linear', 'spring'] as const} />
            <Select label="After success" value={ix.successBehavior} onChange={(successBehavior) => setI({ successBehavior })} options={['inline', 'toast', 'navigate'] as const} />
          </div>
          <Text label="Disabled-state reason" value={ix.disabledReason} onChange={(disabledReason) => setI({ disabledReason })} placeholder="Complete the required fields" />
        </>}
      </Section>

      <Section title="Trigger & display logic" defaultOpen={false}>
        <div className="flex items-center justify-between">
          <span className="text-2xs font-medium text-muted-foreground">Combine conditions</span>
          <Segmented size="xs" label="Combinator" value={tr.combinator} onChange={(combinator) => setT({ combinator })} options={[{ value: 'AND', label: 'All (AND)' }, { value: 'OR', label: 'Any (OR)' }]} />
        </div>
        <ul className="space-y-1.5">
          {tr.rules.map((r, i) => {
            const m = TRIGGER_META[r.type];
            const upd = (p: Partial<typeof r>) => setT({ rules: tr.rules.map((x) => (x.id === r.id ? { ...x, ...p } : x)) });
            return (
              <li key={r.id} className="flex items-center gap-1 rounded-md border border-border bg-card-2 p-1.5">
                {i > 0 && <span className="w-7 text-2xs font-bold text-muted-foreground">{tr.combinator}</span>}
                <label className="sr-only" htmlFor={`tt-${r.id}`}>Condition type</label>
                <select id={`tt-${r.id}`} className="min-w-0 flex-1 rounded border border-border bg-card px-1 py-1 text-2xs" value={r.type} onChange={(e) => { const t = e.target.value as TriggerType; upd({ type: t, value: TRIGGER_META[t].default, op: TRIGGER_META[t].op }); }}>
                  {Object.entries(TRIGGER_META).map(([k, mm]) => <option key={k} value={k}>{mm.label}</option>)}
                </select>
                {m.kind === 'number' && <>
                  <label className="sr-only" htmlFor={`to-${r.id}`}>Operator</label>
                  <select id={`to-${r.id}`} className="rounded border border-border bg-card px-0.5 py-1 text-2xs" value={r.op} onChange={(e) => upd({ op: e.target.value as any })}><option value="gte">≥</option><option value="lte">≤</option><option value="eq">=</option></select>
                  <input aria-label="Value" type="number" className="w-14 rounded border border-border px-1 py-1 text-2xs" value={Number(r.value)} onChange={(e) => upd({ value: Number(e.target.value) })} />
                  <span className="text-2xs text-muted-foreground">{m.unit}</span>
                </>}
                {m.kind === 'bool' && <select aria-label="Value" className="rounded border border-border bg-card px-1 py-1 text-2xs" value={String(r.value)} onChange={(e) => upd({ value: e.target.value === 'true' })}><option value="true">true</option><option value="false">false</option></select>}
                {m.kind === 'text' && <input aria-label="Value" className="w-24 rounded border border-border px-1 py-1 font-mono text-2xs" value={String(r.value)} onChange={(e) => upd({ value: e.target.value })} />}
                {m.kind === 'auth' && <select aria-label="Value" className="rounded border border-border bg-card px-1 py-1 text-2xs" value={String(r.value)} onChange={(e) => upd({ value: e.target.value })}><option value="anonymous">anonymous</option><option value="authenticated">signed in</option></select>}
                <button type="button" aria-label={`Remove condition ${m.label}`} onClick={() => setT({ rules: tr.rules.filter((x) => x.id !== r.id) })} className="rounded p-1 text-muted-foreground hover:bg-ink-200 hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Icon d={I.trash} size={12} /></button>
              </li>
            );
          })}
        </ul>
        <Btn size="xs" onClick={() => setT({ rules: [...tr.rules, { id: uid(), type: 'time-on-page', op: 'gte', value: 15 }] })}><Icon d={I.plus} size={12} />Add condition</Btn>
        <div className="grid grid-cols-2 gap-2">
          <Range label="Display delay" value={tr.delayMs / 1000} min={0} max={60} onChange={(s) => setT({ delayMs: s * 1000 })} unit="s" />
          <Range label="Display duration (0 = until dismissed)" value={tr.durationMs / 1000} min={0} max={120} onChange={(s) => setT({ durationMs: s * 1000 })} unit="s" />
          <Range label="Frequency cap (0 = none)" value={tr.frequencyCap} min={0} max={10} onChange={(frequencyCap) => setT({ frequencyCap })} unit="/session" />
          <Range label="Priority" value={tr.priority} min={0} max={10} onChange={(priority) => setT({ priority })} />
        </div>
        <Toggle label="User can dismiss" checked={tr.dismissible} onChange={(dismissible) => setT({ dismissible })} />
        {tr.dismissible && <div className="grid grid-cols-2 gap-2">
          <Select label="On dismiss" value={tr.dismissBehavior} onChange={(dismissBehavior) => setT({ dismissBehavior })} options={[{ value: 'session', label: 'Hide for session' }, { value: 'forever', label: 'Hide permanently' }, { value: 'snooze', label: 'Snooze, then reappear' }]} />
          {tr.dismissBehavior === 'snooze' && <Range label="Reappear after" value={tr.snoozeMs / 1000} min={5} max={600} onChange={(s) => setT({ snoozeMs: s * 1000 })} unit="s" />}
        </div>}
        <Select label="Appear / disappear animation" value={tr.appear} onChange={(appear) => setT({ appear })} options={['none', 'fade', 'slide-up', 'scale'] as const} />
      </Section>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="space-y-1"><span className="block text-2xs font-medium text-muted-foreground">{label}</span>{children}</div>;
}

function Localization({ config: c, onChange, locale, onLocale }: { config: CTAConfig; onChange: Props['onChange']; locale: string; onLocale: (l: string) => void }) {
  const [newLoc, setNewLoc] = useState('');
  const locales = [c.copy.locale, ...Object.keys(c.copy.translations)];
  return (
    <fieldset className="space-y-1.5 rounded-md border border-border p-2">
      <legend className="px-1 text-2xs font-semibold text-subtle-foreground">Localisation</legend>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-2xs text-muted-foreground">Preview in:</span>
        {locales.map((l) => <button key={l} type="button" aria-pressed={locale === l} onClick={() => onLocale(l)} className={cx('rounded px-1.5 py-0.5 font-mono text-2xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', locale === l ? 'bg-primary text-white' : 'bg-muted text-subtle-foreground')}>{l}</button>)}
      </div>
      {Object.entries(c.copy.translations).map(([l, t]) => (
        <div key={l} className="flex items-center gap-1">
          <span className="w-6 font-mono text-2xs text-muted-foreground">{l}</span>
          <input aria-label={`Translation ${l}`} className="min-w-0 flex-1 rounded border border-border px-1.5 py-1 text-xs" value={t} onChange={(e) => onChange({ copy: { translations: { ...c.copy.translations, [l]: e.target.value } } })} />
          <span className={cx('text-2xs tabular-nums', t.length > c.copy.label.length * 1.3 ? 'text-warning-text' : 'text-muted-foreground')} title="Length vs. source">{c.copy.label.length ? Math.round((t.length / c.copy.label.length) * 100) : 0}%</span>
          <button type="button" aria-label={`Remove ${l}`} className="rounded p-0.5 text-muted-foreground hover:text-foreground" onClick={() => { const n = { ...c.copy.translations }; delete n[l]; onChange({ copy: { translations: n } }); if (locale === l) onLocale(c.copy.locale); }}><Icon d={I.trash} size={11} /></button>
        </div>
      ))}
      <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const l = newLoc.trim().toLowerCase(); if (l && !locales.includes(l)) { onChange({ copy: { translations: { ...c.copy.translations, [l]: c.copy.label } } }); setNewLoc(''); } }}>
        <input aria-label="New locale code" placeholder="locale e.g. it" className="w-24 rounded border border-border px-1.5 py-1 text-2xs" value={newLoc} onChange={(e) => setNewLoc(e.target.value)} />
        <Btn size="xs" type="submit">Add</Btn>
      </form>
      <p className="text-2xs text-muted-foreground">Translations are entered by you. Labels over 130% of the source length are highlighted.</p>
    </fieldset>
  );
}
