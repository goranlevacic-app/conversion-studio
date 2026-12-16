import { useMemo, useState } from 'react';
import { FirstTimeNote, DRAFT_NOTE } from './onboarding/EvidenceTag';
import type { CTAConfig, Category, Finding, Weights } from '../engine/types';
import { evaluate, applyAllFixes, CATEGORIES, scoreBand, CRITICAL_CAP, DRAFT_CAP } from '../engine/scoring';
import { accessibilityChecks } from '../engine/accessibility';
import { advise } from '../engine/advisor';
import { SOURCES, sourceById, shortName } from '../data/sources';
import { DEFAULT_WEIGHTS, mergeCTA } from '../engine/defaults';
import { analyzeCopy } from '../engine/copy';
import { tok } from './behavior/charts';
import { Tabs, EvidenceBadge, SeverityBadge, Btn, Icon, I, Range, cx } from './ui';

type Tab = 'score' | 'a11y' | 'advice' | 'method' | 'sources';

interface Props { config: CTAConfig; weights: Weights; onWeights: (w: Weights) => void; onReplace: (c: CTAConfig, label: string) => void; onAddVariant: (c: CTAConfig) => void }

export function AnalysisPanel({ config, weights, onWeights, onReplace, onAddVariant }: Props) {
  const [tab, setTab] = useState<Tab>('score');
  const [filter, setFilter] = useState<Category | null>(null);
  const ev = useMemo(() => evaluate(config, weights), [config, weights]);
  const fixed = useMemo(() => applyAllFixes(config, weights), [config, weights]);
  const fixedScore = useMemo(() => evaluate(fixed.config, weights).overall, [fixed, weights]);
  const band = scoreBand(ev.overall, !!ev.draft?.length);
  const a11y = useMemo(() => accessibilityChecks(config), [config]);
  const a11yFails = a11y.filter((x) => x.status === 'fail').length;

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-border px-2"><Tabs label="Analysis" value={tab} onChange={setTab} tabs={[{ id: 'score', label: 'Score' }, { id: 'a11y', label: <>Accessibility{a11yFails > 0 && <span className="ml-1 rounded-full bg-destructive px-1.5 text-2xs text-white">{a11yFails}</span>}</> }, { id: 'advice', label: 'Advisor' }, { id: 'method', label: 'Method' }, { id: 'sources', label: 'Sources' }]} /></div>
      <div className="flex-1 overflow-y-auto">
        {tab === 'score' && (
          <div className="space-y-4 p-3">
            <div className="flex items-center gap-3">
              <Ring value={ev.overall} tone={band.tone} />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{band.label}</p>
                <p className="text-2xs leading-snug text-muted-foreground">Heuristic design assessment, <strong>not</strong> a conversion prediction. Validate with a real experiment.</p>
                {ev.draft?.length ? (
                  <div className="mt-1 text-2xs text-warning-text">
                    <p>Capped at {DRAFT_CAP} while it’s a draft: the template’s claims {ev.draft.map((t) => `“${t}”`).join(' and ')} are still in it. Change them, or confirm they’re true for your product.</p>
                    <FirstTimeNote id="draft" title="Why “Draft”?">{DRAFT_NOTE}</FirstTimeNote>
                    <label className="mt-1 flex min-h-6 items-center gap-1.5 text-foreground"><input type="checkbox" className="h-4 w-4 accent-primary" onChange={(e) => { if (e.target.checked) onReplace({ ...config, copy: { ...config.copy, claimsConfirmed: true } }, 'Confirmed the template claims'); }} />These claims are true for my product</label>
                  </div>
                ) : null}
                {ev.findings.some((f) => f.severity === 'critical' && ['accessibility', 'trust'].includes(f.category)) && <p className="mt-1 text-2xs text-destructive-text">Capped at {CRITICAL_CAP} because of a critical accessibility or trust issue.</p>}
              </div>
            </div>
            <ul className="space-y-1" aria-label="Category scores">
              {ev.categories.map((cs) => {
                const meta = CATEGORIES.find((x) => x.id === cs.category)!;
                return (
                  <li key={cs.category}>
                    <button type="button" aria-pressed={filter === cs.category} onClick={() => setFilter(filter === cs.category ? null : cs.category)} className={cx('w-full rounded px-1.5 py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', filter === cs.category ? 'bg-primary-soft' : 'hover:bg-hover')} title={meta.blurb}>
                      <div className="flex items-center justify-between text-2xs"><span className="text-subtle-foreground">{meta.label} <span className="text-muted-foreground">· {weights[cs.category]}%</span></span><span className="font-semibold tabular-nums">{cs.score}</span></div>
                      <div className="mt-0.5 h-1.5 rounded-full bg-muted"><div className={cx('h-full rounded-full', cs.score >= 85 ? 'bg-success' : cs.score >= 60 ? 'bg-yellow-500' : 'bg-destructive')} style={{ width: `${cs.score}%` }} /></div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {fixed.applied.length > 0 && (
              <div className="rounded-lg border border-accent-100 bg-primary-soft p-2.5">
                <p className="text-xs font-semibold text-foreground">Suggested alternative: apply {fixed.applied.length} fixes → {fixedScore}</p>
                <p className="text-2xs text-subtle-foreground">Applies every one-click fix below. You can undo.</p>
                <div className="mt-2 flex gap-1.5"><Btn size="xs" variant="primary" onClick={() => onReplace(fixed.config, `Applied ${fixed.applied.length} fixes`)}><Icon d={I.wand} size={12} />Apply all fixes</Btn><Btn size="xs" onClick={() => onAddVariant({ ...fixed.config, name: `${config.name} (fixed)` })}>Add as new variant</Btn></div>
              </div>
            )}
            <div>
              <h3 className="mb-1.5 flex items-center justify-between text-xs font-semibold text-foreground">Prioritised recommendations {filter && <button type="button" className="text-2xs font-normal text-primary-text underline" onClick={() => setFilter(null)}>show all</button>}</h3>
              <ul className="space-y-2">
                {ev.findings.filter((f) => !filter || f.category === filter).map((f) => <FindingCard key={f.ruleId} f={f} onFix={f.fix ? () => onReplace(f.fix!(config), f.fixLabel || 'Fix') : undefined} />)}
                {ev.findings.filter((f) => !filter || f.category === filter).length === 0 && <li className="text-xs text-muted-foreground">No issues found{filter ? ' in this category' : ''}.</li>}
              </ul>
            </div>
            {ev.conflicts.length > 0 && (
              <div><h3 className="mb-1 text-xs font-semibold text-foreground">Conflicting decisions</h3>
                <ul className="space-y-1">{ev.conflicts.map((c) => <li key={c.ruleId} className="rounded border border-warning-200 bg-warning-50 p-2 text-2xs"><strong className="text-warning-text">{c.title}</strong><br /><span className="text-warning-text">{c.detail}</span></li>)}</ul></div>
            )}
            <div><h3 className="mb-1 text-xs font-semibold text-foreground">Strengths</h3>
              <ul className="space-y-0.5">{ev.strengths.map((s) => <li key={s.title} className="flex gap-1.5 text-2xs text-subtle-foreground"><span className="text-success-text" aria-hidden="true">✓</span>{s.title}</li>)}{!ev.strengths.length && <li className="text-2xs text-muted-foreground">None yet</li>}</ul></div>
            <CopyAlternatives config={config} weights={weights} onReplace={onReplace} />
          </div>
        )}
        {tab === 'a11y' && (
          <div className="space-y-2 p-3">
            <p className="text-2xs text-muted-foreground">Automated checks against WCAG 2.2 and platform guidance. Still test manually with a screen reader, keyboard and 200% zoom.</p>
            <ul className="divide-y divide-border rounded-lg border border-border">
              {a11y.map((ch) => (
                <li key={ch.id} className="p-2">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className={cx('grid h-4 w-4 flex-none place-items-center rounded-full text-2xs font-bold text-white', ch.status === 'pass' ? 'bg-success' : ch.status === 'fail' ? 'bg-destructive' : ch.status === 'warn' ? 'bg-warning' : 'bg-ink-400')}>{ch.status === 'pass' ? '✓' : ch.status === 'fail' ? '✕' : ch.status === 'warn' ? '!' : 'i'}</span>
                    <span className="sr-only">{ch.status}:</span>
                    <span className="flex-1 text-xs font-medium text-foreground">{ch.name}</span>
                    <span className="font-mono text-2xs text-muted-foreground">{ch.wcag}</span>
                  </div>
                  {ch.value && <p className="ml-6 text-2xs text-muted-foreground">{ch.value}</p>}
                  {ch.finding && <div className="ml-6 mt-1 space-y-1"><p className="text-2xs text-subtle-foreground">{ch.finding.detail}</p><p className="text-2xs text-subtle-foreground">→ {ch.finding.suggestion}</p>
                    <div className="flex flex-wrap items-center gap-1.5">{ch.finding.fix && <Btn size="xs" variant="primary" onClick={() => onReplace(ch.finding!.fix!(config), ch.finding!.fixLabel || 'Fix')}><Icon d={I.wand} size={11} />{ch.finding.fixLabel}</Btn>}<SourceLinks ids={ch.finding.sources} /></div></div>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {tab === 'advice' && (
          <div className="space-y-2 p-3">
            <p className="text-2xs text-muted-foreground">Updates as you change the configuration. Evidence levels show what is a standard, what is research, and what still needs testing.</p>
            {advise(config).map((a) => (
              <div key={a.q} className="rounded-lg border border-border p-2.5">
                <div className="mb-1 flex items-center justify-between"><span className="text-xs font-bold text-foreground">{a.q}{a.q === 'Next' ? ': after activation' : '?'}</span><EvidenceBadge e={a.evidence} /></div>
                <p className="text-xs leading-snug text-subtle-foreground">{a.text}</p>
                {a.sources.length > 0 && <div className="mt-1"><SourceLinks ids={a.sources} /></div>}
              </div>
            ))}
          </div>
        )}
        {tab === 'method' && <Method weights={weights} onWeights={onWeights} />}
        {tab === 'sources' && (
          <div className="space-y-2 p-3">
            <p className="text-2xs text-muted-foreground">Research library behind the rules ({SOURCES.length} sources). “Opened” means the page was checked when this library was compiled (Nov 2026). Sources are edited in <code>src/data/sources.ts</code>.</p>
            <ul className="space-y-1.5">{SOURCES.map((s) => (
              <li key={s.id} className="rounded border border-border p-2">
                <a href={s.url} target="_blank" rel="noreferrer" className="text-xs font-medium text-primary-text underline-offset-2 hover:underline">{s.title}</a>
                <p className="text-2xs text-muted-foreground">{s.org} · {s.kind}{s.verified ? ' · opened ✓' : ''}</p>
                <p className="text-2xs text-subtle-foreground">{s.note}</p>
              </li>))}</ul>
          </div>
        )}
      </div>
    </div>
  );
}

function FindingCard({ f, onFix }: { f: Finding; onFix?: () => void }) {
  return (
    <li className="rounded-lg border border-border p-2">
      <div className="flex flex-wrap items-center gap-1"><SeverityBadge s={f.severity} /><EvidenceBadge e={f.evidence} /><span className="text-2xs text-muted-foreground">{CATEGORIES.find((c) => c.id === f.category)!.label.split(' ')[0]} · −{f.deduction}{f.wcag ? ` · WCAG ${f.wcag}` : ''}</span></div>
      <p className="mt-1 text-xs font-semibold leading-snug text-foreground">{f.title}</p>
      <p className="text-2xs leading-snug text-subtle-foreground">{f.detail}</p>
      <p className="mt-0.5 text-2xs leading-snug text-foreground">→ {f.suggestion}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{onFix && <Btn size="xs" variant="primary" onClick={onFix}><Icon d={I.wand} size={11} />{f.fixLabel || 'Fix'}</Btn>}<SourceLinks ids={f.sources} /></div>
    </li>
  );
}

export function SourceLinks({ ids }: { ids: string[] }) {
  return <>{ids.map((id) => { const s = sourceById(id); return s ? <a key={id} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-2xs text-primary-text underline-offset-2 hover:underline" title={`${s.org}: ${s.title}`}>{shortName(s)}<Icon d={I.external} size={9} /></a> : null; })}</>;
}

function Ring({ value, tone }: { value: number; tone: 'good' | 'ok' | 'warn' | 'bad' }) {
  const r = 26, c = 2 * Math.PI * r;
  const col = { good: '#22c55e', ok: '#a3e635', warn: '#facc15', bad: '#f87171' }[tone];
  return (
    <div className="relative h-16 w-16 flex-none" role="img" aria-label={`Overall score ${value} out of 100`}>
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90"><circle cx="32" cy="32" r={r} fill="none" stroke={tok('ink-100')} strokeWidth="6" /><circle cx="32" cy="32" r={r} fill="none" stroke={col} strokeWidth="6" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} strokeLinecap="round" /></svg>
      <span className="absolute inset-0 grid place-items-center text-xl font-bold tabular-nums text-foreground">{value}</span>
    </div>
  );
}

function CopyAlternatives({ config, weights, onReplace }: { config: CTAConfig; weights: Weights; onReplace: Props['onReplace'] }) {
  const alts = analyzeCopy(config).alternatives;
  if (!alts.length) return null;
  const base = evaluate(config, weights).overall;
  return (
    <div><h3 className="mb-1 text-xs font-semibold text-foreground">Alternative labels</h3>
      <ul className="space-y-1">{alts.map((a) => { const s = evaluate(mergeCTA(config, { copy: { label: a } }), weights).overall; return (
        <li key={a} className="flex items-center justify-between gap-2 rounded border border-border px-2 py-1 text-xs"><span>“{a}”</span><span className="flex items-center gap-2"><span className={cx('tabular-nums text-2xs', s > base ? 'text-success-text' : s < base ? 'text-destructive-text' : 'text-muted-foreground')}>{s}</span><Btn size="xs" onClick={() => onReplace(mergeCTA(config, { copy: { label: a } }), `Label → ${a}`)}>Use</Btn></span></li>); })}</ul>
      <p className="mt-1 text-2xs text-muted-foreground">Heuristic copy score only. Real preference must be tested.</p>
    </div>
  );
}

function Method({ weights, onWeights }: { weights: Weights; onWeights: (w: Weights) => void }) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-3 p-3 text-xs text-subtle-foreground">
      <div><h3 className="font-semibold text-foreground">How the score is calculated</h3>
        <ol className="mt-1 list-decimal space-y-1 pl-4 text-2xs">
          <li>Every rule in the engine inspects the configuration and may raise a finding with a fixed point deduction (shown on each card).</li>
          <li>Each category starts at 100 and subtracts its findings’ deductions (floor 0).</li>
          <li>Overall = Σ (category score × weight) ÷ Σ weights.</li>
          <li>If any <em>critical</em> accessibility or trust finding exists, overall is capped at {CRITICAL_CAP}: excluding or deceiving users can’t be offset by polish elsewhere.</li>
        </ol>
      </div>
      <div className="space-y-1 text-2xs"><h3 className="text-xs font-semibold text-foreground">Evidence levels</h3>
        <p><EvidenceBadge e="standard" /> normative requirement (WCAG success criteria)</p>
        <p><EvidenceBadge e="research" /> published usability / behavioural research (NN/g, Baymard, FTC, academic)</p>
        <p><EvidenceBadge e="convention" /> platform guidelines and common practice (Apple HIG, Material)</p>
        <p><EvidenceBadge e="hypothesis" /> plausible but unproven; test with your users</p>
        <p className="text-muted-foreground">No conversion statistics are used or invented. The score measures design quality against guidance, not expected uplift.</p>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><h3 className="text-xs font-semibold text-foreground">Category weights</h3><Btn size="xs" onClick={() => onWeights({ ...DEFAULT_WEIGHTS })}>Reset</Btn></div>
        {CATEGORIES.map((c) => <Range key={c.id} label={`${c.label} (${total ? Math.round((weights[c.id] / total) * 100) : 0}% effective)`} value={weights[c.id]} min={0} max={40} onChange={(v) => onWeights({ ...weights, [c.id]: v })} />)}
        <p className="text-2xs text-muted-foreground">Weights are normalised, so they don’t need to add up to 100. Example: a checkout team may raise Interaction; a public-sector team may raise Accessibility.</p>
      </div>
    </div>
  );
}
