// App navigation: one main switch (desktop top bar) and a bottom tab bar (phones and small tablets).
// Workspaces render their own controls into the top bar through <TopBarSlot>.
import { createPortal } from 'react-dom';
import { useState, type ReactNode } from 'react';
import { Icon, cx } from '../ui';
import { ProjectSwitcher } from './ProjectSwitcher';

export type Mode = 'audit' | 'flows' | 'design' | 'strategy' | 'compare' | 'test' | 'buttons' | 'decisions' | 'system' | 'reports' | 'learn';
export type PaywallMode = 'edit' | 'strategy' | 'compare' | 'test';

export const MODES: { id: Mode; label: string; hint: string; icon: string; group: 'audit' | 'paywall' | 'tool' }[] = [
  { id: 'audit', label: 'Audit', hint: 'Design & UX audit of live pages and Figma frames: 12 categories, scores, annotated findings', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11l2 2 4-4', group: 'audit' },
  { id: 'flows', label: 'Flows', hint: 'User flows: map journeys from a site, a recording or a Figma prototype; route, effort and optimised flow', icon: 'M5 6h4v4H5zM15 14h4v4h-4zM9 8h3a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2', group: 'audit' },
  { id: 'design', label: 'Design', hint: 'Build and score paywalls and checkouts', icon: 'M3 6h18v12H3zM3 10h18M7 15h4', group: 'paywall' },
  { id: 'strategy', label: 'Strategy', hint: 'Personas, copy, pricing economics, funnel and benchmarks', icon: 'M4 19h16M7 16V9M12 16V5M17 16v-4', group: 'paywall' },
  { id: 'compare', label: 'Compare', hint: 'Two paywall designs side by side', icon: 'M4 5h7v14H4zM13 5h7v14h-7z', group: 'paywall' },
  { id: 'test', label: 'Test', hint: 'Test paywall designs with people, add live results', icon: 'M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3', group: 'paywall' },
  { id: 'buttons', label: 'CTA Studio', hint: 'Design and test individual buttons (calls to action)', icon: 'M4 9h16v6H4zM8 12h8', group: 'tool' },
  { id: 'decisions', label: 'Decisions', hint: 'Every finding in the project ranked, the decisions made about them, experiments with sample size and duration, and imported analytics', icon: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9', group: 'tool' },
  { id: 'system', label: 'Design System', hint: 'Colours, type, spacing, radii and button styles across audited pages; proposed tokens', icon: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.5 13a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z', group: 'tool' },
  { id: 'reports', label: 'Reports', hint: 'Shareable audit and flow reports (HTML, PDF, Markdown, CSV)', icon: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5', group: 'tool' },
  { id: 'learn', label: 'Learn', hint: 'Principles behind buying decisions, and exercises', icon: 'M4 5h7a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H4zM20 5h-4a3 3 0 0 0-3 3', group: 'tool' },
];
/** What the main switch shows: the four paywall workspaces sit under one entry with their own sub-switch. */
export const MAIN: { id: Mode; label: string; hint: string; icon: string; group: string; paywall?: boolean }[] = [
  ...MODES.filter((m) => m.group === 'audit'),
  { id: 'design', label: 'Paywall & Checkout', hint: 'Design, strategy, compare and test paywalls and checkouts', icon: MODES[2].icon, group: 'paywall', paywall: true },
  ...MODES.filter((m) => m.group === 'tool'),
];
export const PAYWALL_MODES = MODES.filter((m) => m.group === 'paywall');
const isPaywall = (m: Mode) => PAYWALL_MODES.some((x) => x.id === m);
const active = (item: (typeof MAIN)[number], mode: Mode) => (item.paywall ? isPaywall(mode) : item.id === mode);

export const toPaywallMode = (m: Mode): PaywallMode | null => (m === 'design' ? 'edit' : m === 'strategy' || m === 'compare' || m === 'test' ? m : null);
export const fromPaywallMode = (m: PaywallMode): Mode => (m === 'edit' ? 'design' : m);

/** Old saved values ('paywall' | 'cta' | 'learn') map onto the new modes. */
export const readMode = (v: string | null): Mode => (v === 'cta' ? 'buttons' : v === 'paywall' || !v ? 'design' : (MODES.some((m) => m.id === v) ? (v as Mode) : 'design'));

/** Desktop: one segmented switch. Audit and flows, the paywall & checkout studio, then the tools. */
export function MainSwitch({ mode, onMode }: { mode: Mode; onMode: (m: Mode) => void }) {
  return (
    <div role="radiogroup" aria-label="Workspace" data-tour="modes" className="inline-flex items-center rounded-lg border border-ink-200 bg-ink-50 p-0.5">
      {MAIN.map((m, i) => (
        <span key={m.label} className="flex items-center">
          {i > 0 && MAIN[i - 1].group !== m.group && <span aria-hidden className="mx-1 h-4 w-px bg-ink-300" />}
          <button type="button" role="radio" aria-checked={active(m, mode)} title={m.hint} onClick={() => onMode(m.paywall && isPaywall(mode) ? mode : m.id)}
            className={cx('min-h-[28px] whitespace-nowrap rounded-md px-2.5 text-[12.5px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', active(m, mode) ? 'bg-surface text-ink-950 shadow-sm' : 'text-ink-500 hover:text-ink-900')}>
            {m.label}
          </button>
        </span>
      ))}
    </div>
  );
}

/** The paywall & checkout studio's own sub-switch (Design · Strategy · Compare · Test). */
export function PaywallSwitch({ mode, onMode }: { mode: Mode; onMode: (m: Mode) => void }) {
  if (!isPaywall(mode)) return null;
  return (
    <div role="radiogroup" aria-label="Paywall & Checkout" className="flex flex-none items-center gap-1 border-b border-ink-200 bg-surface px-3 py-1">
      {PAYWALL_MODES.map((m) => (
        <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} title={m.hint} onClick={() => onMode(m.id)}
          className={cx('min-h-[28px] rounded-md px-2.5 text-[12.5px] font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', mode === m.id ? 'bg-accent-100 text-accent-700' : 'text-ink-600 hover:bg-ink-100')}>{m.label}</button>
      ))}
    </div>
  );
}

/** Phones and small tablets: a bottom tab bar with icons and labels (each tab ≥ 48 px tall). */
export function BottomTabs({ mode, onMode }: { mode: Mode; onMode: (m: Mode) => void }) {
  return (
    <nav aria-label="Workspaces" className="grid flex-none grid-cols-8 border-t border-ink-200 bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
      {MAIN.map((m) => (
        <button key={m.label} type="button" aria-current={active(m, mode) ? 'page' : undefined} onClick={() => onMode(m.paywall && isPaywall(mode) ? mode : m.id)}
          className={cx('flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-0.5 text-center text-[10.5px] font-medium leading-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-500', active(m, mode) ? 'text-accent-700' : 'text-ink-500')}>
          <span className={cx('grid h-7 w-11 place-items-center rounded-full transition-colors', active(m, mode) && 'bg-accent-100')}><Icon d={m.icon} size={18} /></span>
          {m.paywall ? 'Paywall' : m.id === 'system' ? 'System' : m.id === 'buttons' ? 'CTA' : m.id === 'decisions' ? 'Decide' : m.label}
        </button>
      ))}
    </nav>
  );
}

export interface Slots { left: HTMLElement | null; right: HTMLElement | null }

/** Puts a workspace's own controls (file menu, undo, share…) into the shared top bar. */
export function TopBarSlot({ slots, left, right }: { slots?: Slots; left?: ReactNode; right?: ReactNode }) {
  if (!slots) return <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 bg-surface px-3 py-1.5">{left}<div className="ml-auto flex items-center gap-2">{right}</div></div>;
  return <>{slots.left && left ? createPortal(left, slots.left) : null}{slots.right && right ? createPortal(right, slots.right) : null}</>;
}

// Cross-component navigation without prop drilling (e.g. a link inside the CTA studio to Learn).
export const NAV_EVENT = 'cs:navigate';
export const navigate = (mode: Mode, learnTab?: 'library' | 'exercises') => window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: { mode, learnTab } }));

