// The shared components of the design system (shadcn/ui-style: semantic tokens, variant and size APIs, every
// interaction state built in). Colours, radii, shadows, type and motion come from design/tokens.mjs through
// Tailwind; nothing here hard-codes a colour step, so both themes and future features inherit the same look.
//
// States, consistently: hover darkens or tints, focus-visible shows a 2px ring in the ring colour with a 2px offset,
// active presses by 1px, selected uses the primary colour, disabled drops to 50% and stops pointer events.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Evidence, Severity } from '../engine/types';

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/** The two content widths every workspace uses: working (lists, dashboards, forms beside previews) and reading
 *  (reports, settings, long text). Both centred, so wide screens don't leave one side empty. */
export const WIDTH = { working: 'mx-auto w-full max-w-[1440px] min-[1800px]:max-w-[1840px]', reading: 'mx-auto w-full max-w-3xl' } as const;

/** The focus ring every interactive element shares. */
export const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

// ---------------------------------------------------------------- buttons

export type ButtonVariant = 'primary' | 'default' | 'outline' | 'secondary' | 'ghost' | 'danger' | 'destructive' | 'link';
export type ButtonSize = 'xs' | 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';
const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90',
  default: 'border border-border-strong bg-card text-foreground shadow-xs hover:bg-hover',
  outline: 'border border-border-strong bg-card text-foreground shadow-xs hover:bg-hover',
  secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
  ghost: 'text-subtle-foreground hover:bg-hover hover:text-foreground',
  danger: 'border border-danger-200 bg-card text-destructive-text hover:bg-danger-50',
  destructive: 'bg-destructive text-destructive-foreground shadow-xs hover:bg-destructive/90',
  link: 'h-auto px-0 text-primary-text underline-offset-4 hover:underline',
};
const BTN_SIZE: Record<ButtonSize, string> = {
  // Comfortable: small 32, default 36, large 40 (compact density scales them with the root).
  xs: 'h-7 gap-1.5 px-2.5 text-xs', sm: 'h-8 gap-1.5 px-3 text-sm', md: 'h-9 gap-2 px-3.5 text-sm', lg: 'h-10 gap-2 px-4 text-sm',
  icon: 'h-9 w-9', 'icon-sm': 'h-8 w-8',
};
/** Button classes, for links and other elements that should look like a button. */
export const buttonCls = (variant: ButtonVariant = 'default', size: ButtonSize = 'sm', className?: string) =>
  cx('inline-flex items-center justify-center whitespace-nowrap rounded-md font-medium transition-colors duration-fast select-none active:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
    focusRing, BTN_SIZE[size], BTN_VARIANT[variant], className);

