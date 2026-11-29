import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CTAConfig, Placement } from '../engine/types';
import { CTAButton, usePrefersReducedMotion } from './CTAButton';
import { SCENARIOS, THEMES, OVERLAY_PLACEMENTS } from '../scenarios/scenarios';
import { initialSession, initialDisplay, stepDisplay, dismiss, convert, conditionsMet, describeRule, type SessionState, type DisplayState } from '../engine/triggers';
import { Btn, Icon, I, Segmented, Toggle, cx } from './ui';
import { advise } from '../engine/advisor';

export type Viewport = 'desktop' | 'tablet' | 'mobile';
export const VP: Record<Viewport, { w: number; h: number }> = { desktop: { w: 1280, h: 800 }, tablet: { w: 820, h: 1000 }, mobile: { w: 390, h: 780 } };

export interface SimSettings {
  scenario: string;
  viewport: Viewport;
  theme: 'light' | 'dark';
  headline: string;
  body: string;
  competing: boolean;
  locale: string;
  reducedMotion: boolean;
  triggers: boolean;
  showHidden: boolean;
}

interface Props {
  config: CTAConfig;
  settings: SimSettings;
  compact?: boolean;
  maxHeight?: number;
  customImage?: string | null;
  customPos?: { x: number; y: number };
  onCustomPos?: (p: { x: number; y: number }) => void;
  placementOverride?: Placement;
}

const PHASE_TEXT: Record<DisplayState['phase'], string> = {
  waiting: 'Waiting for trigger conditions', pending: 'Conditions met. Waiting for display delay', visible: 'Visible', expired: 'Auto-hidden (duration elapsed)',
  dismissed: 'Dismissed by user', capped: 'Hidden: frequency cap reached', converted: 'Converted',
};