// ---------------------------------------------------------------- sidebar (desktop)

/** Starting a design analysis from anywhere: the Audit opens ready for a live address or a Figma design. */
export type AnalysisKind = 'live' | 'figma';
export const ANALYZE_EVENT = 'cs:analyze';
export const startAnalysis = (kind: AnalysisKind) => window.dispatchEvent(new CustomEvent(ANALYZE_EVENT, { detail: { kind } }));

export const ANALYSES: { kind: AnalysisKind; label: string; hint: string; icon: string }[] = [
  { kind: 'live', label: 'Analyze live website', hint: 'Capture any address at phone, tablet and desktop sizes and audit it', icon: 'M12 21a9 9 0 1 1 8.7-11.3M3.6 9h16.8M3.6 15H11M12 3a14 14 0 0 0 0 18M12 3a14 14 0 0 1 3.3 7M15 13l6.5 2.3-2.9 1.2-1.2 2.9z' },
  { kind: 'figma', label: 'Analyze Figma design', hint: 'Audit frames sent from the Figma plugin, or a file it saved', icon: 'M9 3v18M15 3v18M3 9h18M3 15h18' },
];

const SIDEBAR_KEY = 'conversion-studio/sidebar/v1';
const readCollapsed = () => { try { return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; } catch { return false; } };

