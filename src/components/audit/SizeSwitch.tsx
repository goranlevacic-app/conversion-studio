import type { ViewportScore } from '../../audit/engine';
import { groupOf, sizeLabel, GROUP_LABEL, type Shot, type SizeGroup } from '../../live/capture';
import { cx } from '../ui';

const GROUPS: SizeGroup[] = ['mobile', 'tablet', 'desktop', 'custom'];

/**
 * The one size picker: Page audits and Design analysis both use it.
 * Sizes are grouped (Mobile, Tablet, Desktop, Custom) and show their width; a dot and the tooltip give the
 * score at that size when there is one. `note` adds a word to a size (for example "widest copy").
 */
export function SizeSwitch({ shots, scores = [], value, onChange, sideBySide = false, note, label = 'Viewport size' }: {
  shots: Shot[]; scores?: ViewportScore[]; value: string; onChange: (v: string) => void;
  sideBySide?: boolean; note?: (s: Shot) => string | undefined; label?: string;
}) {
  const btn = (active: boolean) => cx('flex min-h-[26px] items-center gap-1 rounded-md px-2 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', active ? 'bg-card text-foreground shadow-xs ring-1 ring-border' : 'text-subtle-foreground hover:text-foreground');
  const figma = shots.some((s) => s.frameName);
  return (
    <div role="radiogroup" aria-label={label} className="flex w-fit max-w-full flex-wrap items-center gap-1 rounded-lg bg-muted p-0.5">
      {GROUPS.map((g) => {
        const list = shots.filter((s) => groupOf(s) === g).sort((a, b) => a.width - b.width);
        return list.length ? (
          <span key={g} className="flex flex-wrap items-center gap-0.5"><span className="px-1 text-2xs text-muted-foreground">{GROUP_LABEL[g]}</span>
            {list.map((s) => {
              const v = scores.find((x) => x.device === s.device);
              const extra = note?.(s);
              const name = figma && s.frameName ? `${s.frameName} (${s.width}px)` : sizeLabel(s);
              const tip = `${name}${v?.score != null ? ` · score at this size ${v.score}` : ''}${extra ? ` · ${extra}` : ''}`;
              return (
                <button key={s.device} type="button" role="radio" aria-checked={value === s.device} aria-label={tip} title={tip} onClick={() => onChange(s.device)} className={btn(value === s.device)}>
                  {g === 'custom' ? `${s.width}×${s.height}` : s.width}{extra && <span aria-hidden className="text-muted-foreground">*</span>}
                  {v?.score != null && <span aria-hidden className={cx('h-1.5 w-1.5 rounded-full', v.score >= 85 ? 'bg-success' : v.score >= 65 ? 'bg-warning' : 'bg-destructive')} />}
                </button>
              );
            })}
          </span>
        ) : null;
      })}
      {sideBySide && shots.length > 1 && <button type="button" role="radio" aria-checked={value === '__all'} onClick={() => onChange('__all')} className={btn(value === '__all')}>Side by side</button>}
    </div>
  );
}
