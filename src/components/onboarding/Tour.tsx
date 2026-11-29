// Coachmark tour: highlights real UI elements (data-tour anchors) one at a time.
import { useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export interface TourStep { anchor: string; title: string; body: string; before?: () => void }

export function Tour({ steps, onClose }: { steps: TourStep[]; onClose: () => void }) {
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const step = steps[i];
  useEffect(() => { step.before?.(); }, [i]); // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    let raf = 0;
    const measure = () => {
      const el = document.querySelector(`[data-tour="${step.anchor}"]`);
      if (el) { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); setRect(el.getBoundingClientRect()); } else setRect(null);
    };
    raf = requestAnimationFrame(() => requestAnimationFrame(measure));
    window.addEventListener('resize', measure);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', measure); };
  }, [i, step.anchor]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); if (e.key === 'ArrowRight') setI((x) => Math.min(steps.length - 1, x + 1)); if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1)); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onClose, steps.length]);

  const W = 300, vw = window.innerWidth, vh = window.innerHeight;
  let top = vh / 2 - 90, left = vw / 2 - W / 2;
  if (rect) {
    const below = rect.bottom + 12, right = rect.right + 12;
    if (right + W < vw && rect.height > 200) { left = right; top = Math.min(Math.max(12, rect.top), vh - 220); }
    else if (rect.left - W - 12 > 0 && rect.height > 200) { left = rect.left - W - 12; top = Math.min(Math.max(12, rect.top), vh - 220); }
    else if (below + 200 < vh) { top = below; left = Math.min(Math.max(12, rect.left), vw - W - 12); }
    else { top = Math.max(12, rect.top - 212); left = Math.min(Math.max(12, rect.left), vw - W - 12); }
  }
  return createPortal(
    <div className="fixed inset-0 z-[60]" aria-live="polite">
      <div className="absolute inset-0" onClick={onClose} style={{ background: rect ? 'transparent' : 'rgba(0,0,0,.55)' }} />
      {rect && <div aria-hidden className="pointer-events-none absolute rounded-lg ring-2 ring-accent-400 transition-all duration-200" style={{ top: rect.top - 4, left: rect.left - 4, width: rect.width + 8, height: rect.height + 8, boxShadow: '0 0 0 9999px rgba(5,6,10,.62)' }} />}
      <div role="dialog" aria-modal="true" aria-label={`Tour step ${i + 1} of ${steps.length}: ${step.title}`} className="anim-in absolute rounded-xl border border-ink-200 bg-surface-2 p-4 shadow-2xl" style={{ top, left, width: W }}>
        <div className="text-[11px] font-medium text-accent-700">Step {i + 1} of {steps.length}</div>
        <h2 className="mt-0.5 text-[15px] font-semibold text-ink-900">{step.title}</h2>
        <p className="mt-1 text-[12.5px] leading-relaxed text-ink-600">{step.body}</p>
        <div className="mt-3 flex items-center gap-2">
          <button type="button" onClick={onClose} className="text-[12px] text-ink-500 hover:text-ink-800">Skip tour</button>
          <div className="ml-auto flex gap-1.5">
            {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="h-8 rounded-md border border-ink-200 px-3 text-[12px] font-medium text-ink-800 hover:bg-ink-100">Back</button>}
            <button type="button" autoFocus onClick={() => (i === steps.length - 1 ? onClose() : setI(i + 1))} className="h-8 rounded-md bg-accent-600 px-3 text-[12px] font-semibold text-white hover:bg-accent-500">{i === steps.length - 1 ? 'Finish' : 'Next'}</button>
          </div>
        </div>
      </div>
    </div>, document.body);
}
