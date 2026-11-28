import { useEffect, useId, useRef, useState, type CSSProperties } from 'react';
import type { CTAConfig } from '../engine/types';
import { tokens } from '../engine/style';
import { ICON_PATHS } from '../engine/icons';

export type ForcedState = 'default' | 'hover' | 'pressed' | 'focus' | 'disabled' | 'loading' | 'success' | 'error';
type Live = 'idle' | 'confirm' | 'loading' | 'success' | 'error';

export function labelFor(c: CTAConfig, locale?: string) {
  if (locale && locale !== c.copy.locale && c.copy.translations[locale]) return c.copy.translations[locale];
  return c.copy.label;
}

export function usePrefersReducedMotion() {
  const [r, setR] = useState(false);
  useEffect(() => {
    try {
      const m = window.matchMedia('(prefers-reduced-motion: reduce)');
      setR(m.matches);
      const h = () => setR(m.matches);
      m.addEventListener('change', h);
      return () => m.removeEventListener('change', h);
    } catch { return undefined; }
  }, []);
  return r;
}

export interface CTAButtonProps {
  config: CTAConfig;
  forced?: ForcedState;
  locale?: string;
  simulateReducedMotion?: boolean;
  onResult?: (outcome: 'success' | 'error') => void;
  onClickStart?: () => void;
  onConfirmOpen?: () => void;
  onConfirmCancel?: () => void;
  showSupporting?: boolean;
  fullWidthOverride?: boolean;
  tabIndex?: number;
}