export function Btn({ children, onClick, variant = 'default', size = 'sm', title, disabled, loading, className, type = 'button', ...rest }: {
  children: ReactNode; onClick?: () => void; variant?: ButtonVariant; size?: ButtonSize; title?: string; disabled?: boolean; loading?: boolean;
  className?: string; type?: 'button' | 'submit'; 'aria-label'?: string; 'aria-pressed'?: boolean; 'aria-expanded'?: boolean; 'aria-controls'?: string;
}) {
  return (
    <button type={type} title={title} disabled={disabled || loading} aria-busy={loading || undefined} onClick={onClick} {...rest}
      className={buttonCls(variant, size, cx(rest['aria-pressed'] && 'bg-selected text-primary-text border-primary/40', className))}>
      {loading && <Spinner size={12} />}
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- form controls

/** Text inputs, selects and textareas: one height, one border (≥ 3:1 against the surface), one focus treatment. */
export const controlCls = cx('w-full rounded-md border border-input bg-card px-3 text-sm text-foreground shadow-xs transition-colors duration-fast placeholder:text-muted-foreground',
  'focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-destructive');
const inputCls = cx(controlCls, 'h-9');
const areaCls = cx(controlCls, 'min-h-[72px] py-2 leading-relaxed');

export function Field({ label, children, hint, inline, error }: { label: string; children: (id: string) => ReactNode; hint?: string; inline?: boolean; error?: string }) {
  const id = useId();
  return (
    <div className={cx(inline ? 'flex items-center justify-between gap-2' : 'space-y-1.5')}>
      <label htmlFor={id} className="block text-xs font-medium text-subtle-foreground">{label}</label>
      {children(id)}
      {error ? <p role="alert" className="text-xs text-destructive-text">{error}</p> : hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function Text({ label, value, onChange, placeholder, hint, multiline, autoFocus }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; multiline?: boolean; autoFocus?: boolean }) {
  return (
    <Field label={label} hint={hint}>
      {(id) => multiline
        ? <textarea id={id} rows={2} className={areaCls} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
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
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-xs font-medium text-subtle-foreground">{label}</label>
        <span className="flex items-center gap-0.5">
          <input aria-label={`${label} value`} type="number" className={cx(controlCls, 'h-7 w-16 px-1.5 text-right text-xs tabular-nums')} value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
          {unit && <span className="text-2xs text-muted-foreground">{unit}</span>}
        </span>
      </div>
      <input id={id} type="range" className="w-full accent-primary" value={value} min={min} max={max} step={step} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Color({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState(value);
  const id = useId();
  useEffect(() => setDraft(value), [value]);
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-medium text-subtle-foreground">{label}</label>
      <div className="flex items-center gap-1.5">
        <input type="color" aria-label={`${label} picker`} className={cx('h-9 w-10 flex-none cursor-pointer rounded-md border border-input bg-card p-0.5', focusRing)} value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'} onChange={(e) => { onChange(e.target.value); setDraft(e.target.value); }} />
        <input id={id} className={cx(inputCls, 'font-mono')} value={draft} onChange={(e) => { setDraft(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) onChange(e.target.value); }} />
      </div>
    </div>
  );
}

export function Toggle({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-3">
      <label htmlFor={id} className="text-sm text-foreground">
        {label}
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </label>
      <button id={id} type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={cx('relative h-6 w-11 flex-none rounded-full transition-colors duration-fast', focusRing, checked ? 'bg-primary' : 'bg-input')}>
        <span className={cx('absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-card shadow-sm transition-transform duration-fast', checked ? 'translate-x-5' : 'translate-x-0')} />
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- tabs: one pattern per level

/** In-panel switch between views (shadcn TabsList look). Radio group semantics. */
export function Segmented<T extends string>({ label, value, onChange, options, size = 'sm' }: { label: string; value: T; onChange: (v: T) => void; options: readonly { value: T; label: ReactNode; title?: string }[]; size?: 'sm' | 'xs' }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex flex-wrap gap-0.5 rounded-md bg-muted p-[3px]">
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title} onClick={() => onChange(o.value)}
          className={cx('rounded-sm px-3 font-medium transition-colors duration-fast', focusRing, size === 'xs' ? 'min-h-7 py-0.5 text-xs' : 'min-h-8 py-1 text-sm',
            value === o.value ? 'bg-card text-foreground shadow-sm' : 'text-subtle-foreground hover:text-foreground')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const underline = (on: boolean) => cx('whitespace-nowrap border-b-2 font-medium transition-colors duration-fast', focusRing, 'focus-visible:rounded-sm', on ? 'border-primary text-foreground' : 'border-transparent text-subtle-foreground hover:border-border-strong hover:text-foreground');

/** Sections: underlined tabs (a page's sections under its header, or a panel's at panel size). Radio group semantics.
 *  Views of the same thing (sizes, Monthly/Annual) use Segmented instead. */
export function PageTabs<T extends string>({ label, value, onChange, options, size = 'page' }: { label: string; value: T; onChange: (v: T) => void; options: readonly { value: T; label: ReactNode; title?: string }[]; size?: 'page' | 'panel' }) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('flex overflow-x-auto', size === 'page' ? 'gap-6' : 'gap-5')}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.title} onClick={() => onChange(o.value)} className={cx(underline(value === o.value), size === 'page' ? 'pb-2.5 pt-1 text-sm' : 'min-h-9 py-2 text-sm')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Underlined tabs inside a panel (tablist semantics, the same look as PageTabs at panel size). */
export function Tabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { id: T; label: ReactNode }[]; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto">
      {tabs.map((t) => (
        <button key={t.id} role="tab" type="button" aria-selected={value === t.id} onClick={() => onChange(t.id)} className={cx(underline(value === t.id), 'min-h-9 py-2 text-sm')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Section({ title, children, defaultOpen = true, right }: { title: string; children: ReactNode; defaultOpen?: boolean; right?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="border-b border-border">
      <div className="flex items-center justify-between px-4 py-2.5">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={cx('flex items-center gap-1.5 rounded-sm text-sm font-semibold text-foreground', focusRing)}>
          <svg width="10" height="10" viewBox="0 0 10 10" className={cx('transition-transform duration-fast', open && 'rotate-90')} aria-hidden="true"><path d="M3 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          {title}
        </button>
        {right}
      </div>
      {open && <div id={id} className="space-y-3 px-4 pb-4">{children}</div>}
    </section>
  );
}

// ---------------------------------------------------------------- badges and feedback

const BADGE = {
  neutral: 'bg-muted text-subtle-foreground', accent: 'bg-primary-soft text-primary-text', good: 'bg-success-100 text-success-text',
  warn: 'bg-warning-100 text-warning-text', bad: 'bg-danger-100 text-destructive-text', info: 'bg-info-100 text-info-text',
  outline: 'text-subtle-foreground ring-1 ring-inset ring-border-strong',
} as const;
export type BadgeTone = keyof typeof BADGE;
/** Badge classes, for spans that can't be the component. */
export const badgeCls = (tone: BadgeTone = 'neutral', className?: string) => cx('inline-flex min-h-6 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-0.5 text-2xs font-medium', BADGE[tone], className);
export function Badge({ tone = 'neutral', children, title, className }: { tone?: BadgeTone; children: ReactNode; title?: string; className?: string }) {
  return <span title={title} className={badgeCls(tone, className)}>{children}</span>;
}

const EVIDENCE: Record<Evidence, { label: string; tone: BadgeTone; title: string }> = {
  standard: { label: 'Standard', tone: 'accent', title: 'Normative requirement (e.g. WCAG success criterion)' },
  research: { label: 'Research', tone: 'info', title: 'Published usability or behavioural research' },
  convention: { label: 'Convention', tone: 'neutral', title: 'Platform guideline or established design convention' },
  hypothesis: { label: 'Hypothesis', tone: 'warn', title: 'Plausible, needs validation with your users' },
};
export function EvidenceBadge({ e }: { e: Evidence }) {
  const m = EVIDENCE[e];
  return <Badge tone={m.tone} title={m.title}>{m.label}</Badge>;
}

const SEV: Record<Severity, BadgeTone> = { critical: 'bad', high: 'warn', medium: 'info', low: 'neutral' };
const SEV_DOT: Record<Severity, string> = { critical: 'bg-danger-600', high: 'bg-orange-600', medium: 'bg-warning-500', low: 'bg-info-600' };
export function SeverityBadge({ s }: { s: Severity }) {
  return <Badge tone={SEV[s]} className="capitalize"><span aria-hidden className={cx('h-1.5 w-1.5 rounded-full', SEV_DOT[s])} />{s}</Badge>;
}

/** Where a claim comes from. Each has its own shape, so it reads without colour:
 *  measured = solid dot, judged = hollow ring, predicted = dashed ring. */
export type Basis = 'measured' | 'judged' | 'predicted';
const BASIS: Record<Basis, { label: string; mark: string; title: string }> = {
  measured: { label: 'Measured', mark: 'bg-primary', title: 'Measured from the page or your data' },
  judged: { label: 'Judged', mark: 'border-[1.5px] border-subtle-foreground', title: 'A reviewer’s or the model’s judgement; check it' },
  predicted: { label: 'Predicted', mark: 'border-[1.5px] border-dashed border-info-600', title: 'A prediction; not yet measured' },
};
export function BasisChip({ basis, className }: { basis: Basis; className?: string }) {
  const m = BASIS[basis];
  return <span title={m.title} className={badgeCls('outline', className)}><span aria-hidden className={cx('h-2 w-2 flex-none rounded-full', m.mark)} />{m.label}</span>;
}

const ALERT = {
  info: 'border-info-200 bg-info-50 text-info-text', success: 'border-success-200 bg-success-50 text-success-text',
  warning: 'border-warning-200 bg-warning-50 text-warning-text', danger: 'border-danger-200 bg-danger-50 text-destructive-text',
  neutral: 'border-border bg-card-2 text-subtle-foreground',
} as const;
export type AlertTone = keyof typeof ALERT;
/** Alert classes, for callouts that can't be the component. */
export const alertCls = (tone: AlertTone = 'neutral', className?: string) => cx('rounded-lg border px-4 py-3 text-sm leading-relaxed', ALERT[tone], className);
/** A callout: info, success, warning, danger or neutral. Danger is announced (role alert); the rest politely. */
export function Alert({ tone = 'neutral', title, children, action, className }: { tone?: AlertTone; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div role={tone === 'danger' ? 'alert' : 'status'} className={alertCls(tone, cx('flex items-start gap-3', className))}>
      <div className="min-w-0 flex-1">{title && <p className="font-semibold">{title}</p>}{children && <div className={title ? 'mt-0.5' : undefined}>{children}</div>}</div>
      {action && <div className="flex-none">{action}</div>}
    </div>
  );
}

export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className={cx('animate-spin motion-reduce:animate-none', className)}><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity=".25" strokeWidth="3" /><path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>;
}

/** Placeholder while content loads. Give the container role="status" and a label. */
export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden className={cx('block animate-pulse rounded-md bg-muted motion-reduce:animate-none', className)} />;
}

/** A loading state: spinner and words, announced. */
export function Loading({ children = 'Loading…', className }: { children?: ReactNode; className?: string }) {
  return <p role="status" className={cx('flex items-center gap-2 text-sm text-muted-foreground', className)}><Spinner />{children}</p>;
}

export const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded border border-border bg-card-2 px-1 font-mono text-2xs text-subtle-foreground">{children}</kbd>;
export const Separator = ({ vertical, className }: { vertical?: boolean; className?: string }) => <span role="separator" aria-orientation={vertical ? 'vertical' : 'horizontal'} className={cx(vertical ? 'mx-1 h-4 w-px' : 'my-2 h-px w-full', 'block flex-none bg-border', className)} />;

/** The one toast: bottom centre (className can move it, e.g. above a bottom bar), announced politely, fades in and out. */
export function Toaster({ message, className }: { message: ReactNode | null; className?: string }) {
  return (
    <div role="status" aria-live="polite" className={cx('pointer-events-none fixed left-1/2 z-toast max-w-[min(92vw,560px)] -translate-x-1/2 rounded-lg border border-border bg-popover px-4 py-2.5 text-sm text-popover-foreground shadow-md transition-all duration-slow ease-out',
      message ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0', className ?? 'bottom-6')}>{message}</div>
  );
}

// ---------------------------------------------------------------- notices
/** A notice at the bottom of the screen, optionally with one action (Undo, Rename, Open). Any component can raise one. */
export interface NoticeAction { label: string; run: () => void }
export interface Notice { id: number; message: ReactNode; tone?: 'neutral' | 'success' | 'error'; action?: NoticeAction }
export const NOTICE_EVENT = 'cs:notice';
let noticeSeq = 0;
export function notify(message: ReactNode, opts: { tone?: Notice['tone']; action?: NoticeAction } = {}) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<Notice>(NOTICE_EVENT, { detail: { id: ++noticeSeq, message, ...opts } }));
}
/** Shows the latest notice: 2.4 s, or 8 s when it carries an action; paused while hovered or focused. */
export function Notices({ className }: { className?: string }) {
  const [n, setN] = useState<Notice | null>(null);
  const [hold, setHold] = useState(false);
  useEffect(() => { const on = (e: Event) => setN((e as CustomEvent<Notice>).detail); window.addEventListener(NOTICE_EVENT, on); return () => window.removeEventListener(NOTICE_EVENT, on); }, []);
  useEffect(() => { if (!n || hold) return; const t = window.setTimeout(() => setN(null), n.action ? 8000 : 2400); return () => window.clearTimeout(t); }, [n, hold]);
  const icon = n?.tone === 'success' ? 'M5 12l5 5L20 7' : n?.tone === 'error' ? 'M12 8v5M12 16.5h.01' : null;
  return (
    <div role="status" aria-live="polite" onMouseEnter={() => setHold(true)} onMouseLeave={() => setHold(false)} onFocus={() => setHold(true)} onBlur={() => setHold(false)}
      className={cx('fixed left-1/2 z-toast flex max-w-[min(92vw,560px)] -translate-x-1/2 items-center gap-3 rounded-lg border border-border bg-popover py-2 pl-4 pr-2 text-sm text-popover-foreground shadow-md transition-all duration-slow ease-out',
        n ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0', !n?.action && 'pr-4', className ?? 'bottom-6')}>
      {n && <>
        {icon && <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden className={cx('flex-none', n.tone === 'success' ? 'text-success-text' : 'text-destructive-text')}><path d={icon} /></svg>}
        <span className="min-w-0 py-1">{n.message}</span>
        {n.action && <button type="button" onClick={() => { const a = n.action!; setN(null); setHold(false); a.run(); }} className={buttonCls('ghost', 'sm', 'flex-none font-semibold text-primary-text')}>{n.action.label}</button>}
      </>}
    </div>
  );
}

/** Asks before a destructive action. Says what happens and whether it can be undone. */
export function ConfirmDialog({ title, children, confirm, onConfirm, onClose, danger = true }: { title: string; children: ReactNode; confirm: string; onConfirm: () => void; onClose: () => void; danger?: boolean }) {
  return (
    <Modal title={title} onClose={onClose} size="sm" footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant={danger ? 'destructive' : 'primary'} onClick={() => { onClose(); onConfirm(); }}>{confirm}</Btn></>}>
      <div className="space-y-2 leading-relaxed">{children}</div>
    </Modal>
  );
}

/** One text field in a dialog (naming things). Enter saves. */
export function PromptDialog({ title, label, initial, hint, save = 'Save', onSave, onClose, allowEmpty }: { title: string; label: string; initial: string; hint?: string; save?: string; onSave: (v: string) => void; onClose: () => void; allowEmpty?: boolean }) {
  const [v, setV] = useState(initial);
  const ok = allowEmpty || v.trim().length > 0;
  const done = () => { if (!ok) return; onClose(); onSave(v); };
  return (
    <Modal title={title} onClose={onClose} size="sm" footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" disabled={!ok} onClick={done}>{save}</Btn></>}>
      <form onSubmit={(e) => { e.preventDefault(); done(); }}>
        <Field label={label} hint={hint}>{(id) => <input id={id} autoFocus value={v} maxLength={120} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setV(e.target.value)} className={inputCls} />}</Field>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------- overlays

/** A dialog: focus moves in, stays in (Tab cycles), Escape closes, focus returns to what opened it. */
export function Modal({ title, onClose, children, footer, size = 'md' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'xl' | 'full' }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    return () => { if (opener && document.contains(opener)) opener.focus?.(); };
  }, []);
  const trap = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'Tab' || !box.current) return;
    const f = Array.from(box.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')).filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };
  return (
    <div className="anim-overlay fixed inset-0 z-modal flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={trap}>
      <div ref={box} role="dialog" aria-modal="true" aria-labelledby={id} className={cx('anim-dialog w-full rounded-xl border border-border bg-popover text-popover-foreground shadow-lg', 'flex flex-col', size === 'full' ? 'h-[94vh] max-w-[1600px]' : cx('max-h-[90vh]', size === 'xl' ? 'max-w-5xl' : size === 'sm' ? 'max-w-[420px]' : 'max-w-md'))}>
        <div className="flex flex-none items-center justify-between border-b border-border px-5 py-3.5">
          <h2 id={id} className="text-lg font-semibold tracking-tight text-foreground">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className={buttonCls('ghost', 'icon-sm')} autoFocus>
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" /></svg>
          </button>
        </div>
        {/* The body scrolls; the title and the footer's buttons stay in view however long it is. */}
        <div className={cx('min-h-0 overflow-y-auto px-5 py-4 text-sm text-subtle-foreground', size === 'full' && 'flex-1')}>{children}</div>
        {footer && <div className="flex flex-none flex-wrap justify-end gap-2 border-t border-border bg-card-2/60 px-5 py-3">{footer}</div>}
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
export function Menu({ label, items, align = 'left', buttonClass, ariaLabel }: { label: ReactNode; items: ({ label: string; onSelect: () => void; danger?: boolean; hint?: string } | 'sep')[]; align?: 'left' | 'right'; buttonClass?: string; ariaLabel?: string }) {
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
    if (e.key === 'Home') { e.preventDefault(); els[0]?.focus(); }
    if (e.key === 'End') { e.preventDefault(); els[els.length - 1]?.focus(); }
  };
  return (
    <div ref={ref} className="relative" onKeyDown={onKey}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={ariaLabel} onClick={() => setOpen(!open)}
        className={buttonClass ?? buttonCls('ghost', 'md', 'gap-1 text-foreground')}>
        {label}<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M2 4l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
      </button>
      {open && (
        <div id={id} role="menu" className={cx('anim-popover absolute z-dropdown mt-1 min-w-[220px] rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-md', align === 'right' ? 'right-0 origin-top-right' : 'left-0 origin-top-left')}>
          {items.map((it, i) => it === 'sep' ? <div key={i} role="separator" className="-mx-1 my-1 h-px bg-border" /> : (
            <button key={i} type="button" role="menuitem" onClick={() => { setOpen(false); it.onSelect(); }}
              className={cx('block w-full rounded-sm px-3 py-2 text-left text-sm transition-colors duration-fast hover:bg-hover focus:bg-hover focus:outline-none', it.danger ? 'text-destructive-text' : 'text-foreground')}>
              {it.label}{it.hint && <span className="block text-xs text-muted-foreground">{it.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- page structure

/** The heading row of a page: title, a short description, actions on the right, optional tabs below. */
/** `width="working"` lines the header up with a WIDTH.working column below it (on very wide screens). */
export function PageHeader({ title, description, actions, children, eyebrow, width }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode; eyebrow?: ReactNode; width?: 'working' }) {
  return (
    <header className="border-b border-border bg-card">
      <div className={cx(width === 'working' && WIDTH.working, 'px-4 pt-5 sm:px-6 sm:pt-6 lg:px-8')}>
      <div className={cx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3', !children && 'pb-5')}>
        <div className="min-w-0">
          {eyebrow && <p className="mb-1 text-xs font-medium text-muted-foreground">{eyebrow}</p>}
          <h2 className="text-2xl font-semibold leading-8 tracking-tight text-foreground">{title}</h2>
          {description && <p className="mt-1 max-w-[72ch] text-sm leading-relaxed text-subtle-foreground">{description}</p>}
        </div>
        {actions && <div className="flex flex-none flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children && <div className="-mb-px mt-4">{children}</div>}
      </div>
    </header>
  );
}

export function Card({ title, description, actions, children, className, bodyClass, as: As = 'section' }: { title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; bodyClass?: string; as?: 'section' | 'div' }) {
  return (
    <As aria-label={As === 'section' && typeof title === 'string' ? title : undefined} className={cx('min-w-0 rounded-xl border border-border bg-card text-foreground shadow-xs', className)}>
      {(title || actions) && (
        <div className="flex items-start justify-between gap-3 px-5 pb-1 pt-4">
          <div className="min-w-0">
            {title && <h3 className="text-base font-semibold text-foreground">{title}</h3>}
            {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex flex-none items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className={bodyClass ? cx(title || actions ? 'pt-3' : 'pt-0', bodyClass) : cx('px-5 pb-5', title || actions ? 'pt-3' : 'pt-5')}>{children}</div>
    </As>
  );
}

/** One headline figure. `value` is shown as given; no figure is invented when data is missing. */
/** Headline figures in one card, divided by hairlines (the gaps show the border colour through). Children are <Stat flat>. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('grid gap-px overflow-hidden rounded-xl border border-border bg-border shadow-xs', className)}>{children}</div>;
}

export function Stat({ label, value, sub, tone, onClick, title, flat }: { label: string; value: ReactNode; sub?: ReactNode; tone?: 'good' | 'warn' | 'bad'; onClick?: () => void; title?: string; flat?: boolean }) {
  const body = (
    <>
      <span className="block text-xs text-subtle-foreground">{label}</span>
      <span className={cx('mt-1.5 block text-3xl font-semibold leading-none tracking-tight tabular-nums', tone === 'good' ? 'text-success-text' : tone === 'warn' ? 'text-warning-text' : tone === 'bad' ? 'text-destructive-text' : 'text-foreground')}>{value}</span>
      {sub && <span className="mt-1.5 block text-xs text-muted-foreground">{sub}</span>}
    </>
  );
  const cls = flat ? 'block h-full w-full bg-card p-5 text-left' : 'block w-full rounded-xl border border-border bg-card p-5 text-left shadow-xs';
  return onClick ? <button type="button" onClick={onClick} title={title} className={cx(cls, 'transition-colors duration-fast', flat ? 'hover:bg-card-2 focus-visible:ring-inset' : 'hover:border-border-strong hover:bg-hover/40', focusRing)}>{body}</button> : <div className={cls} title={title}>{body}</div>;
}

export function EmptyState({ icon, title, body, actions, className }: { icon?: string; title: string; body?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx('mx-auto flex max-w-md flex-col items-center px-6 py-10 text-center', className)}>
      {icon && <span className="mb-3 grid h-10 w-10 place-items-center rounded-xl border border-border bg-card text-muted-foreground shadow-xs"><Icon d={icon} size={18} /></span>}
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      {body && <div className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</div>}
      {actions && <div className="mt-4 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  );
}

/** Score colour, shared by every list that shows a design-quality score. */
// Three bands, the same everywhere a score appears (number, ring, bar): 85–100 good, 65–84 fair, 0–64 poor.
export const SCORE_BANDS = { good: 85, fair: 65 } as const;
export const scoreBand = (v: number | null): 'good' | 'fair' | 'poor' | null => (v === null ? null : v >= SCORE_BANDS.good ? 'good' : v >= SCORE_BANDS.fair ? 'fair' : 'poor');
export const SCORE_BAND_LABEL = { good: 'Good', fair: 'Fair', poor: 'Poor' } as const;
export const scoreToneCls = (v: number | null) => (v === null ? 'text-muted-foreground' : ({ good: 'text-success-text', fair: 'text-warning-text', poor: 'text-destructive-text' } as const)[scoreBand(v)!]);
/** Fill for a score's ring or bar, in the same three bands. */
export const scoreFillCls = (v: number | null) => (v === null ? 'bg-border-strong' : ({ good: 'bg-success-600', fair: 'bg-warning-500', poor: 'bg-danger-600' })[scoreBand(v)!]);

/** True while a media query matches (false where matchMedia is missing, as in tests). */
export function useMedia(query: string): boolean {
  const q = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  const [v, setV] = useState(q);
  useEffect(() => { if (typeof window.matchMedia !== 'function') return; const m = window.matchMedia(query); const on = () => setV(m.matches); on(); m.addEventListener?.('change', on); return () => m.removeEventListener?.('change', on); }, [query]);
  return v;
}
export const PHONE = '(max-width: 639px)';
