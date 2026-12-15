// Choose the viewport sizes to capture: presets grouped by device type, quick set / all, and custom sizes.
import { useState } from 'react';
import { DEVICE_SIZES, QUICK_SIZES, GROUP_LABEL, customSize, type DeviceSize, type SizeGroup } from '../../live/capture';
import { cx } from '../ui';

export function SizePicker({ value, onChange, custom, onCustom, compact, duration }: { value: Set<string>; onChange: (v: Set<string>) => void; custom?: DeviceSize[]; onCustom?: (c: DeviceSize[]) => void; compact?: boolean; /** Replaces the time estimate (hosted captures take minutes, not seconds). */ duration?: string }) {
  const [w, setW] = useState(''), [h, setH] = useState('');
  const toggle = (id: string, on: boolean) => { const n = new Set(value); if (on) n.add(id); else n.delete(id); onChange(n); };
  const groups: SizeGroup[] = ['mobile', 'tablet', 'desktop'];
  const count = value.size;
  const addCustom = () => {
    const W = Number(w), H = Number(h) || Math.round(Number(w) * (Number(w) < 700 ? 2.1 : 0.62));
    if (!(W >= 240 && W <= 2560 && H >= 320 && H <= 2000) || !onCustom || !custom) return;
    const c = customSize(W, H);
    if (!custom.some((x) => x.id === c.id)) onCustom([...custom, c]);
    toggle(c.id, true); setW(''); setH('');
  };
  return (
    <fieldset className="text-xs">
      <legend className="sr-only">Viewport sizes to capture</legend>
      <div className={cx('grid gap-1', !compact && 'sm:grid-cols-3')}>
        {groups.map((g) => (
          <div key={g} role="group" aria-label={GROUP_LABEL[g]} className="flex flex-wrap items-center gap-x-2">
            <span className="w-14 font-medium text-subtle-foreground">{GROUP_LABEL[g]}</span>
            {DEVICE_SIZES.filter((d) => d.group === g).map((d) => (
              <label key={d.id} title={`${d.width}×${d.height} · ${d.note ?? ''}`} className="flex min-h-[26px] items-center gap-1"><input type="checkbox" aria-label={`${d.label} (${d.width}×${d.height})`} className="h-4 w-4 accent-primary" checked={value.has(d.id)} onChange={(e) => toggle(d.id, e.target.checked)} />{d.width}</label>
            ))}
          </div>
        ))}
      </div>
      {custom && onCustom && (
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="w-14 font-medium text-subtle-foreground">Custom</span>
          {custom.map((c) => <label key={c.id} className="flex min-h-[26px] items-center gap-1"><input type="checkbox" aria-label={c.label} className="h-4 w-4 accent-primary" checked={value.has(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />{c.width}×{c.height}</label>)}
          <span className="flex items-center gap-1">
            <label className="sr-only" htmlFor="cw">Custom width</label><input id="cw" inputMode="numeric" placeholder="W" value={w} onChange={(e) => setW(e.target.value.replace(/\D/g, ''))} className="h-7 w-14 rounded border border-border bg-card px-1 text-center" />
            <span aria-hidden>×</span>
            <label className="sr-only" htmlFor="ch">Custom height</label><input id="ch" inputMode="numeric" placeholder="H" value={h} onChange={(e) => setH(e.target.value.replace(/\D/g, ''))} className="h-7 w-14 rounded border border-border bg-card px-1 text-center" />
            <button type="button" onClick={addCustom} className="h-7 rounded border border-border px-1.5 hover:bg-hover">Add size</button>
          </span>
        </div>
      )}
      <div className="mt-1 flex flex-wrap gap-x-3 text-xs">
        <button type="button" className="text-primary-text underline" onClick={() => onChange(new Set(QUICK_SIZES))}>Quick set (3)</button>
        <button type="button" className="text-primary-text underline" onClick={() => onChange(new Set(DEVICE_SIZES.map((d) => d.id)))}>All {DEVICE_SIZES.length} sizes</button>
        <span className="text-muted-foreground">{count} selected · {duration ?? `about ${Math.max(1, Math.round(count * 5))} s`}</span>
      </div>
    </fieldset>
  );
}
