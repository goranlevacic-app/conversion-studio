// A check's measured accuracy, on the finding where the decision is made.
import { trustOf, type Trust } from '../../accuracy/trust';
import { useAccuracy } from '../../accuracy/labels';
import { badgeCls, cx } from '../ui';

const MARK: Record<Trust['status'], string> = {
  verified: 'bg-success-600',
  below: 'border-[1.5px] border-warning-600',
  unmeasured: 'border-[1.5px] border-dashed border-muted-foreground',
};

export function TrustChip({ rule, trust, className }: { rule: string; trust?: Trust; className?: string }) {
  useAccuracy();
  const t = trust ?? trustOf(rule);
  return (
    <span title={t.detail} className={badgeCls(t.status === 'below' ? 'warn' : 'outline', cx('cursor-help', className))}>
      <span aria-hidden className={cx('h-2 w-2 flex-none rounded-full', MARK[t.status])} />
      {t.label}<span className="sr-only">: {t.detail}</span>
    </span>
  );
}
