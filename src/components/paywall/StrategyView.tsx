// Strategy workspace: marketing intelligence around the active design. Everything is typed in
// by the user or computed from their designs; benchmarks are cited with their scope.
import { useMemo, useState, type ReactNode } from 'react';
import type { Channel, Paywall } from '../../paywall/types';
import { sourceById, shortName } from '../../data/sources';
import { DIMS } from '../../paywall/scoring';
import { money } from '../../paywall/model';
import { uid } from '../../engine/defaults';
import {
  strategyOf, newPersona, personaFit, personaToSegment, generateCopy, evaluateCopy, readingEase, unitEconomics, economicsInsights, pricingStrategy,
  upsellIdeas, analyseFunnel, benchmarkRow, benchmarkGaps, OBJECTION_LABEL, DEFAULT_FUNNEL,
  type Strategy, type Persona, type Objection, type Insight, type CopyOption, type Basis,
} from '../../paywall/strategy';
import { Btn, Select, Text, Tabs, Icon, I, cx, WIDTH } from '../ui';

type Tab = 'audience' | 'value' | 'pricing' | 'funnel' | 'upsell' | 'benchmark';

const CHANNELS: { value: Channel; label: string }[] = [{ value: 'any', label: 'Any channel' }, { value: 'organic', label: 'Organic search' }, { value: 'paid-search', label: 'Paid search' }, { value: 'paid-social', label: 'Paid social' }, { value: 'email', label: 'Email' }, { value: 'referral', label: 'Referral' }, { value: 'app-store', label: 'App store' }, { value: 'direct', label: 'Direct' }];
const BASIS_STYLE: Record<Basis, string> = { research: 'bg-emerald-100 text-emerald-900', benchmark: 'bg-info-100 text-info-text', convention: 'bg-muted text-subtle-foreground', 'your data': 'bg-violet-100 text-violet-900' };

function Sources({ ids }: { ids?: string[] }) {
  if (!ids?.length) return null;
  return <>{ids.map((id) => { const s = sourceById(id); return s ? <a key={id} href={s.url} target="_blank" rel="noreferrer" title={`${s.title} (${s.org})`} className="ml-1 rounded bg-muted px-1.5 py-px text-2xs text-subtle-foreground hover:bg-ink-200 hover:text-foreground">{shortName(s)} ↗</a> : null; })}</>;
}

function Insights({ list }: { list: Insight[] }) {
  return (
    <ul className="space-y-1.5">
      {list.map((x) => (
        <li key={x.text} className="flex gap-2 text-sm leading-relaxed text-foreground">
          <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', x.tone === 'good' ? 'bg-emerald-500' : x.tone === 'warn' ? 'bg-warning' : 'bg-info')} />
          <span className="min-w-0">
            <span className="sr-only">{x.tone === 'good' ? 'Good: ' : x.tone === 'warn' ? 'Issue: ' : 'Note: '}</span>{x.text}
            <span className={cx('ml-1.5 whitespace-nowrap rounded px-1.5 py-px text-2xs font-medium', BASIS_STYLE[x.basis])}>{x.basis}</span>
            <Sources ids={x.sources} />
          </span>
        </li>
      ))}
    </ul>
  );
}

const Card = ({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) => (
  <section className="rounded-xl border border-border bg-card p-4" aria-label={title}>
    <div className="mb-2 flex items-center gap-2"><h3 className="flex-1 text-base font-semibold text-foreground">{title}</h3>{right}</div>
    {children}
  </section>
);

function Num({ label, value, onChange, step = 1, suffix, placeholder }: { label: string; value: number | null; onChange: (v: number | null) => void; step?: number; suffix?: string; placeholder?: string }) {
  return (
    <label className="block text-2xs font-medium text-muted-foreground">{label}
      <span className="mt-1 flex items-center gap-1">
        <input type="number" inputMode="decimal" min={0} step={step} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value === '' ? null : Math.max(0, Number(e.target.value) || 0))} className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs tabular-nums text-foreground" />
        {suffix && <span className="text-xs text-muted-foreground">{suffix}</span>}
      </span>
    </label>
  );
}

