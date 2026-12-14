// Small accessible "i" button with an explanatory popover. Opens on click/Enter, closes on Escape or outside click.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export function InfoTip({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ref = useRef<HTMLSpanElement>(null);
  const [left, setLeft] = useState(false);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', h); document.addEventListener('keydown', k);
    const r = ref.current?.getBoundingClientRect();
    setLeft(!!r && r.left > window.innerWidth - 280);
    return () => { document.removeEventListener('mousedown', h); document.removeEventListener('keydown', k); };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      <button type="button" aria-label={`About: ${title}`} aria-expanded={open} aria-controls={id} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}
        className="group -my-1 grid h-6 w-6 place-items-center rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"><span aria-hidden className="grid h-4 w-4 place-items-center rounded-full border border-border-strong text-2xs font-bold leading-none text-muted-foreground group-hover:border-accent-400 group-hover:text-primary-text">i</span></button>
      {open && (
        <span id={id} role="note" className={`absolute top-5 z-40 w-64 rounded-lg border border-border bg-card-2 p-2.5 text-left text-xs font-normal leading-relaxed text-subtle-foreground shadow-md ${left ? 'right-0' : 'left-0'}`}>
          <strong className="mb-0.5 block text-xs text-foreground">{title}</strong>{children}
        </span>
      )}
    </span>
  );
}
