// Behavioural event recorder. Uses performance.now() (high-resolution, monotonic).
// Records observable events only — pointer position and hover are behavioural PROXIES,
// not evidence of visual attention (Huang, White & Buscher, CHI 2012: cursor lags gaze
// by ~700 ms on average and alignment varies by person and behaviour).
//
// Privacy: no keystrokes, field values, URLs, user-agent strings or identifiers are stored.

import type { BEvent, DeviceInfo, EventType, Rect } from './types';

export const APPROACH_RADIUS = 80; // px around the CTA counted as an "approach"
export const NEAR_MISS = 24; // px outside the CTA counted as a near-miss click
export const PAUSE_MS = 2000; // idle threshold counted as a pause
export const SAMPLE_MS = 100; // pointer sampling interval

export class Recorder {
  readonly events: BEvent[] = [];
  readonly flags = new Set<string>();
  private t0 = performance.now();
  private lastSample = -Infinity;
  private lastActivity = 0;
  private idleSince: number | null = null;
  private inside = false;
  private near = false;
  private visible = false;
  activated = false;
  finished = false;
  hiddenMs = 0;
  private hiddenAt: number | null = null;
  ctaRect: Rect | null = null;
  private stage: HTMLElement | null = null;
  private scroller: HTMLElement | null = null;
  private cta: HTMLElement | null = null;
  private io: IntersectionObserver | null = null;
  private timer: number | null = null;
  private cleanup: (() => void)[] = [];
  device: DeviceInfo = { input: 'unknown', coarse: false, viewportW: 0, viewportH: 0 };

  constructor(private recordPointer = true, private maxEvents = 4000) {
    if (!recordPointer) this.flags.add('pointer-sampling-off');
  }

  now() { return performance.now() - this.t0; }

  push(type: EventType, extra: Partial<BEvent> = {}) {
    if (this.finished) return;
    if (this.events.length >= this.maxEvents && type === 'pointer') return;
    this.events.push({ t: Math.round(this.now() * 10) / 10, type, ...extra });
  }

  private activity() {
    const t = this.now();
    if (this.idleSince !== null) {
      this.push('idle', { d: Math.round(t - this.idleSince) });
      this.idleSince = null;
    }
    this.lastActivity = t;
  }

