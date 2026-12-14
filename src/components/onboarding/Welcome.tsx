// First-run welcome: pick a role to get a sensible starting point, then optionally take the tour.
import { useState } from 'react';

export type Role = 'designer' | 'marketer' | 'product' | 'developer' | 'learner';
export const ROLES: { id: Role; label: string; text: string }[] = [
  { id: 'designer', label: 'Designer', text: 'Design and refine paywalls and checkouts visually.' },
  { id: 'marketer', label: 'Marketer / growth', text: 'Improve offers, pricing presentation and trust.' },
  { id: 'product', label: 'Product manager', text: 'Assess decisions, trade-offs and what to test.' },
  { id: 'developer', label: 'Developer', text: 'Get specs, tokens and production-ready code.' },
  { id: 'learner', label: 'Learning', text: 'Understand the psychology behind buying decisions.' },
];

export function Welcome({ onDone }: { onDone: (role: Role, tour: boolean) => void }) {
  const [role, setRole] = useState<Role>('designer');
  return (
    <div className="fixed inset-0 z-[55] grid place-items-center bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="welcome-title" className="anim-in w-full max-w-lg overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
        <div className="relative overflow-hidden border-b border-border px-6 pb-5 pt-6">
          <div aria-hidden className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-accent-500/25 blur-3xl" />
          <div className="relative text-2xs font-semibold uppercase tracking-[0.18em] text-primary-text">Conversion Studio</div>
          <h2 id="welcome-title" className="relative mt-1 text-3xl font-semibold leading-tight tracking-[-0.025em] text-foreground">Design decisions you can explain.</h2>
          <p className="relative mt-2 text-sm leading-relaxed text-subtle-foreground">Build paywalls, checkouts and calls-to-action. Every choice is scored with its reasoning, the evidence behind it, its trade-offs and an ethics check.</p>
        </div>
        <div className="px-6 py-5">
          <div id="role-label" className="text-xs font-semibold text-foreground">What brings you here?</div>
          <div role="radiogroup" aria-labelledby="role-label" className="mt-2 grid gap-1.5">
            {ROLES.map((r) => (
              <button key={r.id} type="button" role="radio" aria-checked={role === r.id} onClick={() => setRole(r.id)}
                className={`flex items-start gap-3 rounded-lg border px-3 py-2 text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring ${role === r.id ? 'border-accent-400 bg-primary-soft' : 'border-border hover:bg-hover'}`}>
                <span aria-hidden className={`mt-0.5 grid h-4 w-4 flex-none place-items-center rounded-full border-2 ${role === r.id ? 'border-accent-400' : 'border-border-strong'}`}>{role === r.id && <span className="h-2 w-2 rounded-full bg-accent-400" />}</span>
                <span><span className="block text-sm font-medium text-foreground">{r.label}</span><span className="block text-xs text-muted-foreground">{r.text}</span></span>
              </button>
            ))}
          </div>
          <p className="mt-3 text-2xs text-muted-foreground">Your answer only picks where to start. Everything stays in this browser.</p>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-border px-6 py-3">
          <button type="button" onClick={() => onDone(role, false)} className="h-9 rounded-md px-3 text-sm font-medium text-subtle-foreground hover:bg-hover">Skip tour</button>
          <button type="button" autoFocus onClick={() => onDone(role, true)} className="h-9 rounded-md bg-primary px-4 text-sm font-semibold text-white hover:bg-primary/90">Start with a quick tour</button>
        </div>
      </div>
    </div>
  );
}