export function StrategyView({ items, active, updateById, flash, onAudit }: { items: Paywall[]; active: Paywall; updateById: (id: string, fn: (p: Paywall) => Paywall, key?: string) => void; flash: (m: string) => void; onAudit?: () => void }) {
  const [tab, setTab] = useState<Tab>('audience');
  const st = strategyOf(active);
  // Each action is its own undo step; typing in one field (same key) coalesces into one.
  const set = (fn: (s: Strategy) => Strategy, key?: string) => updateById(active.id, (p) => ({ ...p, strategy: fn(strategyOf(p)) }), key);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-border bg-card px-3">
        <Tabs label="Strategy area" value={tab} onChange={setTab} tabs={[{ id: 'audience', label: 'Audience' }, { id: 'value', label: 'Value & copy' }, { id: 'pricing', label: 'Pricing & economics' }, { id: 'funnel', label: 'Funnel' }, { id: 'upsell', label: 'Upsell & cross-sell' }, { id: 'benchmark', label: 'Benchmark' }]} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className={cx(WIDTH.working, 'space-y-4 p-4')}>
          <header>
            <h2 className="text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground">Strategy for “{active.name}”</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-subtle-foreground">Who you’re selling to, what you promise them, whether the numbers work, and how you compare. Labels show what each point rests on: <span className={cx('rounded px-1 text-2xs', BASIS_STYLE.research)}>research</span> <span className={cx('rounded px-1 text-2xs', BASIS_STYLE.benchmark)}>benchmark</span> <span className={cx('rounded px-1 text-2xs', BASIS_STYLE.convention)}>convention</span> <span className={cx('rounded px-1 text-2xs', BASIS_STYLE['your data'])}>your data</span>. Saved with the design.</p>
          </header>
          {tab === 'audience' && <Audience p={active} st={st} set={set} updateById={updateById} flash={flash} />}
          {tab === 'value' && <ValueCopy p={active} st={st} set={set} updateById={updateById} flash={flash} />}
          {tab === 'pricing' && <Pricing p={active} st={st} set={set} />}
          {tab === 'funnel' && <Funnel p={active} st={st} set={set} />}
          {tab === 'upsell' && <Upsell p={active} flash={flash} />}
          {tab === 'benchmark' && <Benchmark p={active} items={items} st={st} set={set} onAudit={onAudit} />}
        </div>
      </div>
    </div>
  );
}

type Sub = { p: Paywall; st: Strategy; set: (fn: (s: Strategy) => Strategy, key?: string) => void };

// ---------------------------------------------------------------- audience