export function CTAButton({ config: c, forced, locale, simulateReducedMotion, onResult, onClickStart, onConfirmOpen, onConfirmCancel, showSupporting = true, fullWidthOverride, tabIndex }: CTAButtonProps) {
  const t = tokens(c);
  const raw = useId().replace(/[^a-zA-Z0-9]/g, '');
  const cls = `cta${raw}`;
  const [live, setLive] = useState<Live>('idle');
  const [announce, setAnnounce] = useState('');
  const timers = useRef<number[]>([]);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const sysReduced = usePrefersReducedMotion();
  const reduced = c.interaction.respectReducedMotion && (sysReduced || !!simulateReducedMotion);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => { if (live === 'confirm') cancelRef.current?.focus(); }, [live]);

  const state: Live | 'disabled' = forced === 'loading' ? 'loading' : forced === 'success' ? 'success' : forced === 'error' ? 'error' : forced === 'disabled' ? 'disabled' : live;
  const label = labelFor(c, locale);
  const text = state === 'loading' ? c.interaction.loadingLabel || label : state === 'success' ? c.interaction.successLabel || label : state === 'error' ? c.interaction.errorLabel || label : label;

  const run = () => {
    setLive('loading');
    onClickStart?.();
    if (c.interaction.announceStatus) setAnnounce(c.interaction.loadingLabel || 'Loading');
    timers.current.push(window.setTimeout(() => {
      const ok = c.interaction.simulatedOutcome === 'success';
      setLive(ok ? 'success' : 'error');
      if (c.interaction.announceStatus) setAnnounce(ok ? c.interaction.successLabel : c.interaction.errorLabel);
      onResult?.(ok ? 'success' : 'error');
      timers.current.push(window.setTimeout(() => { setLive('idle'); setAnnounce(''); }, 2600));
    }, c.interaction.simulatedLatencyMs));
  };
  const onClick = () => {
    if (forced) return;
    if (state === 'loading' && c.interaction.preventDoubleSubmit) return;
    if (state === 'success' || state === 'error') { setLive('idle'); return; }
    if (c.interaction.confirmStep && live === 'idle') { setLive('confirm'); onConfirmOpen?.(); return; }
    run();
  };

  const transition = reduced ? 'none' : `background ${t.duration}ms ${t.easing}, box-shadow ${t.duration}ms ${t.easing}, transform ${t.duration}ms ${t.easing}, color ${t.duration}ms`;
  const base: CSSProperties = {
    display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: t.gap, boxSizing: 'border-box',
    width: fullWidthOverride ? '100%' : t.width, maxWidth: '100%', minHeight: Math.max(t.height, t.minTarget), minWidth: t.minTarget,
    padding: `${t.padY}px ${t.padX}px`, background: t.background, color: t.fg,
    border: `${t.borderWidth}px ${t.borderStyle} ${t.border}`, borderRadius: t.radius,
    fontFamily: t.fontFamily, fontSize: t.fontSize, fontWeight: t.fontWeight, lineHeight: 1.25, letterSpacing: `${t.letterSpacing}em`,
    textTransform: t.textTransform as CSSProperties['textTransform'], boxShadow: t.shadow, cursor: 'pointer', transition, position: 'relative',
    textAlign: 'center', whiteSpace: 'normal', WebkitTapHighlightColor: 'transparent', outline: 'none',
  };
  const hoverStyle: CSSProperties = { background: t.backgroundHover, boxShadow: t.shadowHover, transform: c.interaction.hover === 'lift' && !reduced ? 'translateY(-1px)' : undefined };
  const pressStyle: CSSProperties = { background: t.bgActive, transform: reduced ? undefined : `scale(${t.pressScale})` };
  const focusStyle: CSSProperties = c.interaction.focusVisible && t.focusWidth > 0 ? { outline: `${t.focusWidth}px solid ${t.focusColor}`, outlineOffset: t.focusOffset } : {};
  const forcedStyle: CSSProperties =
    forced === 'hover' ? hoverStyle : forced === 'pressed' ? pressStyle : forced === 'focus' ? focusStyle :
    state === 'disabled' ? { background: t.disabledBg, color: t.disabledFg, boxShadow: 'none', cursor: 'not-allowed', borderColor: c.visual.variant === 'outline' ? '#c4c8d0' : t.border } :
    state === 'success' ? { background: t.successBg, color: '#fff', borderColor: t.successBg } :
    state === 'error' ? { background: t.errorBg, color: '#fff', borderColor: t.errorBg } :
    state === 'loading' ? { cursor: 'progress' } : {};

  const css = `
.${cls}:not([data-forced]):not([aria-disabled="true"]):hover { background: ${t.backgroundHover} !important; box-shadow: ${t.shadowHover} !important; ${c.interaction.hover === 'lift' && !reduced ? 'transform: translateY(-1px);' : ''} }
.${cls}:not([data-forced]):not([aria-disabled="true"]):active { background: ${t.bgActive} !important; ${reduced ? '' : `transform: scale(${t.pressScale});`} }
.${cls}:not([data-forced]):focus-visible { ${c.interaction.focusVisible && t.focusWidth > 0 ? `outline: ${t.focusWidth}px solid ${t.focusColor} !important; outline-offset: ${t.focusOffset}px;` : 'outline: none;'} }
.${cls}[data-state="success"], .${cls}[data-state="error"] { background: ${state === 'success' ? t.successBg : t.errorBg} !important; }
@keyframes ${cls}spin { to { transform: rotate(360deg); } }
@keyframes ${cls}dots { 0%,80%,100% { opacity: .2 } 40% { opacity: 1 } }`;

  const iconPath = c.visual.icon !== 'none' ? ICON_PATHS[c.visual.icon] : '';
  const showIcon = iconPath && (state === 'idle' || state === 'disabled' || state === 'confirm');
  const icon = showIcon ? (
    <svg width={c.visual.iconSize} height={c.visual.iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" style={{ flex: 'none' }}><path d={iconPath} /></svg>
  ) : null;
  const stateIcon = state === 'success' ? <svg width={c.visual.iconSize} height={c.visual.iconSize} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d={ICON_PATHS.check} /></svg> : null;
  const spinner = state === 'loading' && c.interaction.loading !== 'none' ? (
    c.interaction.loading === 'dots'
      ? <span aria-hidden="true" style={{ display: 'inline-flex', gap: 3 }}>{[0, 1, 2].map((i) => <span key={i} style={{ width: 5, height: 5, borderRadius: 9, background: 'currentColor', animation: reduced ? 'none' : `${cls}dots 1s ${i * 0.15}s infinite` }} />)}</span>
      : c.interaction.loading === 'progress'
        ? <span aria-hidden="true" style={{ position: 'absolute', left: 0, bottom: 0, height: 3, width: '100%', background: 'currentColor', opacity: 0.5, transformOrigin: 'left', animation: reduced ? 'none' : `${cls}prog ${c.interaction.simulatedLatencyMs}ms linear forwards`, borderRadius: t.radius }} />
        : <span aria-hidden="true" style={{ width: '1em', height: '1em', border: '2px solid currentColor', borderRightColor: 'transparent', borderRadius: '50%', animation: `${cls}spin ${reduced ? 2 : 0.7}s linear infinite`, flex: 'none' }} />
  ) : null;

  const describedBy = [c.copy.supporting && showSupporting ? `${cls}-sup` : '', state === 'disabled' && c.interaction.disabledReason ? `${cls}-dis` : ''].filter(Boolean).join(' ') || undefined;

  return (
    <div style={{ display: fullWidthOverride || c.visual.layout === 'full' ? 'block' : 'inline-block', maxWidth: '100%', position: 'relative', width: fullWidthOverride || c.visual.layout === 'full' ? '100%' : undefined }}>
      <style>{css + `@keyframes ${cls}prog { from { transform: scaleX(0) } to { transform: scaleX(1) } }`}</style>
      <button
        ref={btnRef}
        type="button"
        tabIndex={tabIndex}
        className={cls}
        data-forced={forced ? '' : undefined}
        data-state={state}
        aria-label={c.copy.ariaLabel.trim() || undefined}
        aria-disabled={state === 'disabled' || undefined}
        aria-busy={state === 'loading' || undefined}
        aria-describedby={describedBy}
        onClick={onClick}
        style={{ ...base, ...forcedStyle }}
      >
        {spinner}
        {c.visual.iconPos === 'left' && icon}
        {stateIcon}
        <span>{text}</span>
        {c.visual.iconPos === 'right' && icon}
      </button>
      {showSupporting && c.copy.supporting && <p id={`${cls}-sup`} style={{ margin: '8px 0 0', fontSize: 12.5, lineHeight: 1.4, opacity: 0.75, fontFamily: t.fontFamily }}>{c.copy.urgency !== 'none' && c.copy.urgencyText ? <strong style={{ display: 'block', color: c.copy.urgency === 'artificial' ? '#c2410c' : 'inherit' }}>{c.copy.urgencyText}</strong> : null}{c.copy.supporting}</p>}
      {showSupporting && !c.copy.supporting && c.copy.urgencyText && c.copy.urgency !== 'none' && <p style={{ margin: '6px 0 0', fontSize: 12.5, fontWeight: 700, color: '#c2410c' }}>{c.copy.urgencyText}</p>}
      {state === 'disabled' && c.interaction.disabledReason && <p id={`${cls}-dis`} style={{ margin: '6px 0 0', fontSize: 12, opacity: 0.75 }}>{c.interaction.disabledReason}</p>}
      {live === 'confirm' && (
        <div role="alertdialog" aria-label="Confirm action" aria-describedby={`${cls}-cf`} onKeyDown={(e) => e.key === 'Escape' && (setLive('idle'), onConfirmCancel?.(), btnRef.current?.focus())}
          style={{ position: 'absolute', zIndex: 30, top: '100%', left: 0, marginTop: 8, width: 260, background: '#fff', color: '#1a1d24', borderRadius: 10, boxShadow: '0 12px 32px -8px rgba(0,0,0,.35)', padding: 12, fontSize: 13, textAlign: 'left', fontFamily: 'system-ui, sans-serif' }}>
          <p id={`${cls}-cf`} style={{ margin: '0 0 10px' }}><strong>{label}?</strong><br />{c.context.purpose === 'destructive' ? 'This can’t be undone.' : 'Please confirm to continue.'}</p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
            <button ref={cancelRef} type="button" onClick={() => { setLive('idle'); onConfirmCancel?.(); btnRef.current?.focus(); }} style={{ minHeight: 36, padding: '0 12px', borderRadius: 6, border: '1px solid #c4c8d0', background: '#fff', cursor: 'pointer' }}>{c.copy.dismissLabel || 'Cancel'}</button>
            <button type="button" onClick={run} style={{ minHeight: 36, padding: '0 12px', borderRadius: 6, border: 0, background: c.visual.hierarchy === 'destructive' ? c.visual.bg : '#1a1d24', color: '#fff', cursor: 'pointer', fontWeight: 600 }}>{label}</button>
          </div>
        </div>
      )}
      <span role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{c.interaction.announceStatus ? announce : ''}</span>
    </div>
  );
}
