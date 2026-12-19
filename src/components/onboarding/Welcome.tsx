// First run: one question, "What do you want to check first?", and the shortest path for each answer.
// Says up front what each path needs (no account; or the extension or an account for live pages).
import { cloudConfig } from '../../cloud/config';
import type { Path } from '../../onboarding/checklist';

export const PATHS: { id: Path; label: string; text: string; needs: string }[] = [
  { id: 'figma', label: 'A Figma design', text: 'Copy frames in Figma and paste them here. Every layer is read and audited.', needs: 'nothing else: no account, plugin or token.' },
  { id: 'live', label: 'A live page', text: 'Capture any address at phone, tablet and desktop sizes and audit what people really see.', needs: 'the free Reader extension in desktop Chrome, or a free account to capture on a hosted browser instead.' },
  { id: 'sample', label: 'Nothing yet, show me an example', text: 'Open a sample project and walk through one finding, one decision and one test.', needs: 'a fictional company. Nothing from it counts in your results.' },
];

export function Welcome({ onDone, onClose }: { onDone: (path: Path) => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[55] grid place-items-center overflow-y-auto bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" aria-describedby="welcome-note" onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} className="anim-in w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
        <div className="relative overflow-hidden border-b border-border px-6 pb-4 pt-6">
          <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent-500/25 blur-3xl" />
          <div className="relative text-2xs font-semibold uppercase tracking-[0.18em] text-primary-text">Conversion Studio</div>
          <h2 id="welcome-title" className="relative mt-1 text-2xl font-semibold leading-tight tracking-[-0.02em] text-foreground">What do you want to check first?</h2>
          <p id="welcome-note" className="relative mt-1.5 text-sm leading-relaxed text-subtle-foreground">You’ll get your first findings in a few minutes. Everything stays in this browser.</p>
        </div>
        <ul className="grid gap-2 px-6 py-4">
          {PATHS.map((p, i) => (
            <li key={p.id}>
              <button type="button" autoFocus={i === 0} onClick={() => onDone(p.id)}
                className="group flex w-full items-start gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:border-accent-400 hover:bg-primary-soft focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-foreground">{p.label}</span>
                  <span className="block text-xs leading-relaxed text-subtle-foreground">{p.text}</span>
                  <span className="mt-1 block text-xs leading-relaxed text-subtle-foreground"><span className="font-medium text-foreground">{p.id === 'sample' ? 'Note: ' : 'Needs: '}</span>{p.id === 'live' && cloudConfig() ? 'nothing for a quick review at a desktop and a phone size on a hosted browser; the free Reader extension in desktop Chrome for the full review (hover and focus states, keyboard, any size).' : p.needs.replace(/^./, (c) => c.toUpperCase())}</span>
                </span>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden className="mt-0.5 flex-none text-muted-foreground group-hover:text-primary-text"><path d="M9 6l6 6-6 6" /></svg>
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-end border-t border-border px-6 py-3">
          <button type="button" onClick={onClose} className="h-9 rounded-md px-3 text-sm font-medium text-subtle-foreground hover:bg-hover">Look around first</button>
        </div>
      </div>
    </div>
  );
}