/** A label shown beside an icon-only item while the sidebar is collapsed (the button keeps its name for screen readers). */
const Tip = ({ show, children }: { show: boolean; children: ReactNode }) => (show ? <span aria-hidden className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md bg-ink-950 px-2 py-1 text-[12px] font-medium text-canvas shadow-lg group-hover:block group-focus-visible:block">{children}</span> : null);

/** Desktop navigation: Design Analysis entry points first, then the workspaces. Collapses to icons with tooltips. */
export function Sidebar({ mode, onMode, analysis, onAnalyze, flash }: { mode: Mode; onMode: (m: Mode) => void; analysis: AnalysisKind | null; onAnalyze: (k: AnalysisKind) => void; flash?: (m: string) => void }) {
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggle = () => { const n = !collapsed; setCollapsed(n); try { localStorage.setItem(SIDEBAR_KEY, n ? 'collapsed' : 'open'); } catch { /* private mode */ } };
  const groups: { title: string; items: typeof MAIN }[] = [
    { title: 'Audit', items: MAIN.filter((m) => m.group === 'audit') },
    { title: 'Studios', items: MAIN.filter((m) => m.group === 'paywall' || m.id === 'buttons') },
    { title: 'Insights', items: MAIN.filter((m) => m.id === 'decisions' || m.id === 'system' || m.id === 'reports' || m.id === 'learn') },
  ];
  const item = 'group relative flex w-full items-center rounded-lg text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500';
  return (
    <nav aria-label="Main" className={cx('hidden flex-none flex-col border-r border-ink-200 bg-surface transition-[width] duration-150 lg:flex', collapsed ? 'w-[60px]' : 'w-[236px]')}>
      <div className={cx('flex-1 space-y-4 py-3', collapsed ? 'px-2' : 'overflow-y-auto px-3')}>
        <ProjectSwitcher collapsed={collapsed} flash={flash} />
        <section aria-labelledby="nav-analysis">
          <h2 id="nav-analysis" className={cx('mb-1.5 px-1 text-[11px] font-semibold uppercase tracking-wide text-accent-700', collapsed && 'sr-only')}>Design Analysis</h2>
          <ul className="space-y-1.5">
            {ANALYSES.map((a) => {
              const on = analysis === a.kind && mode === 'audit';
              return (
                <li key={a.kind}>
                  <button type="button" onClick={() => onAnalyze(a.kind)} aria-current={on ? 'page' : undefined} title={collapsed ? undefined : a.hint}
                    className={cx(item, 'border', collapsed ? 'h-11 justify-center' : 'gap-2.5 px-2.5 py-2',
                      on ? 'border-accent-500 bg-accent-600 text-white shadow-sm' : 'border-accent-200 bg-accent-50 text-ink-900 hover:border-accent-400 hover:bg-accent-100 active:bg-accent-200')}>
                    <span className={cx('grid h-8 w-8 flex-none place-items-center rounded-md', on ? 'bg-white/20' : 'bg-surface text-accent-700 shadow-sm')}><Icon d={a.icon} size={18} /></span>
                    <span className={cx('min-w-0', collapsed && 'sr-only')}>
                      <span className="block text-[13px] font-semibold leading-tight">{a.label}</span>
                      <span className={cx('mt-0.5 block text-[11px] leading-snug', on ? 'text-white/85' : 'text-ink-600')}>{a.kind === 'live' ? 'Any URL, every screen size' : 'Frames from the plugin or a file'}</span>
                    </span>
                    <Tip show={collapsed}>{a.label}</Tip>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <div role="radiogroup" aria-label="Workspace" data-tour="modes" className="space-y-3">
          {groups.map((g) => (
            <div key={g.title} role="group" aria-label={g.title}>
              {collapsed ? <hr className="mx-2 mb-2 border-ink-200" /> : <h2 className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wide text-ink-500">{g.title}</h2>}
              {g.items.map((m) => {
                const on = active(m, mode);
                return (
                  <button key={m.label} type="button" role="radio" aria-checked={on} title={collapsed ? undefined : m.hint} onClick={() => onMode(m.paywall && isPaywall(mode) ? mode : m.id)}
                    className={cx(item, 'mb-0.5 h-9 font-medium', collapsed ? 'justify-center' : 'gap-2.5 px-2.5', on ? 'bg-ink-100 text-ink-950 before:absolute before:inset-y-1.5 before:left-0 before:w-[3px] before:rounded-full before:bg-accent-600' : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900 active:bg-ink-100')}>
                    <Icon d={m.icon} size={17} />
                    <span className={cx('truncate text-[13px]', collapsed && 'sr-only')}>{m.label}</span>
                    <Tip show={collapsed}>{m.label}</Tip>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className={cx('flex-none border-t border-ink-200 py-2', collapsed ? 'px-2' : 'px-3')}>
        <button type="button" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className={cx(item, 'h-8 text-[12px] text-ink-500 hover:bg-ink-50 hover:text-ink-900', collapsed ? 'justify-center' : 'gap-2 px-2.5')}>
          <Icon d={collapsed ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'} size={16} />
          {!collapsed && <span>Collapse</span>}
          <Tip show={collapsed}>Expand sidebar</Tip>
        </button>
      </div>
    </nav>
  );
}
