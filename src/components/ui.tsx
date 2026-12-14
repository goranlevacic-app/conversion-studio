// Small, accessible form primitives with compact design-tool styling.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Evidence, Severity } from '../engine/types';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export function Field({ label, children, hint, inline }: { label: string; children: (id: string) => ReactNode; hint?: string; inline?: boolean }) {
  const id = useId();
  return (
    <div className={cx(inline ? 'flex items-center justify-between gap-2' : 'space-y-1')}>
      <label htmlFor={id} className="block text-[11px] font-medium text-ink-500">{label}</label>
      {children(id)}
      {hint && <p className="text-[11px] text-ink-400">{hint}</p>}
    </div>
  );
}

const inputCls = 'w-full rounded-md border border-ink-200 bg-surface px-2 py-1.5 text-[12px] text-ink-900 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/30';

export function Text({ label, value, onChange, placeholder, hint, multiline, autoFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; multiline?: boolean; autoFocus?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => multiline
        ? <textarea id={id} rows={2} className={inputCls} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
        : <input id={id} className={inputCls} value={value} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function Select<T extends string>({ label, value, onChange, options, hint }: { label: string; value: T; onChange: (v: T) => void; options: readonly (T | { value: T; label: string })[]; hint?: string }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <select id={id} className={inputCls} value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map((o) => {
            const v = typeof o === 'string' ? o : o.value;
            const l = typeof o === 'string' ? o.replace(/-/g, ' ') : o.label;
            return <option key={v} value={v}>{l.charAt(0).toUpperCase() + l.slice(1)}</option>;
          })}
        </select>
      )}
    </Field>
  );
}

