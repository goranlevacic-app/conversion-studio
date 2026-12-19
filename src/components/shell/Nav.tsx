// App navigation: one main switch (desktop top bar) and a bottom tab bar (phones and small tablets).
// Workspaces render their own controls into the top bar through <TopBarSlot>.
import { createPortal } from 'react-dom';
import { useEffect, useState, type ReactNode } from 'react';
import { Icon, PageTabs, cx } from '../ui';
import { ProjectSwitcher } from './ProjectSwitcher';

export type Mode = 'home' | 'audit' | 'library' | 'intel' | 'flows' | 'benchmark' | 'prove' | 'design' | 'strategy' | 'compare' | 'test' | 'buttons' | 'decisions' | 'system' | 'reports' | 'learn';
export type PaywallMode = 'edit' | 'strategy' | 'compare' | 'test';

export const MODES: { id: Mode; label: string; hint: string; icon: string; group: 'home' | 'audit' | 'paywall' | 'tool' }[] = [
  { id: 'home', label: 'Overview', hint: 'The project at a glance: pages, open findings, what to fix next, decisions and recent activity', icon: 'M4 13h6V4H4zM14 20h6v-9h-6zM14 4v4h6V4zM4 20h6v-4H4z', group: 'home' },
  { id: 'audit', label: 'Page audits', hint: 'Design & UX audit of live pages and Figma frames: 12 categories, scores, annotated findings', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4M8 11l2 2 4-4', group: 'audit' },
  { id: 'library', label: 'Analyses', hint: 'Every saved page audit, Figma audit and screenshot review: search, rename, duplicate, archive, delete and restore', icon: 'M4 4h16v4H4zM5 8v11h14V8M10 12h4', group: 'audit' },
  { id: 'intel', label: 'Design analysis', hint: 'Design Intelligence: predicted visual hierarchy drawn on the page, your intended order against it, and design quality in twelve categories', icon: 'M3 12h4l3-8 4 16 3-8h4', group: 'audit' },
  { id: 'flows', label: 'User flows', hint: 'User flows: map journeys from a site, a recording or a Figma prototype; route, effort and optimised flow', icon: 'M5 6h4v4H5zM15 14h4v4h-4zM9 8h3a2 2 0 0 1 2 2v4a2 2 0 0 0 2 2', group: 'audit' },
  { id: 'benchmark', label: 'Compare', hint: 'Two analyses side by side: a page before and after a change, or yours against a competitor’s', icon: 'M4 5h7v14H4zM13 5h7v14h-7zM7 9h1M16 13h1', group: 'audit' },
  { id: 'prove', label: 'Prove', hint: 'Did shipped decisions work? The fix confirmed on the live page, the metric before and after, and monitoring', icon: 'M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6zM9 12l2 2 4-4', group: 'tool' },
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
  ...MODES.filter((m) => m.group === 'home' || m.group === 'audit'),
  { id: 'design', label: 'Paywall & Checkout', hint: 'Design, strategy, compare and test paywalls and checkouts', icon: MODES.find((m) => m.id === 'design')!.icon, group: 'paywall', paywall: true },
  ...MODES.filter((m) => m.group === 'tool'),
];
export const PAYWALL_MODES = MODES.filter((m) => m.group === 'paywall');
const isPaywall = (m: Mode) => PAYWALL_MODES.some((x) => x.id === m);
// Design analysis is a tab of the page review, so it lights up Page audits.
const active = (item: (typeof MAIN)[number], mode: Mode) => (item.paywall ? isPaywall(mode) : item.id === mode || (item.id === 'audit' && mode === 'intel'));

export const toPaywallMode = (m: Mode): PaywallMode | null => (m === 'design' ? 'edit' : m === 'strategy' || m === 'compare' || m === 'test' ? m : null);
export const fromPaywallMode = (m: PaywallMode): Mode => (m === 'edit' ? 'design' : m);

/** Old saved values ('paywall' | 'cta' | 'learn') map onto the new modes. */
/** No stored view (only before the welcome screen sets one): the paywall studio, as before. Welcome opens the Overview. */
export const readMode = (v: string | null): Mode => (v === 'cta' ? 'buttons' : v === 'paywall' || !v ? 'design' : (MODES.some((m) => m.id === v) ? (v as Mode) : 'home'));

/** Desktop: one segmented switch. Audit and flows, the paywall & checkout studio, then the tools. */
export function MainSwitch({ mode, onMode }: { mode: Mode; onMode: (m: Mode) => void }) {
  return (
    <div role="radiogroup" aria-label="Workspace" data-tour="modes" className="inline-flex items-center rounded-lg border border-border bg-card-2 p-0.5">
      {MAIN.map((m, i) => (
        <span key={m.label} className="flex items-center">
          {i > 0 && MAIN[i - 1].group !== m.group && <span aria-hidden className="mx-1 h-4 w-px bg-ink-300" />}
          <button type="button" role="radio" aria-checked={active(m, mode)} title={m.hint} onClick={() => onMode(m.paywall && isPaywall(mode) ? mode : m.id)}
            className={cx('min-h-[28px] whitespace-nowrap rounded-md px-2.5 text-sm font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', active(m, mode) ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}>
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
    // The paywall's sections are a page's own sections: the same underlined tabs as every other page.
    <div className="flex-none border-b border-border bg-card px-4 pt-1.5 sm:px-6 lg:px-8">
      <PageTabs label="Paywall & Checkout" value={mode} onChange={onMode} options={PAYWALL_MODES.map((m) => ({ value: m.id, label: m.label, title: m.hint }))} />
    </div>
  );
}

export interface Slots { left: HTMLElement | null; right: HTMLElement | null }

/** Puts a workspace's own controls (file menu, undo, share…) into the shared top bar. */
export function TopBarSlot({ slots, left, right }: { slots?: Slots; left?: ReactNode; right?: ReactNode }) {
  if (!slots) return <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-1.5">{left}<div className="ml-auto flex items-center gap-2">{right}</div></div>;
  return <>{slots.left && left ? createPortal(left, slots.left) : null}{slots.right && right ? createPortal(right, slots.right) : null}</>;
}

// Cross-component navigation without prop drilling (e.g. a link inside the CTA studio to Learn).
export const NAV_EVENT = 'cs:navigate';
export const navigate = (mode: Mode, learnTab?: 'library' | 'exercises' | 'accuracy' | 'predictions') => window.dispatchEvent(new CustomEvent(NAV_EVENT, { detail: { mode, learnTab } }));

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
const NARROW = '(min-width: 1024px) and (max-width: 1279px)';
function useNarrow() {
  const q = () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches;
  const [v, setV] = useState(q);
  useEffect(() => { if (typeof window.matchMedia !== 'function') return; const m = window.matchMedia(NARROW); const on = () => setV(m.matches); m.addEventListener?.('change', on); return () => m.removeEventListener?.('change', on); }, []);
  return v;
}
const readCollapsed = () => { try { return localStorage.getItem(SIDEBAR_KEY) === 'collapsed'; } catch { return false; } };

/** A label shown beside an icon-only item while the sidebar is collapsed (the button keeps its name for screen readers). */
const Tip = ({ show, children }: { show: boolean; children: ReactNode }) => (show ? <span aria-hidden className="pointer-events-none absolute left-full top-1/2 z-50 ml-2 hidden -translate-y-1/2 whitespace-nowrap rounded-md bg-ink-950 px-2 py-1 text-xs font-medium text-canvas shadow-lg group-hover:block group-focus-visible:block">{children}</span> : null);

/** The navigation follows the work: Audit what exists, then Decide what to change. The studios are tools a
 *  finding opens (“Open in Paywall Studio”, “Open in CTA Studio”), so they sit lower down, with Learn and Help. */
export const NAV_GROUPS: { title: string | null; hint?: string; ids: Mode[] }[] = [
  { title: null, ids: ['home'] },
  { title: 'Review', hint: 'One review per page, design or flow, and comparisons against a reference', ids: ['audit', 'library', 'flows', 'benchmark'] },
  { title: 'Decide and prove', hint: 'Choose what to change, check it worked, and share the result', ids: ['decisions', 'prove', 'reports'] },
];
/** Tools a finding opens, kept out of the main loop. */
export const STUDIO_IDS: Mode[] = ['design', 'buttons', 'system'];
const itemOf = (id: Mode) => MAIN.find((m) => m.id === id)!;

export const LOGO = (
  <span aria-hidden className="grid h-7 w-7 flex-none place-items-center rounded-lg bg-primary text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.2),0_1px_2px_rgb(0_0_0/0.2)]">
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M4 17l5-5 4 4 7-7" /><path d="M15 9h5v5" /></svg>
  </span>
);

const ITEM = 'group relative flex w-full items-center rounded-md text-left transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** The navigation list itself, shared by the desktop sidebar and the phone drawer. */
export function NavList({ mode, onMode, analysis, onAnalyze, flash, collapsed = false, onHelp, onSettings, extra }: { extra?: ReactNode; mode: Mode; onMode: (m: Mode) => void; analysis: AnalysisKind | null; onAnalyze: (k: AnalysisKind) => void; flash?: (m: string) => void; collapsed?: boolean; onHelp: () => void; onSettings: () => void }) {
  const go = (m: (typeof MAIN)[number]) => onMode(m.paywall && isPaywall(mode) ? mode : m.id);
  return (
    <>
      <div className={cx('flex-1 space-y-5 pb-3 pt-1', collapsed ? 'px-2' : 'overflow-y-auto px-3')}>
        <ProjectSwitcher collapsed={collapsed} flash={flash} />
        <div className={cx(collapsed ? 'space-y-1' : 'flex gap-1.5')}>
          {ANALYSES.map((a) => {
            const on = analysis === a.kind && mode === 'audit', primary = a.kind === 'live';
            return (
              <button key={a.kind} type="button" onClick={() => onAnalyze(a.kind)} aria-current={on ? 'page' : undefined} title={collapsed ? undefined : a.hint} aria-label={collapsed ? a.label : primary ? 'Analyze a page (live website)' : 'Figma: analyze a design'}
                className={cx('group relative flex h-9 items-center rounded-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', collapsed ? 'w-full justify-center' : primary ? 'min-w-0 flex-1 justify-center gap-1.5 px-2.5' : 'flex-none justify-center gap-1.5 px-2.5',
                  primary ? 'bg-primary text-primary-foreground shadow-xs hover:bg-primary/90' : 'border border-border bg-card text-subtle-foreground hover:border-border-strong hover:text-foreground', on && 'ring-2 ring-ring ring-offset-1 ring-offset-surface')}>
                <Icon d={a.icon} size={15} />
                {!collapsed && primary && <span className="whitespace-nowrap text-sm">Analyze a page</span>}
                {!collapsed && !primary && <span className="text-sm">Figma</span>}
                <Tip show={collapsed}>{a.label}</Tip>
              </button>
            );
          })}
        </div>
        <div data-tour="modes" className="space-y-4">
          {NAV_GROUPS.map((g) => (
            <div key={g.title ?? 'top'} role="group" aria-label={g.title ?? 'Overview'}>
              {g.title && (collapsed ? <hr className="mx-1.5 mb-2 border-border" /> : <h2 title={g.hint} className="mb-1.5 px-2 text-2xs font-medium uppercase tracking-[0.06em] text-muted-foreground">{g.title}</h2>)}
              <ul className="space-y-px">
                {g.ids.map((id) => {
                  const m = itemOf(id), on = active(m, mode);
                  return (
                    <li key={id}>
                      <button type="button" aria-current={on ? 'page' : undefined} title={collapsed ? undefined : m.hint} onClick={() => go(m)}
                        className={cx(ITEM, 'h-9 text-sm font-medium', collapsed ? 'justify-center' : 'gap-2.5 px-2', on ? 'bg-card text-foreground shadow-xs ring-1 ring-border' : 'text-subtle-foreground hover:bg-card/70 hover:text-foreground')}>
                        <span className={cx('flex-none', on ? 'text-primary-text' : 'text-muted-foreground group-hover:text-subtle-foreground')}><Icon d={m.icon} size={16} /></span>
                        <span className={cx('truncate', collapsed && 'sr-only')}>{m.label}</span>
                        <Tip show={collapsed}>{m.label}</Tip>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        {extra}
      </div>
      <div className={cx('flex-none space-y-px border-t border-border py-2', collapsed ? 'px-2' : 'px-3')}>
        <div role="group" aria-label="Tools">
          {collapsed ? null : <h2 title="Design tools. Findings open them with the page's own content loaded." className="px-2 pb-1 pt-0.5 text-2xs font-medium uppercase tracking-[0.06em] text-muted-foreground">Tools</h2>}
          {STUDIO_IDS.map((id) => { const m = itemOf(id), on = active(m, mode); return (
            <button key={id} type="button" aria-current={on ? 'page' : undefined} title={collapsed ? undefined : m.hint} onClick={() => go(m)} className={cx(ITEM, 'h-8 text-sm', collapsed ? 'justify-center' : 'gap-2.5 px-2', on ? 'bg-card font-medium text-foreground shadow-xs ring-1 ring-border' : 'text-subtle-foreground hover:bg-card/70 hover:text-foreground')}>
              <span className={cx('flex-none', on ? 'text-primary-text' : 'text-muted-foreground')}><Icon d={m.icon} size={16} /></span><span className={cx('truncate', collapsed && 'sr-only')}>{m.label}</span><Tip show={collapsed}>{m.label}</Tip>
            </button>
          ); })}
        </div>
        <hr className="mx-2 my-1.5 border-border" />
        {(() => { const m = itemOf('learn'), on = mode === 'learn'; return (
          <button type="button" aria-current={on ? 'page' : undefined} title={collapsed ? undefined : m.hint} onClick={() => go(m)} className={cx(ITEM, 'h-8 text-sm', collapsed ? 'justify-center' : 'gap-2.5 px-2', on ? 'bg-card font-medium text-foreground shadow-xs ring-1 ring-border' : 'text-subtle-foreground hover:bg-hover hover:text-foreground')}>
            <span className={cx('flex-none', on ? 'text-primary-text' : 'text-muted-foreground')}><Icon d={m.icon} size={16} /></span><span className={cx(collapsed && 'sr-only')}>{m.label}</span><Tip show={collapsed}>{m.label}</Tip>
          </button>
        ); })()}
        {[{ label: 'Help', d: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01', on: onHelp },
          { label: 'Settings', d: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4', on: onSettings }].map((b) => (
          <button key={b.label} type="button" onClick={b.on} className={cx(ITEM, 'h-8 text-sm text-subtle-foreground hover:bg-card/70 hover:text-foreground', collapsed ? 'justify-center' : 'gap-2.5 px-2')}>
            <span className="flex-none text-muted-foreground"><Icon d={b.d} size={16} /></span><span className={cx(collapsed && 'sr-only')}>{b.label}</span><Tip show={collapsed}>{b.label}</Tip>
          </button>
        ))}
      </div>
    </>
  );
}

/** Desktop navigation: brand, project, analysis actions, grouped workspaces, help and settings. Collapses to icons. */
export function Sidebar({ checklist, ...props }: { checklist?: (docked: boolean) => ReactNode; mode: Mode; onMode: (m: Mode) => void; analysis: AnalysisKind | null; onAnalyze: (k: AnalysisKind) => void; flash?: (m: string) => void; onHelp: () => void; onSettings: () => void }) {
  const [chosen, setCollapsed] = useState(readCollapsed);
  // Between 1024 and 1279px the workspaces need the room: the sidebar shows icons only.
  const narrow = useNarrow();
  const collapsed = chosen || narrow;
  const toggle = () => { const n = !chosen; setCollapsed(n); try { localStorage.setItem(SIDEBAR_KEY, n ? 'collapsed' : 'open'); } catch { /* private mode */ } };
  return (
    <nav aria-label="Main" className={cx('hidden flex-none flex-col border-r border-border bg-sidebar transition-[width] duration-150 lg:flex', collapsed ? 'w-[64px]' : 'w-[248px]')}>
      <div className={cx('flex h-14 flex-none items-center', collapsed ? 'justify-center px-2' : 'gap-2.5 px-4')}>
        {!collapsed && <>{LOGO}<span className="text-sm font-semibold tracking-[-0.01em] text-foreground">Conversion Studio</span></>}
        {!narrow && <button type="button" onClick={toggle} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} className={cx('grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-hover hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', !collapsed && 'ml-auto')}>
          <Icon d="M4 5h16v14H4zM9 5v14" size={16} />
        </button>}
        {narrow && LOGO}
      </div>
      <NavList {...props} collapsed={collapsed} extra={collapsed ? undefined : checklist?.(true)} />
      {collapsed && checklist?.(false)}
    </nav>
  );
}

/** Phones and tablets: the same navigation in a drawer from the left. */
export function NavDrawer({ open, onClose, ...props }: { open: boolean; onClose: () => void; mode: Mode; onMode: (m: Mode) => void; analysis: AnalysisKind | null; onAnalyze: (k: AnalysisKind) => void; flash?: (m: string) => void; onHelp: () => void; onSettings: () => void }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] lg:hidden" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div aria-hidden className="absolute inset-0 bg-black/50 backdrop-blur-[2px]" onClick={onClose} />
      <nav aria-label="Main" className="anim-in absolute inset-y-0 left-0 flex w-[min(300px,86vw)] flex-col border-r border-border bg-card shadow-lg">
        <div className="flex h-12 flex-none items-center gap-2.5 border-b border-border px-3">
          {LOGO}<span className="text-sm font-semibold text-foreground">Conversion Studio</span>
          <button type="button" autoFocus onClick={onClose} aria-label="Close menu" className="ml-auto grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"><Icon d="M6 6l12 12M18 6L6 18" size={16} /></button>
        </div>
        <NavList {...props} onMode={(m) => { onClose(); props.onMode(m); }} onAnalyze={(k) => { onClose(); props.onAnalyze(k); }} onHelp={() => { onClose(); props.onHelp(); }} onSettings={() => { onClose(); props.onSettings(); }} />
      </nav>
    </div>
  );
}