function Audience({ p, st, set, updateById, flash }: Sub & { updateById: (id: string, fn: (p: Paywall) => Paywall) => void; flash: (m: string) => void }) {
  const up = (id: string, patch: Partial<Persona>) => set((s) => ({ ...s, personas: s.personas.map((x) => (x.id === id ? { ...x, ...patch } : x)) }), `persona:${id}:${Object.keys(patch).join()}`);
  return (
    <>
      <p className="rounded-lg bg-muted p-3 text-sm leading-relaxed text-subtle-foreground">Personas here describe <strong>situations and behaviour</strong>: the job people want done, what brought them, how they arrived and what holds them back. No age, gender or other demographics: they don’t explain why people buy, and targeting on them risks discrimination. Base personas on interviews, support tickets or reviews, not guesses.</p>
      {st.personas.map((x) => {
        const fit = personaFit(p, x);
        return (
          <Card key={x.id} title={x.name || 'Persona'} right={<>
            <Btn size="xs" onClick={() => { const seg = personaToSegment(x, uid()); updateById(p.id, (d) => ({ ...d, segments: [...d.segments, seg] })); flash(`Audience variation “${x.name}” added. Edit its messaging under Design → Audience.`); }}>Make audience variation</Btn>
            <Btn size="xs" variant="ghost" aria-label={`Delete persona ${x.name}`} onClick={() => set((s) => ({ ...s, personas: s.personas.filter((y) => y.id !== x.id) }))}><Icon d={I.trash} size={12} /></Btn>
          </>}>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2">
                <Text label="Name" value={x.name} onChange={(v) => up(x.id, { name: v })} placeholder="Busy freelancer" />
                <Text label="Job to be done, in their words" value={x.job} onChange={(v) => up(x.id, { job: v })} placeholder="get paid without chasing clients" />
                <Text label="What brings them here now" value={x.trigger} onChange={(v) => up(x.id, { trigger: v })} placeholder="a client paid 60 days late" />
                <div className="grid grid-cols-2 gap-2">
                  <Select label="Arrives from" value={x.channel} onChange={(v) => up(x.id, { channel: v })} options={CHANNELS} />
                  <Select label="Visitor" value={x.visitor} onChange={(v) => up(x.id, { visitor: v })} options={[{ value: 'any', label: 'New or returning' }, { value: 'new', label: 'First visit' }, { value: 'returning', label: 'Returning' }]} />
                  <Select label="Intent (from behaviour)" value={x.intent} onChange={(v) => up(x.id, { intent: v })} options={[{ value: 'any', label: 'Any' }, { value: 'low', label: 'Low: browsing' }, { value: 'medium', label: 'Medium: comparing' }, { value: 'high', label: 'High: ready to buy' }]} />
                  <Select label="Device" value={x.device} onChange={(v) => up(x.id, { device: v })} options={[{ value: 'any', label: 'Any' }, { value: 'mobile', label: 'Mostly mobile' }, { value: 'desktop', label: 'Mostly desktop' }]} />
                </div>
                <fieldset>
                  <legend className="mb-1 text-2xs font-medium text-muted-foreground">What holds them back</legend>
                  <div className="grid gap-1">
                    {(Object.keys(OBJECTION_LABEL) as Objection[]).map((o) => (
                      <label key={o} className="flex items-center gap-2 text-xs text-foreground"><input type="checkbox" className="accent-primary" checked={x.objections.includes(o)} onChange={(e) => up(x.id, { objections: e.target.checked ? [...x.objections, o] : x.objections.filter((y) => y !== o) })} />{OBJECTION_LABEL[o]}</label>
                    ))}
                  </div>
                </fieldset>
              </div>
              <div>
                <div className="mb-1.5 text-xs font-semibold text-subtle-foreground">Does “{p.name}” work for them?</div>
                {fit.length ? <Insights list={fit} /> : <p className="text-xs text-muted-foreground">Tick what holds them back to check the design against it.</p>}
              </div>
            </div>
          </Card>
        );
      })}
      <Btn variant={st.personas.length ? 'default' : 'primary'} onClick={() => set((s) => ({ ...s, personas: [...s.personas, newPersona(uid())] }))}><Icon d={I.plus} size={12} /> Add persona</Btn>
    </>
  );
}

// ---------------------------------------------------------------- value & copy

function CopyScore({ text, kind }: { text: string; kind: CopyOption['kind'] }) {
  const c = evaluateCopy(text, kind);
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-subtle-foreground"><span className={cx('font-semibold tabular-nums', c.score >= 80 ? 'text-emerald-700' : c.score >= 60 ? 'text-warning-text' : 'text-destructive-text')}>{c.score}</span> copy check</summary>
      <ul className="mt-1 space-y-0.5">{c.notes.map((n) => <li key={n.text} className={n.ok ? 'text-subtle-foreground' : 'text-warning-text'}>{n.ok ? '✓' : '!'} {n.text}</li>)}</ul>
    </details>
  );
}

