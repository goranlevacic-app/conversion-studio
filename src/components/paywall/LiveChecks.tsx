// Measured checks from a live page / Figma frame, shown in the analysis dialog and on the Score tab.
import { useState } from 'react';
import type { LiveCheck, LiveReport } from '../../live/analyze';
import { loadCapture, type Capture } from '../../live/capture';
import { CaptureStudio } from './CaptureStudio';
import { cx } from '../ui';

/** Asks the studio to add a design (used from a reopened capture). */
export const CREATE_EVENT = 'cs:create-paywall';
import { ROLE_LABEL } from '../../live/flow';

const TONE: Record<LiveCheck['tone'], { dot: string; sr: string }> = { bad: { dot: 'bg-destructive', sr: 'Problem' }, warn: { dot: 'bg-warning', sr: 'Warning' }, good: { dot: 'bg-success', sr: 'OK' }, info: { dot: 'bg-info', sr: 'Note' } };

export function LiveChecksList({ checks }: { checks: LiveCheck[] }) {
  return (
    <ul className="space-y-1.5">
      {checks.map((c) => (
        <li key={c.id} className="flex gap-2 text-sm leading-relaxed">
          <span aria-hidden className={cx('mt-1.5 h-2 w-2 flex-none rounded-full', TONE[c.tone].dot)} />
          <div className="min-w-0">
            <div className="font-medium text-foreground"><span className="sr-only">{TONE[c.tone].sr}: </span>{c.title}{c.standard && <span className="ml-1.5 rounded bg-muted px-1.5 py-px text-2xs font-normal text-subtle-foreground">{c.standard}</span>}</div>
            <div className="text-xs text-subtle-foreground">{c.detail}</div>
            {c.examples?.length ? <ul className="mt-0.5 space-y-0.5 text-xs text-muted-foreground">{c.examples.map((x) => <li key={x} className="truncate">{x}</li>)}</ul> : null}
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
    <details className="rounded-lg border border-info-300 bg-info-50/40 p-2.5" open={problems > 0}>
      <summary className="cursor-pointer text-xs font-semibold text-foreground">Measured on the {report.flow ? `Figma ${report.flow.prototype ? 'prototype' : 'flow'} (${report.flow.screens.length} screens)` : report.source.kind === 'figma' ? 'Figma frame' : 'live page'} <span className="font-normal text-muted-foreground">· {problems} issue{problems === 1 ? '' : 's'}</span></summary>
      <p className="mb-2 mt-1 text-xs text-subtle-foreground">Rebuilt from “{report.source.title}”{report.source.url ? <> (<a className="text-primary-text underline" href={report.source.url} target="_blank" rel="noreferrer noopener">open</a>)</> : null} on {new Date(report.capturedAt).toLocaleDateString()}. These are measurements of the original; the scores below rate the rebuilt design. {unsure ? `${unsure} answers were guesses or couldn’t be seen.` : ''}</p>
      {report.flow && <p className="mb-2 text-xs text-subtle-foreground"><span className="font-medium">Screens:</span> {report.flow.screens.map((x) => `${x.name} (${ROLE_LABEL[x.role].toLowerCase()})`).join(' → ')}</p>}
      {report.devices && (
        <div className="mb-2 rounded-md bg-card p-2 text-xs">
          <div className="mb-1 font-medium text-foreground">Production capture</div>
          <ul className="space-y-0.5">{report.devices.map((d) => <li key={d.device}>{d.device} {d.width}×{d.height}: <span className="text-destructive-text">{d.counts.bad} problems</span>, <span className="text-warning-text">{d.counts.warn} warnings</span></li>)}</ul>
          <button type="button" onClick={() => void openCapture()} className="mt-1 font-medium text-primary-text underline">Open the capture with annotations</button>
          {capErr && <p role="alert" className="mt-1 text-destructive-text">{capErr}</p>}
        </div>
      )}
      {cap && <CaptureStudio capture={cap} onClose={() => setCap(null)} onCreate={(np) => { setCap(null); window.dispatchEvent(new CustomEvent(CREATE_EVENT, { detail: np })); }} />}
      <LiveChecksList checks={report.checks} />
    </details>
  );
}