export function Range({ label, value, onChange, min, max, step = 1, unit = '' }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-[11px] font-medium text-ink-500">{label}</label>
        <span className="flex items-center gap-0.5">
          <input aria-label={`${label} value`} type="number" className="w-14 rounded border border-ink-200 px-1 py-0.5 text-right text-[11px] tabular-nums focus:outline-none focus:ring-2 focus:ring-accent-500/30" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
          {unit && <span className="text-[11px] text-ink-400">{unit}</span>}
        </span>
      </div>
      <input id={id} type="range" className="w-full accent-accent-600" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const id = useId();
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[11px] font-medium text-ink-500">{label}</label>
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${label} picker`} className="h-7 w-8 cursor-pointer rounded border border-ink-200 bg-surface p-0.5" value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => { onChange(e.target.value); setDraft(e.target.value); }} />
        <input id={id} className={cx(inputCls, 'font-mono')} value={draft} onChange={(e) => { setDraft(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value); }} />
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <label htmlFor={id} className="text-[12px] text-ink-700">
        {label}
        {hint && <span className="block text-[11px] text-ink-400">{hint}</span>}
      </label>
      <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 flex-none rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-1', checked ? 'bg-accent-600' : 'bg-ink-300')}>
        <span className={cx('absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface shadow transition-transform', checked ? 'translate-x-5' : 'translate-x-0')} />
      </button>
    </div>
  );
}

export function Segmented<T extends string>({ label, value, onChange, options, size = 'sm' }: { label: string; value: T; onChange: (v: T) => void; options: readonly { value: T; label: ReactNode; title?: string }[]; size?: 'sm' | 'xs' }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap rounded-lg bg-ink-100 p-0.5">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title} onClick={() => onChange(o.value)}
          className={cx('rounded-md px-2.5 font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', size === 'xs' ? 'py-0.5 text-[11px]' : 'py-1 text-[12px]', value === o.value ? 'bg-surface text-ink-950 shadow-[0_1px_2px_rgb(0_0_0/0.12)] ring-1 ring-ink-200' : 'text-ink-500 hover:text-ink-900')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, children, defaultOpen = true, right }: { title: string; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="border-b border-ink-100">
      <div className="flex items-center justify-between px-3 py-2">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className="flex items-center gap-1.5 text-[12px] font-semibold text-ink-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 rounded">
          <svg width="10" height="10" viewBox="0 0 10 10" className={cx('transition-transform', open && 'rotate-90')} aria-hidden="true"><path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          {title}
        </button>
        {right}
      </div>
      {open && <div id={id} className="space-y-3 px-3 pb-3">{children}</div>}
    </section>
  );
}

export function Btn({ children, onClick, variant = 'default', size = 'sm', title, disabled, className, type = 'button', ...rest }: { children: ReactNode; onClick?: () => void; variant?: 'default' | 'primary' | 'ghost' | 'danger'; size?: 'xs' | 'sm' | 'md'; title?: string; disabled?: boolean; className?: string; type?: 'button' | 'submit'; 'aria-label'?: string; 'aria-pressed'?: boolean }) {
  return (
    <button type={type} title={title} disabled={disabled} onClick={onClick} {...rest}
      className={cx('inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 focus-visible:ring-offset-1 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-40',
        size === 'xs' ? 'h-6 px-2 text-[11.5px]' : size === 'md' ? 'h-8 px-3 text-[13px]' : 'h-7 px-2.5 text-[12.5px]',
        variant === 'primary' && 'bg-accent-600 text-white shadow-[0_1px_2px_rgb(0_0_0/0.15),inset_0_1px_0_rgb(255_255_255/0.12)] hover:bg-accent-500',
        variant === 'default' && 'border border-ink-200 bg-surface text-ink-800 shadow-[0_1px_2px_rgb(0_0_0/0.05)] hover:border-ink-300 hover:bg-ink-50',
        variant === 'ghost' && 'text-ink-600 hover:bg-ink-100 hover:text-ink-900',
        variant === 'danger' && 'border border-red-200 bg-surface text-red-700 hover:bg-red-50', className)}>
      {children}
    </button>
  );
}

const EVIDENCE: Record<Evidence, { label: string; cls: string; title: string }> = {
  standard: { label: 'Standard', cls: 'bg-violet-50 text-violet-800 ring-violet-200', title: 'Normative requirement (e.g. WCAG success criterion)' },
  research: { label: 'Research', cls: 'bg-sky-50 text-sky-800 ring-sky-200', title: 'Published usability or behavioural research' },
  convention: { label: 'Convention', cls: 'bg-ink-100 text-ink-700 ring-ink-200', title: 'Platform guideline or established design convention' },
  hypothesis: { label: 'Hypothesis', cls: 'bg-amber-50 text-amber-800 ring-amber-200', title: 'Plausible, needs validation with your users' },
};
export function EvidenceBadge({ e }: { e: Evidence }) {
  const m = EVIDENCE[e];
  return <span title={m.title} className={cx('inline-flex items-center rounded px-1.5 py-px text-[11px] font-medium ring-1 ring-inset', m.cls)}>{m.label}</span>;
}

const SEV: Record<Severity, string> = { critical: 'bg-red-600 text-white', high: 'bg-orange-100 text-orange-800', medium: 'bg-yellow-100 text-yellow-800', low: 'bg-ink-100 text-ink-600' };
export function SeverityBadge({ s }: { s: Severity }) {
  return <span className={cx('inline-flex items-center rounded px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide', SEV[s])}>{s}</span>;
}

export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-0.5 overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cx('whitespace-nowrap border-b-2 px-2 py-2 text-[12px] font-medium transition-colors focus:outline-none focus-visible:bg-accent-50', value === t.id ? 'border-accent-600 text-ink-900' : 'border-transparent text-ink-500 hover:text-ink-800')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children, footer, size = 'md' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'md' | 'xl' | 'full' }) {
  const id = useId();
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby={id} className={cx('w-full rounded-xl border border-ink-200 bg-surface shadow-[0_24px_64px_-16px_rgb(0_0_0/0.45)]', size === 'full' ? 'flex h-[94vh] max-w-[1600px] flex-col' : size === 'xl' ? 'max-w-5xl' : 'max-w-md')}>
        <div className="flex items-center justify-between border-b border-ink-100 px-4 py-3">
          <h2 id={id} className="text-[14px] font-semibold tracking-[-0.01em] text-ink-950">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-ink-500 hover:bg-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500" autoFocus>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" /></svg>
          </button>
        </div>
        <div className={cx('px-4 py-3 text-[13px] text-ink-700', size === 'full' && 'min-h-0 flex-1')}>{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-100 px-4 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Icon({ d, size = 14 }: { d: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

export const I = {
  undo: 'M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3',
  redo: 'M15 14l5-5-5-5M20 9H9a5 5 0 0 0 0 10h3',
  plus: 'M12 5v14M5 12h14',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  trash: 'M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  download: 'M12 4v11M7 10l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 14l5-5 5 5M5 4h14',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  reset: 'M4 4v6h6M20 12a8 8 0 1 1-2.3-5.7L20 8',
  wand: 'M15 4V2M15 10V8M11 6H9M21 6h-2M18 3l-1.5 1.5M18 9l-1.5-1.5M3 21l11-11',
  check: 'M5 12.5l4.5 4.5L19 7',
  external: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
  save: 'M5 4h11l3 3v13H5zM8 4v5h8V4M8 20v-6h8v6',
  sun: 'M12 4V2M12 22v-2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
};

/** Accessible dropdown menu (button + menu of actions). */
export function Menu({ label, items, align = 'left', buttonClass }: { label: ReactNode; items: ({ label: string; onSelect: () => void; danger?: boolean; hint?: string } | 'sep')[]; align?: 'left' | 'right'; buttonClass?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    ref.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('mousedown', h);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') { setOpen(false); (ref.current?.querySelector('button') as HTMLElement)?.focus(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
  };
  return (
    <div ref={ref} className="relative" onKeyDown={onKey}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className={buttonClass ?? 'inline-flex h-8 items-center gap-1 rounded-md px-2.5 text-[13px] font-medium text-ink-800 hover:bg-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500'}>
        {label}<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      </button>
      {open && (
        <div id={id} role="menu" className={cx('absolute z-50 mt-1 min-w-[220px] rounded-lg border border-ink-200 bg-surface py-1 shadow-xl', align === 'right' ? 'right-0' : 'left-0')}>
          {items.map((it, i) => it === 'sep' ? <div key={i} role="separator" className="my-1 border-t border-ink-100" /> : (
            <button key={i} type="button" role="menuitem" onClick={() => { setOpen(false); it.onSelect(); }}
              className={cx('block w-full px-3 py-1.5 text-left text-[13px] focus:bg-ink-100 focus:outline-none hover:bg-ink-50', it.danger ? 'text-red-700' : 'text-ink-800')}>
              {it.label}{it.hint && <span className="block text-[11px] text-ink-500">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- page structure

/** The heading row of a page: title, one line of description, actions on the right, optional tabs below. */
export function PageHeader({ title, description, actions, children, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <header className="border-b border-ink-200 bg-surface px-4 pt-4 sm:px-6">
      <div className={cx('flex flex-wrap items-start justify-between gap-x-6 gap-y-3', !children && 'pb-4')}>
        <div className="min-w-0">
          {eyebrow && <p className="mb-0.5 text-[12px] font-medium text-ink-500">{eyebrow}</p>}
          <h2 className="text-[19px] font-semibold leading-tight tracking-[-0.015em] text-ink-950">{title}</h2>
          {description && <p className="mt-1 max-w-[72ch] text-[13px] leading-relaxed text-ink-500">{description}</p>}
        </div>
        {actions && <div className="flex flex-none flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="-mb-px mt-3">{children}</div>}
    </header>
  );
}

/** Underlined page tabs (for a page's own sections). Same keyboard and ARIA as Segmented (radio group). */
export function PageTabs<T extends string>({ label, value, onChange, options }: { label: string; value: T; onChange: (v: T) => void; options: readonly { value: T; label: ReactNode; title?: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-4 overflow-x-auto">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title} onClick={() => onChange(o.value)}
          className={cx('whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[13px] font-medium transition-colors focus:outline-none focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-accent-500', value === o.value ? 'border-accent-600 text-ink-950' : 'border-transparent text-ink-500 hover:border-ink-300 hover:text-ink-900')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Card({ title, description, actions, children, className, bodyClass, as: As = 'section' }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; as?: 'section' | 'div' }) {
  return (
    <As aria-label={As === 'section' && typeof title === 'string' ? title : undefined} className={cx('min-w-0 rounded-xl border border-ink-200 bg-surface shadow-[0_1px_2px_rgb(0_0_0/0.04)]', className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 px-4 pb-1 pt-3.5">
          <div className="min-w-0">
            {title && <h3 className="text-[13.5px] font-semibold text-ink-950">{title}</h3>}
            {description && <p className="mt-0.5 text-[12px] text-ink-500">{description}</p>}
          </div>
          {actions && <div className="flex flex-none items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className={bodyClass ? cx(title || actions ? 'pt-2' : 'pt-0', bodyClass) : cx('px-4 pb-4', title || actions ? 'pt-2' : 'pt-4')}>{children}</div>
    </As>
  );
}

/** One headline figure. `value` is shown as given; no figure is invented when data is missing. */
export function Stat({ label, value, sub, tone, onClick }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warn' | 'bad'; onClick?: () => void }) {
  const body = (
    <>
      <span className="block text-[12px] font-medium text-ink-500">{label}</span>
      <span className={cx('mt-1 block text-[24px] font-semibold leading-none tracking-[-0.02em] tabular-nums', tone === 'good' ? 'text-green-600' : tone === 'warn' ? 'text-amber-600' : tone === 'bad' ? 'text-red-600' : 'text-ink-950')}>{value}</span>
      {sub && <span className="mt-1.5 block text-[12px] text-ink-500">{sub}</span>}
    </>
  );
  const cls = 'block w-full rounded-xl border border-ink-200 bg-surface p-4 text-left shadow-[0_1px_2px_rgb(0_0_0/0.04)]';
  return onClick ? <button type="button" onClick={onClick} className={cx(cls, 'transition-colors hover:border-ink-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500')}>{body}</button> : <div className={cls}>{body}</div>;
}

export function EmptyState({ icon, title, body, actions, className }: { icon?: string; title: string; body?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx('mx-auto flex max-w-md flex-col items-center px-6 py-10 text-center', className)}>
      {icon && <span className="mb-3 grid h-10 w-10 place-items-center rounded-xl border border-ink-200 bg-surface text-ink-500 shadow-[0_1px_2px_rgb(0_0_0/0.05)]"><Icon d={icon} size={18} /></span>}
      <h2 className="text-[15px] font-semibold text-ink-950">{title}</h2>
      {body && <div className="mt-1.5 text-[13px] leading-relaxed text-ink-500">{body}</div>}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

const BADGE = { neutral: 'bg-ink-100 text-ink-700', accent: 'bg-accent-100 text-accent-700', good: 'bg-green-100 text-green-800', warn: 'bg-amber-100 text-amber-800', bad: 'bg-red-100 text-red-800' } as const;
export function Badge({ tone = 'neutral', children, title }: { tone?: keyof typeof BADGE; children: ReactNode; title?: string }) {
  return <span title={title} className={cx('inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-px text-[11.5px] font-medium', BADGE[tone])}>{children}</span>;
}

/** Score colour, shared by every list that shows a design-quality score. */
export const scoreToneCls = (v: number | null) => (v === null ? 'text-ink-500' : v >= 80 ? 'text-green-600' : v >= 65 ? 'text-amber-600' : 'text-red-600');
