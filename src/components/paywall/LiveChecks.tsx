// Measured checks from a live page / Figma frame, shown in the analysis dialog and on the Score tab.
import { useState } from 'react';
import type { LiveCheck, LiveReport } from '../../live/analyze';
import { loadCapture, type Capture } from '../../live/capture';
import { CaptureStudio } from './CaptureStudio';
import { cx } from '../ui';

/** Asks the studio to add a design (used from a reopened capture). */
export const CREATE_EVENT = 'cs:create-paywall';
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
  const [cap, setCap] = useState<Capture | null>(null);
  const [capErr, setCapErr] = useState('');
  const openCapture = async () => { setCapErr(''); try { const c = report.captureId ? await loadCapture(report.captureId) : undefined; if (c) setCap(c); else setCapErr('The capture isn’t stored in this browser any more (captures stay in the browser that made them). Capture the page again.'); } catch (e) { setCapErr((e as Error).message); } };
  const problems = report.checks.filter((c) => c.tone === 'bad' || c.tone === 'warn').length;
  const unsure = report.evidence.filter((e) => e.status !== 'found').length;
  return (
    <details className="rounded-lg border border-sky-300 bg-sky-50/40 p-2.5" open={problems > 0}>
      <summary className="cursor-pointer text-[12px] font-semibold text-ink-900">Measured on the {report.flow ? `Figma ${report.flow.prototype ? 'prototype' : 'flow'} (${report.flow.screens.length} screens)` : report.source.kind === 'figma' ? 'Figma frame' : 'live page'} <span className="font-normal text-ink-500">· {problems} issue{problems === 1 ? '' : 's'}</span></summary>
      <p className="mb-2 mt-1 text-[11.5px] text-ink-600">Rebuilt from “{report.source.title}”{report.source.url ? <> (<a className="text-accent-700 underline" href={report.source.url} target="_blank" rel="noreferrer noopener">open</a>)</> : null} on {new Date(report.capturedAt).toLocaleDateString()}. These are measurements of the original; the scores below rate the rebuilt design. {unsure ? `${unsure} answers were guesses or couldn’t be seen.` : ''}</p>
      {report.flow && <p className="mb-2 text-[11.5px] text-ink-700"><span className="font-medium">Screens:</span> {report.flow.screens.map((x) => `${x.name} (${ROLE_LABEL[x.role].toLowerCase()})`).join(' → ')}</p>}
      {report.devices && (
        <div className="mb-2 rounded-md bg-surface p-2 text-[11.5px]">
          <div className="mb-1 font-medium text-ink-800">Production capture</div>
          <ul className="space-y-0.5">{report.devices.map((d) => <li key={d.device}>{d.device} {d.width}×{d.height}: <span className="text-red-700">{d.counts.bad} problems</span>, <span className="text-amber-800">{d.counts.warn} warnings</span></li>)}</ul>
          <button type="button" onClick={() => void openCapture()} className="mt-1 font-medium text-accent-700 underline">Open the capture with annotations</button>
          {capErr && <p role="alert" className="mt-1 text-red-700">{capErr}</p>}
        </div>
      )}
      {cap && <CaptureStudio capture={cap} onClose={() => setCap(null)} onCreate={(np) => { setCap(null); window.dispatchEvent(new CustomEvent(CREATE_EVENT, { detail: np })); }} />}
      <LiveChecksList checks={report.checks} />
    </details>
  );
}