export function Simulator({ config: c, settings: s, compact, maxHeight, customImage, customPos, onCustomPos, placementOverride }: Props) {
  const outer = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState(800);
  const [session, setSession] = useState<SessionState>(initialSession);
  const [display, setDisplay] = useState<DisplayState>(initialDisplay);
  const [clock, setClock] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState(1);
  const [next, setNext] = useState<null | 'success'>(null);
  const [runKey, setRunKey] = useState(0);
  const sysReduced = usePrefersReducedMotion();
  const reduced = c.interaction.respectReducedMotion && (sysReduced || s.reducedMotion);
  const sessionRef = useRef(session); sessionRef.current = session;
  const clockRef = useRef(clock); clockRef.current = clock;

  const vp = VP[s.viewport];
  const th = THEMES[s.theme];
  const isCustom = s.scenario === 'custom';
  const scenario = SCENARIOS.find((x) => x.id === s.scenario) ?? SCENARIOS[0];
  const requested = placementOverride ?? c.context.placement;
  const overlay = OVERLAY_PLACEMENTS.includes(requested);
  const effective: Placement = isCustom || overlay || scenario.slots.includes(requested) ? requested : scenario.defaultSlot;
  const remapped = !isCustom && !overlay && effective !== requested;
  const mobile = s.viewport === 'mobile';

  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setAvail(el.clientWidth));
    ro.observe(el);
    setAvail(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  const reset = useCallback(() => {
    setSession(initialSession()); setDisplay(initialDisplay()); setClock(0); setNext(null); setRunKey((k) => k + 1);
    if (scroller.current) scroller.current.scrollTop = 0;
  }, []);
  // Restart the session when the trigger definition changes so users see its effect immediately.
  const triggerSig = JSON.stringify(c.trigger) + s.scenario;
  useEffect(() => { reset(); }, [triggerSig, reset]);

  // Session clock
  useEffect(() => {
    if (compact || !playing) return;
    const id = window.setInterval(() => {
      const dt = 0.25 * speed;
      setClock((t) => t + dt);
      setSession((ss) => ({ ...ss, timeOnPageS: ss.timeOnPageS + dt, inactiveS: ss.inactiveS + dt }));
    }, 250);
    return () => clearInterval(id);
  }, [playing, speed, compact]);

  // Advance display state machine
  useEffect(() => {
    if (compact || !s.triggers) return;
    setDisplay((d) => stepDisplay(d, c.trigger, session, clock));
  }, [clock, session, c.trigger, compact, s.triggers]);

  const activity = () => setSession((ss) => (ss.inactiveS ? { ...ss, inactiveS: 0 } : ss));
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const depth = el.scrollHeight <= el.clientHeight ? 100 : Math.round((el.scrollTop / (el.scrollHeight - el.clientHeight)) * 100);
    setSession((ss) => ({ ...ss, scrollDepth: Math.max(ss.scrollDepth, depth), sectionVisible: ss.sectionVisible || depth >= 40, inactiveS: 0 }));
  };

  const visible = compact || !s.triggers || display.phase === 'visible' || display.phase === 'converted';
  const scale = Math.min(1, avail / vp.w);
  const frameH = Math.min(vp.h, maxHeight ? maxHeight / scale : vp.h);

  const onDismiss = () => setDisplay((d) => dismiss(d, c.trigger, clockRef.current));
  const cta = (fullWidth?: boolean) => (
    <CTAButton key={runKey} config={c} locale={s.locale} simulateReducedMotion={s.reducedMotion} fullWidthOverride={fullWidth}
      onResult={(o) => { if (o === 'success') { setDisplay((d) => convert(d, clockRef.current)); window.setTimeout(() => setNext('success'), 700); } }} />
  );
  const hiddenPlaceholder = (
    <div style={{ border: `1.5px dashed ${th.muted}`, borderRadius: 10, padding: '10px 14px', color: th.muted, fontSize: 12, fontFamily: 'system-ui', minHeight: 44, display: 'flex', alignItems: 'center' }}>
      CTA hidden: {PHASE_TEXT[display.phase].toLowerCase()}
    </div>
  );
  const slot = (p: Placement): ReactNode => {
    if (overlay || p !== effective) return null;
    if (!visible) return s.showHidden ? hiddenPlaceholder : null;
    return cta();
  };

  const anim = reduced || c.trigger.appear === 'none' ? 'none' : c.trigger.appear === 'fade' ? 'simFade .25s ease-out' : c.trigger.appear === 'scale' ? 'simScale .25s cubic-bezier(.2,0,0,1)' : 'simSlide .3s cubic-bezier(.2,0,0,1)';
  const overlayNode = overlay && visible ? (
    effective === 'modal' ? (
      <div style={{ position: 'absolute', inset: 0, background: 'rgba(10,12,16,.5)', display: 'flex', alignItems: mobile ? 'flex-end' : 'center', justifyContent: 'center', padding: mobile ? 0 : 24, zIndex: 20, animation: reduced ? 'none' : 'simFade .2s' }}
        onKeyDown={(e) => e.key === 'Escape' && c.trigger.dismissible && onDismiss()}>
        <div role="dialog" aria-modal="true" aria-label={c.copy.valueProp || c.copy.label} style={{ background: th.page, color: th.text, borderRadius: mobile ? '16px 16px 0 0' : 16, padding: 24, width: mobile ? '100%' : 420, boxShadow: '0 24px 48px -12px rgba(0,0,0,.4)', position: 'relative', animation: anim, display: 'grid', gap: 12 }}>
          {c.trigger.dismissible && <button type="button" aria-label="Close" onClick={onDismiss} style={{ position: 'absolute', top: 10, right: 10, width: 36, height: 36, borderRadius: 8, border: 0, background: 'transparent', color: th.muted, fontSize: 20, cursor: 'pointer' }}>×</button>}
          <strong style={{ fontSize: 20, paddingRight: 30 }}>{c.copy.valueProp || 'Before you continue'}</strong>
          <div style={{ fontSize: 14, color: th.muted }}>{s.body}</div>
          {cta(true)}
          {c.copy.dismissLabel && <button type="button" onClick={c.trigger.dismissible ? onDismiss : undefined} style={{ background: 'none', border: 0, color: th.muted, fontSize: 14, minHeight: 40, cursor: 'pointer', textDecoration: 'underline' }}>{c.copy.dismissLabel}</button>}
        </div>
      </div>
    ) : effective === 'sticky-footer' ? (
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, background: th.page, borderTop: `1px solid ${th.border}`, padding: mobile ? '12px 16px 20px' : '14px 32px', display: 'flex', alignItems: 'center', gap: 16, justifyContent: 'space-between', boxShadow: '0 -8px 24px -12px rgba(0,0,0,.25)', zIndex: 15, animation: anim }}>
        {!mobile && <div style={{ fontSize: 14 }}><strong>{s.headline}</strong><div style={{ color: th.muted, fontSize: 13 }}>{c.copy.valueProp}</div></div>}
        <div style={{ flex: mobile ? 1 : 'none', minWidth: mobile ? 0 : 280 }}>{cta(mobile)}</div>
      </div>
    ) : effective === 'fab' ? (
      <div style={{ position: 'absolute', right: 20, bottom: 24, zIndex: 15, animation: anim }}>{cta()}</div>
    ) : (
      <div role="region" aria-label="Notification" style={{ position: 'absolute', top: 12, left: mobile ? 12 : 'auto', right: 12, width: mobile ? 'auto' : 380, background: th.page, color: th.text, border: `1px solid ${th.border}`, borderRadius: 12, padding: 16, boxShadow: '0 16px 32px -12px rgba(0,0,0,.3)', zIndex: 20, animation: anim, display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><strong style={{ fontSize: 14 }}>{c.copy.valueProp || s.headline}</strong>{c.trigger.dismissible && <button type="button" aria-label="Dismiss" onClick={onDismiss} style={{ width: 32, height: 32, border: 0, background: 'transparent', color: th.muted, fontSize: 18, cursor: 'pointer' }}>×</button>}</div>
        {cta()}
      </div>
    )
  ) : null;

  const nextPanel = next && (
    <div style={{ position: 'absolute', inset: 0, background: th.page, color: th.text, zIndex: 40, display: 'grid', placeItems: 'center', padding: 24, animation: reduced ? 'none' : 'simFade .25s' }}>
      <div style={{ maxWidth: 440, textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>
        <div aria-hidden="true" style={{ width: 56, height: 56, borderRadius: 99, background: '#15803d', color: '#fff', display: 'grid', placeItems: 'center' }}><Icon d={I.check} size={28} /></div>
        <strong style={{ fontSize: 20 }}>{c.interaction.successLabel || 'Done'}</strong>
        <p style={{ margin: 0, color: th.muted, fontSize: 14, lineHeight: 1.5 }}>{advise(c).find((a) => a.q === 'Next')!.text}</p>
        <p style={{ margin: 0, fontSize: 11, color: th.muted }}>Simulated post-activation step (“What happens next”)</p>
        <button type="button" onClick={() => { setNext(null); }} style={{ minHeight: 44, padding: '0 18px', borderRadius: 10, border: `1px solid ${th.border}`, background: th.page, color: th.text, cursor: 'pointer', fontWeight: 600 }}>Back to page</button>
      </div>
    </div>
  );

  const scenarioProps = {
    slot, th, headline: s.headline, body: s.body, competing: s.competing, mobile,
    onProduct: () => setSession((ss) => ({ ...ss, productSelected: true, previousActions: [...new Set([...ss.previousActions, 'selected-product'])] })),
    onField: () => setSession((ss) => ({ ...ss, formFields: ss.formFields + 1 })),
    onCart: () => setSession((ss) => ({ ...ss, cartItems: ss.cartItems + 1 })),
    onStep: () => setSession((ss) => ({ ...ss, onboardingStep: ss.onboardingStep + 1 })),
  };

  return (
    <div className="space-y-2">
      <div ref={outer} className="w-full">
        <div style={{ width: vp.w * scale, height: frameH * scale, margin: '0 auto' }}>
          <div
            onMouseLeave={(e) => { if (!compact && s.viewport !== 'mobile' && e.clientY < (e.currentTarget.getBoundingClientRect().top + 30)) setSession((ss) => ({ ...ss, exitIntent: true })); }}
            onPointerMove={activity} onKeyDown={activity}
            style={{ width: vp.w, height: frameH, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'relative', overflow: 'hidden', borderRadius: mobile ? 28 : 10, border: `${mobile ? 8 : 1}px solid ${mobile ? '#1a1d24' : '#d5d9e1'}`, background: th.page, color: th.text, fontFamily: 'Inter, system-ui, sans-serif', boxShadow: '0 20px 40px -24px rgba(16,24,40,.35)' }}>
            <style>{`@keyframes simFade{from{opacity:0}to{opacity:1}}@keyframes simScale{from{opacity:0;transform:scale(.94)}to{opacity:1;transform:none}}@keyframes simSlide{from{opacity:0;transform:translateY(24px)}to{opacity:1;transform:none}}`}</style>
            <div ref={scroller} onScroll={onScroll} style={{ position: 'absolute', inset: 0, overflowY: 'auto', overflowX: 'hidden' }}>
              {isCustom ? <CustomCanvas image={customImage} pos={customPos ?? { x: 50, y: 50 }} onPos={onCustomPos} visible={visible}>{cta()}</CustomCanvas> : scenario.render(scenarioProps)}
              {effective === 'sticky-footer' && <div style={{ height: 100 }} />}
            </div>
            {overlayNode}
            {nextPanel}
          </div>
        </div>
      </div>

      {!compact && (
        <div className="rounded-lg border border-ink-200 bg-surface text-[12px]">
          <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-3 py-2">
            <span className="font-semibold text-ink-800">Session simulator</span>
            <Btn size="xs" onClick={() => setPlaying(!playing)} aria-label={playing ? 'Pause session clock' : 'Play session clock'}><Icon d={playing ? I.pause : I.play} size={12} />{playing ? 'Pause' : 'Play'}</Btn>
            <Btn size="xs" onClick={reset}><Icon d={I.reset} size={12} />Restart session</Btn>
            <Segmented size="xs" label="Clock speed" value={String(speed) as '1'} onChange={(v) => setSpeed(Number(v))} options={[{ value: '1', label: '1×' }, { value: '4', label: '4×' }, { value: '10', label: '10×' }] as any} />
            <span className="tabular-nums text-ink-500">t = {clock.toFixed(1)}s · idle {session.inactiveS.toFixed(0)}s · scroll {session.scrollDepth}%</span>
            <span className={cx('ml-auto rounded px-2 py-0.5 font-medium', !s.triggers ? 'bg-ink-100 text-ink-600' : visible ? 'bg-green-100 text-green-800' : 'bg-amber-100 text-amber-800')} role="status" aria-live="polite">
              {!s.triggers ? 'Triggers off: always shown' : PHASE_TEXT[display.phase]}
            </span>
          </div>
          {remapped && <p className="border-b border-ink-100 bg-amber-50 px-3 py-1.5 text-amber-800">This scenario has no “{requested}” slot. Showing the CTA in “{effective}” instead.</p>}
          <div className="grid gap-3 p-3 md:grid-cols-[1fr_1fr]">
            <div className="space-y-2">
              <p className="font-medium text-ink-600">Simulate a journey</p>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { n: 'Bounce visitor', st: { timeOnPageS: 3, scrollDepth: 10 } },
                  { n: 'Engaged reader', st: { timeOnPageS: 75, scrollDepth: 80, sectionVisible: true } },
                  { n: 'Ready buyer', st: { productSelected: true, cartItems: 1, scrollDepth: 30, previousActions: ['selected-product', 'viewed-pricing'] } },
                  { n: 'Returning member', st: { returning: true, auth: 'authenticated' as const } },
                  { n: 'Form in progress', st: { formFields: 2, timeOnPageS: 40 } },
                  { n: 'Idle 45s', st: { inactiveS: 45 } },
                ].map((j) => <Btn key={j.n} size="xs" onClick={() => { setSession((ss) => ({ ...ss, ...j.st })); setClock((t) => Math.max(t, (j.st as any).timeOnPageS ?? t)); }}>{j.n}</Btn>)}
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Btn size="xs" disabled={s.viewport === 'mobile'} title={s.viewport === 'mobile' ? 'Exit intent needs a pointer leaving the window. It does not fire on touch devices.' : 'Or move your pointer out through the top of the frame'} onClick={() => setSession((ss) => ({ ...ss, exitIntent: true }))}>Exit intent</Btn>
                <Btn size="xs" onClick={() => setSession((ss) => ({ ...ss, cartItems: ss.cartItems + 1 }))}>+ Cart item ({session.cartItems})</Btn>
                <Btn size="xs" onClick={() => setSession((ss) => ({ ...ss, formFields: ss.formFields + 1 }))}>+ Form field ({session.formFields})</Btn>
                <Btn size="xs" onClick={() => setSession((ss) => ({ ...ss, onboardingStep: ss.onboardingStep + 1 }))}>+ Onboarding step ({session.onboardingStep})</Btn>
                <Btn size="xs" onClick={() => setSession((ss) => ({ ...ss, productSelected: !ss.productSelected }))} aria-pressed={session.productSelected}>Product selected: {session.productSelected ? 'yes' : 'no'}</Btn>
              </div>
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Toggle label="Returning visitor" checked={session.returning} onChange={(v) => setSession((ss) => ({ ...ss, returning: v }))} />
                <Toggle label="Signed in" checked={session.auth === 'authenticated'} onChange={(v) => setSession((ss) => ({ ...ss, auth: v ? 'authenticated' : 'anonymous' }))} />
              </div>
              <EventInput onAction={(a) => setSession((ss) => ({ ...ss, previousActions: [...new Set([...ss.previousActions, a])], customEvents: [...new Set([...ss.customEvents, a])] }))} />
            </div>
            <div className="space-y-1.5">
              <p className="font-medium text-ink-600">Conditions ({c.trigger.combinator}) · {conditionsMet(c.trigger, session) ? <span className="text-green-700">met</span> : <span className="text-amber-700">not met</span>}</p>
              <ul className="space-y-0.5">
                {c.trigger.rules.length === 0 && <li className="text-ink-400">No conditions: always eligible</li>}
                {c.trigger.rules.map((r) => { const ok = conditionsMet({ ...c.trigger, rules: [r], combinator: 'AND' }, session); return <li key={r.id} className="flex items-center gap-1.5"><span aria-hidden="true" className={ok ? 'text-green-600' : 'text-ink-300'}>●</span><span className="sr-only">{ok ? 'Met:' : 'Not met:'}</span>{describeRule(r)}</li>; })}
              </ul>
              <p className="pt-1 font-medium text-ink-600">Event log</p>
              <ol className="max-h-24 space-y-0.5 overflow-auto font-mono text-[11px] text-ink-600">
                {display.log.length === 0 && <li className="text-ink-400">No events yet</li>}
                {[...display.log].reverse().map((l, i) => <li key={i}><span className="text-ink-400">{l.t.toFixed(1)}s</span> {l.msg}</li>)}
              </ol>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function EventInput({ onAction }: { onAction: (a: string) => void }) {
  const [v, setV] = useState('viewed-pricing');
  return (
    <form className="flex items-center gap-1.5" onSubmit={(e) => { e.preventDefault(); if (v.trim()) onAction(v.trim()); }}>
      <label className="sr-only" htmlFor="evt">Action or event name</label>
      <input id="evt" value={v} onChange={(e) => setV(e.target.value)} className="h-6 w-40 rounded border border-ink-200 px-1.5 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-accent-500/30" />
      <Btn size="xs" type="submit">Fire action / event</Btn>
    </form>
  );
}

function CustomCanvas({ image, pos, onPos, visible, children }: { image?: string | null; pos: { x: number; y: number }; onPos?: (p: { x: number; y: number }) => void; visible: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const move = (e: React.PointerEvent) => {
    if (!drag.current || !ref.current || !onPos) return;
    const r = ref.current.getBoundingClientRect();
    onPos({ x: Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100)), y: Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100)) });
  };
  const nudge = (dx: number, dy: number) => onPos?.({ x: Math.max(0, Math.min(100, pos.x + dx)), y: Math.max(0, Math.min(100, pos.y + dy)) });
  return (
    <div ref={ref} onPointerMove={move} onPointerUp={() => (drag.current = false)} style={{ position: 'relative', minHeight: '100%' }}>
      {image ? <img src={image} alt="Uploaded interface screenshot" style={{ display: 'block', width: '100%' }} draggable={false} /> : <div style={{ height: 700, display: 'grid', placeItems: 'center', color: '#848ea3', fontSize: 16 }}>Upload a screenshot using the toolbar above</div>}
      {visible && (
        <div style={{ position: 'absolute', left: `${pos.x}%`, top: `${pos.y}%`, transform: 'translate(-50%,-50%)' }}>
          <button type="button" aria-label="Move CTA (drag, or use arrow keys)" onPointerDown={(e) => { drag.current = true; (e.target as HTMLElement).setPointerCapture?.(e.pointerId); }}
            onKeyDown={(e) => { const k: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }; if (k[e.key]) { e.preventDefault(); nudge(...k[e.key]); } }}
            style={{ position: 'absolute', top: -26, left: '50%', transform: 'translateX(-50%)', height: 22, padding: '0 8px', borderRadius: 6, border: 0, background: '#2853e0', color: '#fff', fontSize: 11, cursor: 'grab', touchAction: 'none' }}>⠿ move</button>
          {children}
        </div>
      )}
    </div>
  );
}

export function useDefaultSim(): [SimSettings, (p: Partial<SimSettings>) => void] {
  const sc = SCENARIOS[1];
  const [s, set] = useState<SimSettings>({ scenario: sc.id, viewport: 'desktop', theme: 'light', headline: sc.defaults.headline, body: sc.defaults.body, competing: true, locale: 'en', reducedMotion: false, triggers: true, showHidden: true });
  const update = useCallback((p: Partial<SimSettings>) => set((prev) => {
    const n = { ...prev, ...p };
    if (p.scenario && p.scenario !== prev.scenario) {
      const def = SCENARIOS.find((x) => x.id === p.scenario)?.defaults;
      if (def) { n.headline = def.headline; n.body = def.body; }
    }
    return n;
  }), []);
  return [s, update];
}
export const useMemoScenario = (id: string) => useMemo(() => SCENARIOS.find((x) => x.id === id), [id]);
