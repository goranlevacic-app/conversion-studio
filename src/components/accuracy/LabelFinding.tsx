// "Is this finding right?" on an audit finding: one click per finding for the accuracy programme.
import { useState } from 'react';
import { Btn, Select, cx } from '../ui';
import { label, labelOf, reviewer, ruleOf, ruleStats, addMissed, useAccuracy, MIN_LABELS, type Verdict } from '../../accuracy/labels';
import { CATEGORIES } from '../../audit/engine';
import { isSampleCapture } from '../../sample/isSample';

const V: { v: Verdict; text: string }[] = [{ v: 'correct', text: 'Correct' }, { v: 'wrong', text: 'Wrong' }, { v: 'unsure', text: 'Unsure' }];

export function LabelFinding({ rule, captureId, url, title }: { rule: string; captureId: string; url: string; title: string }) {
  useAccuracy();
  if (isSampleCapture(captureId)) return <p className="text-2xs text-muted-foreground">Not on sample pages: labels measure how accurate each rule is, so only real pages count.</p>;
  const cur = labelOf(rule, captureId);
  const s = ruleStats().find((x) => x.rule === ruleOf(rule));
  return (
    <div className="space-y-1">
      <div role="radiogroup" aria-label="Is this finding right?" className="flex flex-wrap items-center gap-1">
        {V.map(({ v, text }) => (
          <button key={v} type="button" role="radio" aria-checked={cur === v} onClick={() => label({ rule, captureId, url, title }, cur === v ? null : v)}
            className={cx('rounded-md border px-2 py-0.5 text-xs font-medium', cur === v ? (v === 'correct' ? 'border-success-600 bg-success-50 text-success-text' : v === 'wrong' ? 'border-danger-600 bg-danger-50 text-destructive-text' : 'border-ink-500 bg-muted text-foreground') : 'border-border text-subtle-foreground hover:bg-hover')}>{text}</button>
        ))}
        <span className="text-2xs text-muted-foreground">as {reviewer()}</span>
      </div>
      <p className="text-2xs text-muted-foreground">Rule <code>{ruleOf(rule)}</code>: {s?.n ? `${s.correct} of ${s.n} labelled occurrences correct${s.n < MIN_LABELS ? ` (needs ${MIN_LABELS} for a verdict)` : s.status === 'verified' ? ' · verified' : ' · below the 90% bar, not scored'}` : 'no labels yet'}.</p>
    </div>
  );
}

export function ReportMissed({ captureId, url, flash }: { captureId: string; url: string; flash: (m: string) => void }) {
  const [open, setOpen] = useState(false), [cat, setCat] = useState('accessibility'), [note, setNote] = useState('');
  if (isSampleCapture(captureId)) return null;
  if (!open) return <button type="button" className="text-xs text-primary-text underline" onClick={() => setOpen(true)}>Something the audit missed?</button>;
  return (
    <div className="space-y-1.5 rounded-md border border-border p-2 text-xs">
      <Select label="Category" value={cat} onChange={setCat} options={CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
      <label className="block"><span className="text-xs font-medium text-subtle-foreground">What did it miss?</span><textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={2} className="mt-1 w-full rounded-md border border-border bg-card p-1.5" /></label>
      <div className="flex gap-2"><Btn size="xs" variant="primary" disabled={!note.trim()} onClick={() => { addMissed({ captureId, url, category: cat, note: note.trim() }); setNote(''); setOpen(false); flash('Recorded as a missed problem (counts towards recall)'); }}>Record</Btn><Btn size="xs" onClick={() => setOpen(false)}>Cancel</Btn></div>
    </div>
  );
}
