// Measured checks from a live page / Figma frame, shown in the analysis dialog and on the Score tab.
import type { LiveCheck, LiveReport } from '../../live/analyze';
import { cx } from '../ui';
import { ROLE_LABEL } from '../../live/flow';

const TONE: Record<LiveCheck['tone'], { dot: string; sr: string }> = { bad: { dot: 'bg-red-500', sr: 'Problem' }, warn: { dot: 'bg-amber-500', sr: 'Warning' }, good: { dot: 'bg-green-500', sr: 'OK' }, info: { dot: 'bg-sky-500', sr: 'Note' } };

export function LiveChecksList({ checks }: { checks: LiveCheck[] }) {
  return (
    <ul className="space-y-1.5">
      {checks.map((c) => (
        <li key={c.id} className="flex gap-2 text-[12.5px] leading-relaxed">
          <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', TONE[c.tone].dot)} />
          <div className="min-w-0">
            <div className="font-medium text-ink-950"><span className="sr-only">{TONE[c.tone].sr}: </span>{c.title}{c.standard && <span className="ml-1.5 rounded bg-ink-100 px-1.5 py-px text-[11px] font-normal text-ink-600">{c.standard}</span>}</div>
            <div className="text-[12px] text-ink-600">{c.detail}</div>
            {c.examples?.length ? <ul className="mt-0.5 space-y-0.5 text-[11.5px] text-ink-500">{c.examples.map((x) => <li key={x} className="truncate">{x}</li>)}</ul> : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Score tab card: what was measured on the original page this design was rebuilt from. */
export function LiveReportCard({ report }: { report: LiveReport }) {
  const problems = report.checks.filter((c) => c.tone === 'bad' || c.tone === 'warn').length;
  const unsure = report.evidence.filter((e) => e.status !== 'found').length;
  return (
    <details className="rounded-lg border border-sky-300 bg-sky-50/40 p-2.5" open={problems > 0}>
      <summary className="cursor-pointer text-[12px] font-semibold text-ink-900">Measured on the {report.flow ? `Figma ${report.flow.prototype ? 'prototype' : 'flow'} (${report.flow.screens.length} screens)` : report.source.kind === 'figma' ? 'Figma frame' : 'live page'} <span className="font-normal text-ink-500">· {problems} issue{problems === 1 ? '' : 's'}</span></summary>
      <p className="mb-2 mt-1 text-[11.5px] text-ink-600">Rebuilt from “{report.source.title}”{report.source.url ? <> (<a className="text-accent-700 underline" href={report.source.url} target="_blank" rel="noreferrer noopener">open</a>)</> : null} on {new Date(report.capturedAt).toLocaleDateString()}. These are measurements of the original; the scores below rate the rebuilt design. {unsure ? `${unsure} answers were guesses or couldn’t be seen.` : ''}</p>
      {report.flow && <p className="mb-2 text-[11.5px] text-ink-700"><span className="font-medium">Screens:</span> {report.flow.screens.map((x) => `${x.name} (${ROLE_LABEL[x.role].toLowerCase()})`).join(' → ')}</p>}
      <LiveChecksList checks={report.checks} />
    </details>
  );
}