  private rel(e: { clientX: number; clientY: number }) {
    const r = this.stage!.getBoundingClientRect();
    return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top + (this.scroller?.scrollTop ?? 0)) };
  }

  private updateRect() {
    if (!this.cta || !this.stage) return;
    const s = this.stage.getBoundingClientRect(), r = this.cta.getBoundingClientRect();
    this.ctaRect = { x: Math.round(r.left - s.left), y: Math.round(r.top - s.top + (this.scroller?.scrollTop ?? 0)), w: Math.round(r.width), h: Math.round(r.height) };
  }

  private distToCta(x: number, y: number) {
    const r = this.ctaRect;
    if (!r) return Infinity;
    const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
    const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
    return Math.hypot(dx, dy);
  }

  /** Attach listeners: `stage` receives pointer/keyboard events, `scroller` is the scrolling content. */
  attach(stage: HTMLElement, scroller: HTMLElement = stage) {
    this.stage = stage;
    this.scroller = scroller;
    this.device = {
      input: 'unknown',
      coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
      viewportW: window.innerWidth,
      viewportH: window.innerHeight,
    };
    const on = (el: HTMLElement | Document, ev: string, fn: (e: any) => void, opt?: AddEventListenerOptions) => {
      el.addEventListener(ev, fn, opt);
      this.cleanup.push(() => el.removeEventListener(ev, fn, opt));
    };
    on(stage, 'pointermove', (e: PointerEvent) => {
      if (this.device.input === 'unknown') this.device.input = (e.pointerType as DeviceInfo['input']) || 'mouse';
      this.activity();
      const p = this.rel(e);
      const t = this.now();
      if (this.recordPointer && t - this.lastSample >= SAMPLE_MS) { this.lastSample = t; this.push('pointer', p); }
      this.updateRect();
      const d = this.distToCta(p.x, p.y);
      const isIn = d === 0;
      if (isIn !== this.inside) { this.inside = isIn; this.push(isIn ? 'cta-enter' : 'cta-leave', p); }
      const isNear = d > 0 && d <= APPROACH_RADIUS;
      if (isNear && !this.near && !this.inside && !this.activated) this.push('cta-approach', { ...p, d: Math.round(d) });
      this.near = isNear || isIn;
    }, { passive: true });
    on(stage, 'pointerdown', (e: PointerEvent) => {
      this.device.input = (e.pointerType as DeviceInfo['input']) || this.device.input;
      this.activity();
      if (this.cta?.contains(e.target as Node)) this.push('cta-down', this.rel(e));
    });
    on(stage, 'click', (e: MouseEvent) => {
      this.activity();
      const target = e.target as HTMLElement;
      const p: { x?: number; y?: number } = e.clientX || e.clientY ? this.rel(e) : {};
      if (target.closest('[role="alertdialog"]')) return;
      if (this.cta?.contains(target)) {
        if (this.activated) this.push('cta-repeat', p);
        return;
      }
      if (target.closest('[data-flow]') || target.closest('[data-participant-chrome]') || target.closest('[data-dismiss]')) return;
      if (target.closest('button, a, input, select, textarea, label, [role="button"]')) { this.push('other-action', { ...p, note: (target.closest('button, a, [role="button"]') as HTMLElement | null)?.textContent?.trim().slice(0, 40) }); return; }
      this.updateRect();
      const d = p.x !== undefined && p.y !== undefined ? this.distToCta(p.x, p.y) : Infinity;
      this.push(d <= NEAR_MISS ? 'near-miss' : 'dead-click', p);
    }, { capture: true });
    on(stage, 'keydown', (e: KeyboardEvent) => {
      this.activity();
      if (this.device.input === 'unknown' && e.key === 'Tab') this.device.input = 'keyboard';
    });
    let lastScroll = -Infinity;
    on(scroller, 'scroll', () => {
      this.activity();
      const t = this.now();
      if (t - lastScroll > 250) { lastScroll = t; this.push('scroll', { y: Math.round(scroller.scrollTop) }); }
    }, { passive: true });
    on(document, 'visibilitychange', () => {
      if (document.hidden) { this.hiddenAt = this.now(); this.flags.add('tab-hidden'); this.push('tab-hidden'); }
      else if (this.hiddenAt !== null) { this.hiddenMs += this.now() - this.hiddenAt; this.hiddenAt = null; this.push('tab-visible'); }
    });
    this.timer = window.setInterval(() => {
      const t = this.now();
      if (this.visible && !this.activated && this.idleSince === null && t - this.lastActivity >= PAUSE_MS) this.idleSince = this.lastActivity;
    }, 250);
    this.push('stage-ready', { x: stage.clientWidth, y: stage.clientHeight });
  }

  /** Called whenever the CTA element mounts/unmounts (trigger logic may hide it). */
  setCta(root: HTMLElement | null) {
    // Measure the button itself (not supporting text around it).
    const el = root ? (root.querySelector('button') as HTMLElement | null) ?? root : null;
    if (el === this.cta) return;
    this.io?.disconnect();
    this.cta = el;
    if (!el) { if (this.visible) { this.visible = false; this.push('cta-hidden'); } return; }
    this.updateRect();
    this.io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        const v = en.isIntersecting && en.intersectionRatio >= 0.5;
        if (v !== this.visible) { this.visible = v; this.updateRect(); this.push(v ? 'cta-visible' : 'cta-hidden', this.ctaRect ? { x: this.ctaRect.x, y: this.ctaRect.y } : {}); }
      }
    }, { root: null, threshold: [0, 0.5, 1] });
    this.io.observe(el);
    const btn = el;
    {
      const f = () => this.push('cta-focus');
      const b = () => this.push('cta-blur');
      btn.addEventListener('focus', f); btn.addEventListener('blur', b);
      this.cleanup.push(() => { btn.removeEventListener('focus', f); btn.removeEventListener('blur', b); });
    }
  }

  activate() { this.activity(); if (!this.activated) { this.activated = true; this.push('cta-activate'); this.push('loading'); } }

  finish(type: 'complete' | 'abandon') {
    if (this.finished) return;
    if (this.idleSince !== null) this.activity();
    this.push(type);
    this.finished = true;
    this.detach();
  }

  detach() {
    this.io?.disconnect();
    if (this.timer) clearInterval(this.timer);
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
  }
}
