// One vocabulary for how the app knows something: Measured, Judged, Predicted.
// For someone new (after the first question), the first tag of each kind they meet explains itself once,
// in place; the same goes for other one-time notes (FirstTimeNote), such as why a score says Draft.
import { useEffect, useState, type ReactNode } from 'react';
import { readOnboarding, seen, markSeen } from '../../onboarding/checklist';
import { cx } from '../ui';

export type EvidenceKind = 'measured' | 'judged' | 'predicted';
export const EVIDENCE: Record<EvidenceKind, { label: string; tone: string; explain: string }> = {
  measured: { label: 'Measured', tone: 'bg-success-100 text-success-text', explain: 'Read from the page or design itself: contrast ratios, text and tap-target sizes, positions, load weight. Or from your own analytics, when connected.' },
  judged: { label: 'Judged', tone: 'bg-violet-100 text-violet-900', explain: 'Checked against WCAG 2.2, platform guidelines and published research, or inferred from the content. It can be wrong; each finding says how confident it is.' },
  predicted: { label: 'Predicted', tone: 'bg-warning-100 text-warning-text', explain: 'What people are likely to do, such as where they look or click. Only a test with real people shows the real effect.' },
};

// Only one place on screen explains a given thing.
const claimed = new Set<string>();
function useFirstTime(id: string) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!readOnboarding().started || seen(id) || claimed.has(id)) return;
    claimed.add(id); setShow(true); markSeen(id);
    return () => { claimed.delete(id); };
  }, [id]);
  return [show, () => setShow(false)] as const;
}

function Note({ title, children, onClose, className }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  return (
    <span role="note" aria-label={title} className={cx('mt-1 block w-full max-w-sm rounded-md border border-accent-300 bg-primary-soft p-2 text-left text-xs font-normal normal-case leading-relaxed tracking-normal text-foreground', className)}>
      <strong className="block font-semibold">{title}</strong>{children}
      <button type="button" onClick={onClose} className="mt-1 block font-medium text-primary-text underline">Got it</button>
    </span>
  );
}

export function EvidenceTag({ kind, className }: { kind: EvidenceKind; className?: string }) {
  const e = EVIDENCE[kind];
  const [show, hide] = useFirstTime(`label:${kind}`);
  return (
    <>
      <span title={e.explain} className={cx('rounded px-1.5 py-px text-2xs font-medium', e.tone, className)}>{e.label}</span>
      {show && <Note title={`What “${e.label}” means`} onClose={hide}>{e.explain}</Note>}
    </>
  );
}

/** A note shown once to someone new, the first time the thing it explains appears. */
export function FirstTimeNote({ id, title, children, className }: { id: string; title: string; children: ReactNode; className?: string }) {
  const [show, hide] = useFirstTime(id);
  return show ? <Note title={title} onClose={hide} className={className}>{children}</Note> : null;
}

export const DRAFT_NOTE = 'A template is written to score well, but its claims, testimonial and numbers aren’t yours yet. Until you replace or confirm them, the score stops at 75, so a blank template can’t pass for a finished design.';