function ValueCopy({ p, st, set, updateById, flash }: Sub & { updateById: (id: string, fn: (p: Paywall) => Paywall) => void; flash: (m: string) => void }) {
  const v = st.value;
  const upv = (patch: Partial<typeof v>) => set((s) => ({ ...s, value: { ...s.value, ...patch } }), `value:${Object.keys(patch).join()}`);
  const [personaId, setPersonaId] = useState('');
  const persona = st.personas.find((x) => x.id === personaId);
  const options = generateCopy(v, p, persona);
  const apply = (o: CopyOption) => {
    updateById(p.id, (d) => o.kind === 'cta'
      ? { ...d, plans: d.plans.map((pl) => (pl.id === (d.pricing.defaultPlanId || d.plans.find((x) => x.highlight)?.id) ? { ...pl, ctaLabel: o.text } : pl)), cta: { ...d.cta, copy: { ...d.cta.copy, label: o.text } } }
      : { ...d, copy: { ...d.copy, [o.kind]: o.text } });
    flash(`${o.kind === 'cta' ? 'Button label' : o.kind === 'headline' ? 'Headline' : 'Subheadline'} updated`);
  };
  const ease = readingEase(`${p.copy.headline}. ${p.copy.subheadline}`);
  return (
    <>
      <Card title="Value proposition">
        <p className="mb-3 text-xs text-subtle-foreground">Fill in plain phrases. The options below are built only from these words; nothing is invented, including proof.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <Text label="Who it’s for" value={v.customer} onChange={(x) => upv({ customer: x })} placeholder="freelance designers" />
          <Text label="Problem they have" value={v.problem} onChange={(x) => upv({ problem: x })} placeholder="chasing late payments" hint="Start with an -ing verb for a pain-first headline." />
          <Text label="Outcome they get" value={v.outcome} onChange={(x) => upv({ outcome: x })} placeholder="get paid on time" />
          <Text label="What makes you different" value={v.differentiator} onChange={(x) => upv({ differentiator: x })} placeholder="automatic reminders that sound like you" />
          <Text label="Proof you can verify" value={v.proof} onChange={(x) => upv({ proof: x })} placeholder="4,000 studios invoice with us" hint="Only real, current numbers you could show a regulator." />
          {st.personas.length > 0 && <Select label="Write for persona" value={personaId} onChange={setPersonaId} options={[{ value: '', label: 'No specific persona' }, ...st.personas.map((x) => ({ value: x.id, label: x.name }))]} />}
        </div>
      </Card>
      <Card title="Copy options">
        {!options.length ? <p className="text-xs text-muted-foreground">Add at least an outcome to get options.</p> : (
          <div className="grid gap-3 md:grid-cols-3">
            {(['headline', 'subheadline', 'cta'] as const).map((k) => (
              <div key={k}>
                <div className="mb-1.5 text-xs font-semibold text-subtle-foreground">{k === 'cta' ? 'Button' : k}</div>
                <ul className="space-y-2">{options.filter((o) => o.kind === k).map((o) => (
                  <li key={o.text} className="rounded-lg border border-border p-2">
                    <div className="text-sm font-medium text-foreground">{o.text}</div>
                    <div className="text-2xs text-muted-foreground">{o.angle}</div>
                    <div className="mt-1 flex items-center justify-between gap-2"><CopyScore text={o.text} kind={k} /><Btn size="xs" onClick={() => apply(o)}>Use</Btn></div>
                  </li>
                ))}</ul>
              </div>
            ))}
          </div>
        )}
        <p className="mt-3 text-2xs text-muted-foreground">Copy checks are conventions (length, concrete words, reader focus, no pressure wording, readability), not a prediction. Test the strongest two as versions in Test.</p>
      </Card>
      <Card title="Current copy check">
        <div className="grid gap-3 md:grid-cols-3 text-sm">
          <div><div className="text-2xs text-muted-foreground">Headline</div><div className="font-medium">{p.copy.headline || '—'}</div><CopyScore text={p.copy.headline} kind="headline" /></div>
          <div><div className="text-2xs text-muted-foreground">Subheadline</div><div className="font-medium">{p.copy.subheadline || '—'}</div><CopyScore text={p.copy.subheadline} kind="subheadline" /></div>
          <div><div className="text-2xs text-muted-foreground">Main button</div><div className="font-medium">{p.cta.copy.label || '—'}</div><CopyScore text={p.cta.copy.label} kind="cta" /></div>
        </div>
        {isFinite(ease) && <p className="mt-2 text-2xs text-muted-foreground">Reading ease of headline + subheadline: {ease} (Flesch; 60+ is plain English). English only; rough on short texts.</p>}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- pricing & economics

function Pricing({ p, st, set }: Sub) {
  const e = st.economics;
  const upe = (patch: Partial<typeof e>) => set((s) => ({ ...s, economics: { ...s.economics, ...patch } }), `econ:${Object.keys(patch).join()}`);
  const u = unitEconomics(p, e);
  const cur = p.pricing.currency;
  const fmt = (n: number) => (isFinite(n) ? money(Math.round(n * 100) / 100, cur) : '—');
  const sub = !u?.lifetimeModel;
  return (
    <>
      <Card title="Pricing structure">
        <Insights list={pricingStrategy(p)} />
      </Card>
      <Card title="Unit economics">
        <p className="mb-3 text-xs text-subtle-foreground">Type numbers from your billing and ad accounts. Revenue per customer defaults to the recommended plan’s price; replace it with your real average if you have one.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          <Num label={`Revenue per customer / month (${cur})`} value={e.arpu} onChange={(v) => upe({ arpu: v })} step={0.5} placeholder={u ? (Math.round(u.arpu * 100) / 100).toString() : ''} />
          <Num label="Gross margin" value={e.margin} onChange={(v) => upe({ margin: v ?? 0 })} suffix="%" />
          <Num label={`Cost to acquire a customer (${cur})`} value={e.cac || null} onChange={(v) => upe({ cac: v ?? 0 })} step={1} />
          {sub && <Num label="Customers on annual billing" value={e.annualShare} onChange={(v) => upe({ annualShare: Math.min(100, v ?? 0) })} suffix="%" />}
          {sub && <Num label="Monthly churn (monthly plans)" value={e.churnMonthly || null} onChange={(v) => upe({ churnMonthly: v ?? 0 })} step={0.1} suffix="%/mo" />}
          {sub && <Num label="Annual plans not renewed" value={e.churnAnnual || null} onChange={(v) => upe({ churnAnnual: v ?? 0 })} step={1} suffix="%/yr" />}
        </div>
        {u && (
          <dl className="mt-4 grid gap-3 sm:grid-cols-4">
            {[
              ['Revenue / month', `${fmt(u.arpu)}${u.arpuSource === 'design' ? ' (from design)' : ''}`],
              ...(sub ? [['Average lifetime', isFinite(u.lifetimeMonths) ? `${u.lifetimeMonths.toFixed(1)} months` : 'Enter churn']] : []),
              ['Lifetime value (gross profit)', isFinite(u.ltv) ? fmt(u.ltv) : '—'],
              ['LTV : CAC', isFinite(u.ratio) ? `${u.ratio.toFixed(1)} : 1` : 'Enter CAC'],
              ...(sub ? [['CAC payback', isFinite(u.payback) ? `${Math.ceil(u.payback)} months` : '—']] : []),
            ].map(([k, val]) => <div key={k} className="rounded-lg bg-muted p-2.5"><dt className="text-2xs text-muted-foreground">{k}</dt><dd className="text-lg font-semibold tabular-nums text-foreground">{val}</dd></div>)}
          </dl>
        )}
        <div className="mt-3"><Insights list={economicsInsights(u, e)} /></div>
        <p className="mt-2 text-2xs text-muted-foreground">LTV = revenue × margin ÷ blended monthly churn (annual non-renewal converted to a monthly rate). Simple model: no expansion revenue, discounting or refunds.</p>
      </Card>
    </>
  );
}

// ---------------------------------------------------------------- funnel

function Funnel({ p, st, set }: Sub) {
  const rows = st.funnel.length ? st.funnel : DEFAULT_FUNNEL();
  const upRow = (id: string, patch: Partial<(typeof rows)[number]>) => set((s) => ({ ...s, funnel: (s.funnel.length ? s.funnel : DEFAULT_FUNNEL()).map((r) => (r.id === id ? { ...r, ...patch } : r)) }), `funnel:${id}:${Object.keys(patch).join()}`);
  const r = analyseFunnel(p, rows);
  const top = r.steps[0]?.count || 1;
  return (
    <>
      <Card title="Your funnel" right={<Btn size="xs" onClick={() => set((s) => ({ ...s, funnel: [...(s.funnel.length ? s.funnel : DEFAULT_FUNNEL()), { id: uid(), label: 'New step', count: null }] }))}><Icon d={I.plus} size={12} /> Step</Btn>}>
        <p className="mb-3 text-xs text-subtle-foreground">Enter counts for the same period from your analytics (GA4 funnel exploration, Mixpanel, Amplitude). Leave a step blank to skip it.</p>
        <div className="space-y-2">
          {rows.map((row) => (
            <div key={row.id} className="grid grid-cols-[1fr_140px_auto] items-end gap-2">
              <Text label="Step" value={row.label} onChange={(v) => upRow(row.id, { label: v })} />
              <Num label="People" value={row.count} onChange={(v) => upRow(row.id, { count: v === null ? null : Math.round(v) })} />
              <Btn size="xs" variant="ghost" aria-label={`Remove step ${row.label}`} onClick={() => set((s) => ({ ...s, funnel: rows.filter((x) => x.id !== row.id) }))}><Icon d={I.trash} size={12} /></Btn>
            </div>
          ))}
        </div>
      </Card>
      {r.steps.length >= 2 && (
        <Card title="Where people drop off">
          <ol className="space-y-2">{r.steps.map((s, i) => (
            <li key={s.label + i} className="text-sm">
              <div className="flex justify-between gap-2"><span>{s.label}</span><span className="tabular-nums text-subtle-foreground">{s.count.toLocaleString()}{i > 0 && isFinite(s.rate) && <span className={cx('ml-2', s === r.worst ? 'font-semibold text-destructive-text' : 'text-muted-foreground')}>{Math.round(s.rate * 1000) / 10}% of previous</span>}</span></div>
              <div className="mt-1 h-2.5 rounded bg-muted"><div className={cx('h-2.5 rounded', s === r.worst ? 'bg-destructive' : 'bg-primary')} style={{ width: `${Math.min(100, (s.count / top) * 100)}%` }} /></div>
            </li>
          ))}</ol>
          <p className="mt-3 text-sm text-foreground">Overall: <strong>{isFinite(r.overall) ? `${Math.round(r.overall * 10000) / 100}%` : '—'}</strong> of “{r.steps[0].label}” reach the last step.{r.worst && r.worst.drop > 0 && <> Biggest loss: <strong>{Math.round(r.worst.drop * 100)}%</strong> drop before “{r.worst.label}”.</>}</p>
          {r.worst && r.worst.drop > 0 && !r.related.length && <p className="mt-2 text-xs text-subtle-foreground">The design has no flagged issues tied to that step, so look beyond the page too: traffic quality, price level, or what people expected when they clicked. Watching a few people in Test usually shows why.</p>}
          {r.related.length > 0 && (
            <div className="mt-3">
              <div className="mb-1 text-xs font-semibold text-subtle-foreground">Design choices likely involved at that step</div>
              <ul className="space-y-1 text-sm">{r.related.map((d) => <li key={d.id}><span className="text-warning-text">!</span> {d.title} <span className="text-muted-foreground">· {d.improvement}</span></li>)}</ul>
              <p className="mt-1 text-2xs text-muted-foreground">Linked by topic (e.g. payment → trust & checkout), not proven causes. Fix one, then measure the same step again.</p>
            </div>
          )}
        </Card>
      )}
    </>
  );
}

// ---------------------------------------------------------------- upsell

function Upsell({ p, flash }: { p: Paywall; flash: (m: string) => void }) {
  const { upgrades, insights } = upsellIdeas(p);
  return (
    <>
      <Card title="Upgrade paths">
        {upgrades.length ? (
          <ul className="space-y-2">{upgrades.map((u) => (
            <li key={u.from + u.to} className="rounded-lg border border-border p-3">
              <div className="text-2xs text-muted-foreground">{u.from} → {u.to}{u.deltaMonthly > 0 && ` · +${money(u.deltaMonthly, p.pricing.currency)}/month`}</div>
              <div className="mt-0.5 text-sm font-medium text-foreground">{u.message}</div>
              <Btn size="xs" className="mt-2" onClick={() => { void navigator.clipboard?.writeText(u.message).then(() => flash('Copied'), () => flash('Couldn’t copy')); }}>Copy message</Btn>
            </li>
          ))}</ul>
        ) : <p className="text-xs text-muted-foreground">Add a second plan with extra features to get upgrade messages.</p>}
        <p className="mt-2 text-2xs text-muted-foreground">Built from your plans and comparison table. Use in-app when someone hits a limit of their current plan, which is when the extra value is obvious.</p>
      </Card>
      <Card title="Upsell & cross-sell checks"><Insights list={insights} /></Card>
    </>
  );
}

// ---------------------------------------------------------------- benchmark

function Benchmark({ p, items, st, set, onAudit }: Sub & { items: Paywall[]; onAudit?: () => void }) {
  const others = items.filter((x) => x.id !== p.id);
  const chosen = st.benchmark.filter((id) => others.some((x) => x.id === id));
  const rows = useMemo(() => [p, ...chosen.map((id) => others.find((x) => x.id === id)!)].map(benchmarkRow), [p, chosen.join(), items]); // eslint-disable-line react-hooks/exhaustive-deps
  const gaps = benchmarkGaps(rows);
  const toggle = (id: string, on: boolean) => set((s) => ({ ...s, benchmark: on ? [...s.benchmark.filter((x) => x !== id), id] : s.benchmark.filter((x) => x !== id) }));
  const attrs: [string, (r: (typeof rows)[number]) => ReactNode][] = [
    ['Overall score', (r) => r.overall], ['Ethics issues', (r) => (r.ethics ? <span className="font-semibold text-destructive-text">{r.ethics}</span> : '0')],
    ['Plans', (r) => r.plans], ['Cheapest paid', (r) => r.cheapest], ['Recommended', (r) => r.recommended], ['Free trial', (r) => r.trial], ['Money-back guarantee', (r) => r.guarantee], ['Cancellation', (r) => r.cancel], ['Renewal terms', (r) => r.renewal],
  ];
  return (
    <>
      <Card title="Compare with" right={onAudit && <Btn size="xs" variant="primary" onClick={onAudit}><Icon d={I.plus} size={12} /> Analyze a competitor…</Btn>}>
        {others.length ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1">{others.map((x) => <label key={x.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-primary" checked={chosen.includes(x.id)} onChange={(ev) => toggle(x.id, ev.target.checked)} />{x.name}</label>)}</div>
        ) : null}
        <p className="mt-2 text-xs text-subtle-foreground">{others.length ? 'Tick designs to compare, or analyze a competitor’s page' : 'Analyze a competitor’s page'}: read it from its link, a Figma file or its HTML (or answer questions about it), and it’s added here as a design. Only use what’s actually on their page.</p>
      </Card>
      {rows.length > 1 && (
        <>
          <section className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-xs">
              <caption className="sr-only">Benchmark of {rows.map((r) => r.name).join(', ')}</caption>
              <thead><tr className="border-b border-border text-left"><th scope="col" className="px-3 py-2 font-medium text-muted-foreground"> </th>{rows.map((r, i) => <th key={r.id} scope="col" className={cx('px-3 py-2 font-semibold', i === 0 && 'text-primary-text')}>{r.name}{i === 0 && ' (yours)'}</th>)}</tr></thead>
              <tbody>
                {attrs.map(([k, f]) => <tr key={k} className="border-t border-border"><th scope="row" className="px-3 py-1.5 text-left font-medium text-subtle-foreground">{k}</th>{rows.map((r) => <td key={r.id} className="px-3 py-1.5 tabular-nums">{f(r)}</td>)}</tr>)}
                {DIMS.map((d) => {
                  const best = Math.max(...rows.map((r) => r.dims[d.id]));
                  return <tr key={d.id} className="border-t border-border"><th scope="row" className="px-3 py-1.5 text-left font-medium text-subtle-foreground">{d.short}</th>{rows.map((r) => <td key={r.id} className={cx('px-3 py-1.5 tabular-nums', r.dims[d.id] === best && 'font-semibold text-emerald-700')}>{r.dims[d.id]}</td>)}</tr>;
                })}
              </tbody>
            </table>
          </section>
          <Card title="Where you’re behind"><Insights list={gaps} /></Card>
          <p className="text-2xs text-muted-foreground">Scores come from the same heuristic rules for every design; they compare how each page handles known UX and pricing principles, not how well each sells.</p>
        </>
      )}
    </>
  );
}
