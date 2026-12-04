// An audited page shared by a teammate: its scores and findings, without the capture itself.
import { snapshotOf } from '../../cloud/kinds';
import { CONFIDENCE, SEVERITY_LABEL, byPriority } from '../../evidence/finding';
import { CommentThread } from './Comments';
import { cx } from '../ui';

const DOT = { critical: 'bg-red-600', major: 'bg-orange-500', minor: 'bg-amber-400', info: 'bg-sky-500' } as const;

export function PageSummary({ captureId, flash }: { captureId: string; flash: (m: string) => void }) {
  const s = snapshotOf(captureId);
  if (!s) return null;
  const findings = [...s.findings].sort(byPriority);
  return (
    <div className="h-full overflow-y-auto p-4 text-[12.5px]">
      <div className="mx-auto max-w-3xl space-y-3">
        <header className="flex flex-wrap items-start gap-3">
          {s.thumb && <img src={s.thumb} alt={`First screen of ${s.ref.title}`} className="w-40 rounded-md border border-ink-200" />}
          <div className="min-w-0 flex-1">
            <h2 className="text-[16px] font-semibold text-ink-950">{s.ref.title}</h2>
            <p className="truncate text-ink-500">{s.ref.url}</p>
            <p className="mt-1 text-ink-700">Score {s.overall ?? '–'} · captured {new Date(s.ref.capturedAt).toLocaleString()}</p>
            <p className="mt-1 rounded-md bg-sky-50 p-2 text-sky-900">Shared from another device: the summary is here, the screenshots stay where the page was captured. Capture the page again from the left to see it annotated.</p>
          </div>
        </header>
        <section aria-label="Scores by category" className="flex flex-wrap gap-1.5">{s.scores.filter((x) => x.score !== null).map((x) => <span key={x.id} className="rounded-md border border-ink-200 px-2 py-0.5">{x.label} <strong className="tabular-nums">{x.score}</strong></span>)}</section>
        <section aria-label="Findings">
          <h3 className="mb-1 text-[13px] font-semibold">Findings ({findings.length})</h3>
          <ul className="space-y-1">{findings.map((f) => (
            <li key={f.key} className="rounded-md border border-ink-200 bg-surface p-2">
              <details>
                <summary className="flex cursor-pointer items-start gap-2"><span aria-hidden className={cx('mt-1.5 h-2.5 w-2.5 flex-none rounded-full', DOT[f.severity])} /><span><span className="sr-only">{SEVERITY_LABEL[f.severity]}: </span><strong className="font-medium">{f.title}</strong> <span className="text-ink-500">· {f.where ?? f.category} · {CONFIDENCE[f.evidence].label}</span></span></summary>
                <div className="mt-1.5 space-y-1.5 pl-4"><p>{f.problem}</p><p><strong>Do:</strong> {f.recommendation}</p><CommentThread kind="finding" id={f.key} flash={flash} /></div>
              </details>
            </li>
          ))}</ul>
        </section>
        {s.limits.length > 0 && <details><summary className="cursor-pointer text-ink-600">What this audit couldn’t see</summary><ul className="mt-1 list-disc pl-5 text-ink-600">{s.limits.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
      </div>
    </div>
  );
}
