// "Fix these first": three findings to start with, each saying why it is here.
import { useEffect } from 'react';
import type { FixPick } from '../../decisions/fixFirst';
import type { Finding } from '../../evidence/finding';
import { outcomeInfo, type ProjectContext } from '../../project/goal';
import { TrustChip } from '../accuracy/TrustChip';
import { BasisChip, cx } from '../ui';
import { track } from '../../lib/usage';

const SEV_DOT = { critical: 'bg-danger-600', major: 'bg-orange-600', minor: 'bg-warning-500', info: 'bg-info-600' } as const;

export function FixFirstList({ picks, onOpen, where, ctx, sample, className }: { picks: FixPick[]; onOpen: (f: Finding) => void; where: 'page' | 'overview'; ctx: ProjectContext; sample?: boolean; className?: string }) {
  useEffect(() => { if (picks.length) track('fix_first_shown', { count: picks.length, where, sample: !!sample }); }, [picks.length, where]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!picks.length) return null;
  const goal = outcomeInfo(ctx.outcome);
  return (
    <section aria-labelledby={`ff-${where}`} className={cx('rounded-xl border border-accent-200 bg-primary-soft/50', className)}>
      <div className="px-4 pb-1 pt-3">
        <h3 id={`ff-${where}`} className="text-sm font-semibold text-foreground">Fix these first</h3>
        <p className="text-xs text-muted-foreground">Severity × evidence × how quick the fix is{goal ? ` × what matters for ${goal.label.toLowerCase()}` : ''}. A starting point, not a forecast.</p>
      </div>
      <ol className="divide-y divide-border/70">
        {picks.map((p, n) => (
          <li key={p.finding.key}>
            <button type="button" onClick={() => { track('finding_opened', { from: 'fix_first', basis: p.finding.evidence === 'measured' ? 'measured' : 'judged', sample: !!sample }); onOpen(p.finding); }}
              className="flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-card/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <span aria-hidden className="mt-0.5 grid h-5 w-5 flex-none place-items-center rounded-full bg-card text-2xs font-semibold text-foreground ring-1 ring-border">{n + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2"><span aria-hidden className={cx('h-1.5 w-1.5 flex-none rounded-full', SEV_DOT[p.finding.severity])} /><span className="truncate text-sm font-medium text-foreground">{p.finding.title}</span></span>
                <span className="mt-0.5 block text-xs text-subtle-foreground">{p.reasons.join(' · ')}</span>
                {where === 'overview' && <span className="block truncate text-xs text-muted-foreground">{p.pages.length > 1 ? `${p.pages.length} pages: ${p.pages.join(', ')}` : p.pages[0]}</span>}
              </span>
              <span className="hidden flex-none flex-col items-end gap-1 sm:flex">
                <BasisChip basis={p.finding.evidence === 'measured' ? 'measured' : 'judged'} />
                <TrustChip rule={p.finding.rule} trust={p.trust} />
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
