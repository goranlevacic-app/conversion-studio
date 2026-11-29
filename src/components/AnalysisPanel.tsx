import { useMemo, useState } from 'react';
import type { CTAConfig, Category, Finding, Weights } from '../engine/types';
import { evaluate, applyAllFixes, CATEGORIES, scoreBand, CRITICAL_CAP } from '../engine/scoring';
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
  const band = scoreBand(ev.overall);
  const a11y = useMemo(() => accessibilityChecks(config), [config]);
  const a11yFails = a11y.filter((x) => x.status === 'fail').length;

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-ink-200 px-2"><Tabs label="Analysis" value={tab} onChange={setTab} tabs={[{ id: 'score', label: 'Score' }, { id: 'a11y', label: <>Accessibility{a11yFails > 0 && <span className="ml-1 rounded-full bg-red-600 px-1.5 text-[10px] text-white">{a11yFails}</span>}</> }, { id: 'advice', label: 'Advisor' }, { id: 'method', label: 'Method' }, { id: 'sources', label: 'Sources' }]} /></div>
      <div className="flex-1 overflow-y-auto">
        {tab === 'score' && (
          <div className="space-y-4 p-3">
            <div className="flex items-center gap-3">
              <Ring value={ev.overall} tone={band.tone} />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-ink-900">{band.label}</p>
                <p className="text-[11px] leading-snug text-ink-500">Heuristic design assessment, <strong>not</strong> a conversion prediction. Validate with a real experiment.</p>
                {ev.findings.some((f) => f.severity === 'critical' && ['accessibility', 'trust'].includes(f.category)) && <p className="mt-1 text-[11px] text-red-700">Capped at {CRITICAL_CAP} because of a critical accessibility or trust issue.</p>}
              </div>
            </div>
            <ul className="space-y-1" aria-label="Category scores">
              {ev.categories.map((cs) => {
                const meta = CATEGORIES.find((x) => x.id === cs.category)!;
                return (
                  <li key={cs.category}>
                    <button type="button" aria-pressed={filter === cs.category} onClick={() => setFilter(filter === cs.category ? null : cs.category)} className={cx('w-full rounded px-1.5 py-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', filter === cs.category ? 'bg-accent-50' : 'hover:bg-ink-50')} title={meta.blurb}>
                      <div className="flex items-center justify-between text-[11px]"><span className="text-ink-700">{meta.label} <span className="text-ink-400">· {weights[cs.category]}%</span></span><span className="font-semibold tabular-nums">{cs.score}</span></div>
                      <div className="mt-0.5 h-1.5 rounded-full bg-ink-100"><div className={cx('h-full rounded-full', cs.score >= 85 ? 'bg-green-600' : cs.score >= 60 ? 'bg-yellow-500' : 'bg-red-500')} style={{ width: `${cs.score}%` }} /></div>
                    </button>
                  </li>
                );
              })}
            </ul>
            {fixed.applied.length > 0 && (
              <div className="rounded-lg border border-accent-100 bg-accent-50 p-2.5">
                <p className="text-[12px] font-semibold text-ink-900">Suggested alternative: apply {fixed.applied.length} fixes → {fixedScore}</p>
                <p className="text-[11px] text-ink-600">Applies every one-click fix below. You can undo.</p>
                <div className="mt-2 flex gap-1.5"><Btn size="xs" variant="primary" onClick={() => onReplace(fixed.config, `Applied ${fixed.applied.length} fixes`)}><Icon d={I.wand} size={12} />Apply all fixes</Btn><Btn size="xs" onClick={() => onAddVariant({ ...fixed.config, name: `${config.name} (fixed)` })}>Add as new variant</Btn></div>
              </div>
            )}
            <div>
              <h3 className="mb-1.5 flex items-center justify-between text-[12px] font-semibold text-ink-800">Prioritised recommendations {filter && <button type="button" className="text-[11px] font-normal text-accent-700 underline" onClick={() => setFilter(null)}>show all</button>}</h3>
              <ul className="space-y-2">
                {ev.findings.filter((f) => !filter || f.category === filter).map((f) => <FindingCard key={f.ruleId} f={f} onFix={f.fix ? () => onReplace(f.fix!(config), f.fixLabel || 'Fix') : undefined} />)}
                {ev.findings.filter((f) => !filter || f.category === filter).length === 0 && <li className="text-[12px] text-ink-500">No issues found{filter ? ' in this category' : ''}.</li>}
              </ul>
            </div>
            {ev.conflicts.length > 0 && (
              <div><h3 className="mb-1 text-[12px] font-semibold text-ink-800">Conflicting decisions</h3>
                <ul className="space-y-1">{ev.conflicts.map((c) => <li key={c.ruleId} className="rounded border border-amber-200 bg-amber-50 p-2 text-[11px]"><strong className="text-amber-900">{c.title}</strong><br /><span className="text-amber-800">{c.detail}</span></li>)}</ul></div>
            )}
            <div><h3 className="mb-1 text-[12px] font-semibold text-ink-800">Strengths</h3>
              <ul className="space-y-0.5">{ev.strengths.map((s) => <li key={s.title} className="flex gap-1.5 text-[11px] text-ink-700"><span className="text-green-600" aria-hidden="true">✓</span>{s.title}</li>)}{!ev.strengths.length && <li className="text-[11px] text-ink-400">None yet</li>}</ul></div>
            <CopyAlternatives config={config} weights={weights} onReplace={onReplace} />
          </div>
        )}
        {tab === 'a11y' && (
          <div className="space-y-2 p-3">
            <p className="text-[11px] text-ink-500">Automated checks against WCAG 2.2 and platform guidance. Still test manually with a screen reader, keyboard and 200% zoom.</p>
            <ul className="divide-y divide-ink-100 rounded-lg border border-ink-200">
              {a11y.map((ch) => (
                <li key={ch.id} className="p-2">
                  <div className="flex items-center gap-2">
                    <span aria-hidden="true" className={cx('grid h-4 w-4 flex-none place-items-center rounded-full text-[10px] font-bold text-white', ch.status === 'pass' ? 'bg-green-600' : ch.status === 'fail' ? 'bg-red-600' : ch.status === 'warn' ? 'bg-amber-500' : 'bg-ink-400')}>{ch.status === 'pass' ? '✓' : ch.status === 'fail' ? '✕' : ch.status === 'warn' ? '!' : 'i'}</span>
                    <span className="sr-only">{ch.status}:</span>
                    <span className="flex-1 text-[12px] font-medium text-ink-800">{ch.name}</span>
                    <span className="font-mono text-[10px] text-ink-400">{ch.wcag}</span>
                  </div>
                  {ch.value && <p className="ml-6 text-[11px] text-ink-500">{ch.value}</p>}
                  {ch.finding && <div className="ml-6 mt-1 space-y-1"><p className="text-[11px] text-ink-700">{ch.finding.detail}</p><p className="text-[11px] text-ink-600">→ {ch.finding.suggestion}</p>
                    <div className="flex flex-wrap items-center gap-1.5">{ch.finding.fix && <Btn size="xs" variant="primary" onClick={() => onReplace(ch.finding!.fix!(config), ch.finding!.fixLabel || 'Fix')}><Icon d={I.wand} size={11} />{ch.finding.fixLabel}</Btn>}<SourceLinks ids={ch.finding.sources} /></div></div>}
                </li>
              ))}
            </ul>
          </div>
        )}
        {tab === 'advice' && (
          <div className="space-y-2 p-3">
            <p className="text-[11px] text-ink-500">Updates as you change the configuration. Evidence levels show what is a standard, what is research, and what still needs testing.</p>
            {advise(config).map((a) => (
              <div key={a.q} className="rounded-lg border border-ink-200 p-2.5">
                <div className="mb-1 flex items-center justify-between"><span className="text-[12px] font-bold text-ink-900">{a.q}{a.q === 'Next' ? ': after activation' : '?'}</span><EvidenceBadge e={a.evidence} /></div>
                <p className="text-[12px] leading-snug text-ink-700">{a.text}</p>
                {a.sources.length > 0 && <div className="mt-1"><SourceLinks ids={a.sources} /></div>}
              </div>
            ))}
          </div>
        )}
        {tab === 'method' && <Method weights={weights} onWeights={onWeights} />}
        {tab === 'sources' && (
          <div className="space-y-2 p-3">
            <p className="text-[11px] text-ink-500">Research library behind the rules ({SOURCES.length} sources). “Opened” means the page was checked when this library was compiled (Nov 2026). Sources are edited in <code>src/data/sources.ts</code>.</p>
            <ul className="space-y-1.5">{SOURCES.map((s) => (
              <li key={s.id} className="rounded border border-ink-100 p-2">
                <a href={s.url} target="_blank" rel="noreferrer" className="text-[12px] font-medium text-accent-700 underline-offset-2 hover:underline">{s.title}</a>
                <p className="text-[11px] text-ink-500">{s.org} · {s.kind}{s.verified ? ' · opened ✓' : ''}</p>
                <p className="text-[11px] text-ink-700">{s.note}</p>
              </li>))}</ul>
          </div>
        )}
      </div>
    </div>
  );
}

