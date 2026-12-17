import type { ReactNode } from 'react';
import { Text } from './ui';
import { hypothesisSentence } from '../decisions/tests';

/**
 * The one hypothesis form, used for every kind of test: If we … / for … / then … / because …
 * Tests that check the hypothesis automatically (sessions with people) put their own controls in
 * the "for" and "then" slots (a version, a measure and a direction); the shape and wording stay the same.
 */
export function HypothesisFields({ change, onChange, who, then, because, onBecause, preview, placeholders }: {
  change: string; onChange: (v: string) => void;
  /** The "for…" control. */
  who: ReactNode;
  /** The "then…" control(s). */
  then: ReactNode;
  because: string; onBecause: (v: string) => void;
  /** The sentence as it reads, from the current values. */
  preview: { who?: string; then: string };
  placeholders?: { change?: string; because?: string };
}) {
  return (
    <fieldset className="space-y-2 rounded-md border border-border p-3">
      <legend className="px-1 text-xs font-semibold text-subtle-foreground">Hypothesis</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <Text label="If we…" value={change} onChange={onChange} placeholder={placeholders?.change ?? 'the change'} />
        {who}
        {then}
        <Text label="because…" value={because} onChange={onBecause} placeholder={placeholders?.because ?? 'the finding or reason'} />
      </div>
      {change.trim() && <p className="text-xs text-subtle-foreground" aria-live="polite"><span className="font-medium text-foreground">Reads as:</span> {hypothesisSentence({ change: change.trim(), who: preview.who, then: preview.then, because: because.trim() })}</p>}
    </fieldset>
  );
}
