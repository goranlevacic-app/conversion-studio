// Conversion Studio shell: left rail navigation between the paywall studio, the CTA studio
// (guided + full workspace, unchanged) and the learning hub. Onboarding lives here.
import { useRef, useState } from 'react';
import { PaywallStudio, type StudioHandle } from './components/paywall/PaywallStudio';
import { CtaStudio } from './CtaStudio';
import { LearnHub } from './components/LearnHub';
import { Welcome, type Role } from './components/onboarding/Welcome';
import { Tour, type TourStep } from './components/onboarding/Tour';
import { Modal, Icon, cx } from './components/ui';

type View = 'paywall' | 'cta' | 'learn';
const VIEW_KEY = 'conversion-studio/view/v1';
const ONBOARD_KEY = 'conversion-studio/onboarded/v1';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } };

const NAV: { id: View; label: string; icon: string }[] = [
  { id: 'paywall', label: 'Paywall & checkout', icon: 'M3 6h18v12H3zM3 10h18M7 15h4' },
  { id: 'cta', label: 'CTA studio', icon: 'M4 12h12M12 6l6 6-6 6' },
  { id: 'learn', label: 'Learn', icon: 'M4 5h7a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H4zM20 5h-4a3 3 0 0 0-3 3' },
];

export default function App() {
  const [view, setViewState] = useState<View>(() => (read(VIEW_KEY) as View) || 'paywall');
  const setView = (v: View) => { setViewState(v); write(VIEW_KEY, v); };
  const [welcome, setWelcome] = useState(() => !read(ONBOARD_KEY) && !(typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)));
  const [tour, setTour] = useState(false);
  const [help, setHelp] = useState(false);
  const [toast, setToast] = useState('');
  const studio = useRef<StudioHandle | null>(null);
  const flash = (m: string) => { setToast(m); window.setTimeout(() => setToast(''), 2400); };

  const steps: TourStep[] = [
    { anchor: 'rail', title: 'Three workspaces', body: 'Design paywalls and checkouts here, fine-tune individual buttons in the CTA studio, and learn the principles in Learn.', before: () => setView('paywall') },
    { anchor: 'sections', title: 'Edit one thing at a time', body: 'Pick a section: plans, pricing, copy, trust, checkout, style or audience. A number shows how many issues each section has.' },
    { anchor: 'canvas', title: 'A working prototype', body: 'Click plans, switch billing, go through checkout. Dashed amber flags mark problems such as placeholder reviews or fake timers.' },
    { anchor: 'device', title: 'Check every screen size', body: 'Switch between desktop, tablet and mobile. Mobile checks are part of the score.' },
    { anchor: 'insights', title: 'Every decision explained', body: 'The score covers 13 dimensions. Open any decision to see why it matters, what to change, the trade-offs, the evidence and its sources. Apply fixes in one click.', before: () => studio.current?.setInsight('score') },
    { anchor: 'insights', title: 'Ethics and psychology', body: 'The Ethics tab checks for deceptive patterns. Psychology lets you explore what-ifs (fewer plans, a trial, a guarantee) with transparent heuristic formulas.', before: () => studio.current?.setInsight('ethics') },
    { anchor: 'export', title: 'Ship it', body: 'Export an interactive HTML prototype, design tokens, a developer spec or a PDF report for stakeholders.', before: () => studio.current?.setInsight('score') },
  ];

  const onWelcome = (role: Role, takeTour: boolean) => {
    write(ONBOARD_KEY, role); setWelcome(false);
    setView(role === 'learner' ? 'learn' : 'paywall');
    if (role === 'developer') window.setTimeout(() => studio.current?.openExport(), takeTour ? 0 : 50);
    if (takeTour) { setView('paywall'); window.setTimeout(() => setTour(true), 60); }
  };

  return (
    <div className="flex h-screen bg-canvas font-sans text-ink-900">
      <nav aria-label="Workspaces" data-tour="rail" className="flex w-[68px] flex-none flex-col items-center gap-1 border-r border-ink-200 bg-surface py-3">
        <div aria-hidden className="mb-3 grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-accent-400 to-accent-600 font-display text-[19px] italic leading-none text-white shadow-[0_6px_20px_-6px_rgb(var(--accent-500))]">C</div>
        {NAV.map((n) => (
          <button key={n.id} type="button" aria-current={view === n.id ? 'page' : undefined} onClick={() => setView(n.id)}
            className={cx('flex w-[58px] flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-medium leading-tight transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', view === n.id ? 'bg-accent-100 text-accent-700' : 'text-ink-500 hover:bg-ink-100 hover:text-ink-900')}>
            <Icon d={n.icon} size={18} /><span className="text-center">{n.label.replace(' & checkout', '')}</span>
          </button>
        ))}
        <button type="button" onClick={() => setHelp(true)} className="mt-auto flex w-[58px] flex-col items-center gap-1 rounded-lg py-2 text-[10px] font-medium text-ink-500 hover:bg-ink-100 hover:text-ink-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">
          <Icon d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01" size={18} />Help
        </button>
      </nav>

      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className="sr-only">Conversion Studio: {NAV.find((n) => n.id === view)!.label}</h1>
        {view === 'paywall' && <PaywallStudio flash={flash} register={(h) => { studio.current = h; }} />}
        {view === 'cta' && <CtaStudio flash={flash} />}
        {view === 'learn' && <LearnHub onOpenStudio={() => setView('paywall')} />}
      </div>

      <div role="status" aria-live="polite" className={cx('pointer-events-none fixed bottom-6 left-1/2 z-[70] -translate-x-1/2 rounded-full border border-ink-200 bg-surface-2 px-3.5 py-1.5 text-[12px] text-ink-900 shadow-xl transition-opacity', toast ? 'opacity-100' : 'opacity-0')}>{toast}</div>

      {welcome && <Welcome onDone={onWelcome} />}
      {tour && <Tour steps={steps} onClose={() => setTour(false)} />}
      {help && (
        <Modal title="Help" onClose={() => setHelp(false)}>
          <div className="space-y-3 text-[13px] leading-relaxed">
            <p><strong>Paywall &amp; checkout</strong>: design pricing pages, app paywalls, upgrade prompts and checkouts. Edit on the left, click through the live prototype in the middle, read the scoring on the right.</p>
            <p><strong>CTA studio</strong>: design and test individual buttons, with a step-by-step guided mode, a full workspace, behaviour testing with real participants, and experiment planning.</p>
            <p><strong>Learn</strong>: the principles behind buying decisions, with their limits, plus hands-on self-experiments.</p>
            <p className="rounded-md bg-ink-100 p-2 text-[12px]">Scores are design assessments based on WCAG 2.2, platform guidelines and published research. They are not measured conversion rates. Only tests with real people show real impact.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="h-8 rounded-md bg-accent-600 px-3 text-[12px] font-semibold text-white hover:bg-accent-500" onClick={() => { setHelp(false); setView('paywall'); window.setTimeout(() => setTour(true), 60); }}>Take the tour</button>
              <button type="button" className="h-8 rounded-md border border-ink-200 px-3 text-[12px] font-medium hover:bg-ink-100" onClick={() => { setHelp(false); setWelcome(true); }}>Show welcome screen</button>
            </div>
            <p className="text-[12px] text-ink-500">Everything is saved in this browser only. Shortcuts: Ctrl/⌘ Z undo · Ctrl/⌘ Shift Z redo.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