function FindingCard({ f, onFix }: { f: Finding; onFix?: () => void }) {
  return (
    <li className="rounded-lg border border-ink-200 p-2">
      <div className="flex flex-wrap items-center gap-1"><SeverityBadge s={f.severity} /><EvidenceBadge e={f.evidence} /><span className="text-[10px] text-ink-400">{CATEGORIES.find((c) => c.id === f.category)!.label.split(' ')[0]} · −{f.deduction}{f.wcag ? ` · WCAG ${f.wcag}` : ''}</span></div>
      <p className="mt-1 text-[12px] font-semibold leading-snug text-ink-900">{f.title}</p>
      <p className="text-[11px] leading-snug text-ink-600">{f.detail}</p>
      <p className="mt-0.5 text-[11px] leading-snug text-ink-800">→ {f.suggestion}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">{onFix && <Btn size="xs" variant="primary" onClick={onFix}><Icon d={I.wand} size={11} />{f.fixLabel || 'Fix'}</Btn>}<SourceLinks ids={f.sources} /></div>
    </li>
  );
}

export function SourceLinks({ ids }: { ids: string[] }) {
  return <>{ids.map((id) => { const s = sourceById(id); return s ? <a key={id} href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-[10px] text-accent-700 underline-offset-2 hover:underline" title={`${s.org}: ${s.title}`}>{shortName(s)}<Icon d={I.external} size={9} /></a> : null; })}</>;
}

function Ring({ value, tone }: { value: number; tone: 'good' | 'ok' | 'warn' | 'bad' }) {
  const r = 26, c = 2 * Math.PI * r;
  const col = { good: '#22c55e', ok: '#a3e635', warn: '#facc15', bad: '#f87171' }[tone];
  return (
    <div className="relative h-16 w-16 flex-none" role="img" aria-label={`Overall score ${value} out of 100`}>
      <svg viewBox="0 0 64 64" className="h-16 w-16 -rotate-90"><circle cx="32" cy="32" r={r} fill="none" stroke={tok('ink-100')} strokeWidth="6" /><circle cx="32" cy="32" r={r} fill="none" stroke={col} strokeWidth="6" strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} strokeLinecap="round" /></svg>
      <span className="absolute inset-0 grid place-items-center text-[18px] font-bold tabular-nums text-ink-900">{value}</span>
    </div>
  );
}

function CopyAlternatives({ config, weights, onReplace }: { config: CTAConfig; weights: Weights; onReplace: Props['onReplace'] }) {
  const alts = analyzeCopy(config).alternatives;
  if (!alts.length) return null;
  const base = evaluate(config, weights).overall;
  return (
    <div><h3 className="mb-1 text-[12px] font-semibold text-ink-800">Alternative labels</h3>
      <ul className="space-y-1">{alts.map((a) => { const s = evaluate(mergeCTA(config, { copy: { label: a } }), weights).overall; return (
        <li key={a} className="flex items-center justify-between gap-2 rounded border border-ink-100 px-2 py-1 text-[12px]"><span>“{a}”</span><span className="flex items-center gap-2"><span className={cx('tabular-nums text-[11px]', s > base ? 'text-green-700' : s < base ? 'text-red-700' : 'text-ink-400')}>{s}</span><Btn size="xs" onClick={() => onReplace(mergeCTA(config, { copy: { label: a } }), `Label → ${a}`)}>Use</Btn></span></li>); })}</ul>
      <p className="mt-1 text-[10px] text-ink-400">Heuristic copy score only. Real preference must be tested.</p>
    </div>
  );
}

function Method({ weights, onWeights }: { weights: Weights; onWeights: (w: Weights) => void }) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-3 p-3 text-[12px] text-ink-700">
      <div><h3 className="font-semibold text-ink-900">How the score is calculated</h3>
        <ol className="mt-1 list-decimal space-y-1 pl-4 text-[11px]">
          <li>Every rule in the engine inspects the configuration and may raise a finding with a fixed point deduction (shown on each card).</li>
          <li>Each category starts at 100 and subtracts its findings’ deductions (floor 0).</li>
          <li>Overall = Σ (category score × weight) ÷ Σ weights.</li>
          <li>If any <em>critical</em> accessibility or trust finding exists, overall is capped at {CRITICAL_CAP}: excluding or deceiving users can’t be offset by polish elsewhere.</li>
        </ol>
      </div>
      <div className="space-y-1 text-[11px]"><h3 className="text-[12px] font-semibold text-ink-900">Evidence levels</h3>
        <p><EvidenceBadge e="standard" /> normative requirement (WCAG success criteria)</p>
        <p><EvidenceBadge e="research" /> published usability / behavioural research (NN/g, Baymard, FTC, academic)</p>
        <p><EvidenceBadge e="convention" /> platform guidelines and common practice (Apple HIG, Material)</p>
        <p><EvidenceBadge e="hypothesis" /> plausible but unproven; test with your users</p>
        <p className="text-ink-500">No conversion statistics are used or invented. The score measures design quality against guidance, not expected uplift.</p>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between"><h3 className="text-[12px] font-semibold text-ink-900">Category weights</h3><Btn size="xs" onClick={() => onWeights({ ...DEFAULT_WEIGHTS })}>Reset</Btn></div>
        {CATEGORIES.map((c) => <Range key={c.id} label={`${c.label} (${total ? Math.round((weights[c.id] / total) * 100) : 0}% effective)`} value={weights[c.id]} min={0} max={40} onChange={(v) => onWeights({ ...weights, [c.id]: v })} />)}
        <p className="text-[11px] text-ink-500">Weights are normalised, so they don’t need to add up to 100. Example: a checkout team may raise Interaction; a public-sector team may raise Accessibility.</p>
      </div>
    </div>
  );
}
