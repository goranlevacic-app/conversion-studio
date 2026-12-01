// Interactive paywall / checkout prototype. Renders the user's design with the user's own
// colours (inline styles), independent of the app's studio theme. Every interaction is real:
// plan selection, billing toggle, checkout steps, inline validation, add-ons, totals, success.
import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import type { Paywall, Period, Plan, PaymentMethod, StepKind, BadgeKind } from '../../paywall/types';
import { money, priceFor, totals, renewalText, isPaid, enabledSteps, resolve } from '../../paywall/model';
import { tokens } from '../../engine/style';
import { mix, contrast } from '../../engine/color';
import { isPlaceholderQuote, isPlaceholderProof } from '../../paywall/scoring';

export type Device = 'desktop' | 'tablet' | 'mobile';
export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1040, tablet: 720, mobile: 380 };

const BADGE: Record<BadgeKind, { icon: string; label: string }> = {
  'secure-payment': { icon: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z', label: 'Secure payment' },
  'money-back': { icon: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5', label: 'Money-back guarantee' },
  'cancel-anytime': { icon: 'M6 6l12 12M18 6L6 18', label: 'Cancel anytime' },
  privacy: { icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', label: 'Privacy protected' },
  support: { icon: 'M4 12a8 8 0 0 1 16 0v5h-4v-5h4M4 12v5h4v-5H4', label: 'Human support' },
  reviews: { icon: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z', label: 'Reviewed by customers' },
};
const PAY_LABEL: Record<PaymentMethod, string> = { card: 'Card', paypal: 'PayPal', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', sepa: 'SEPA debit', klarna: 'Klarna' };
const STEP_LABEL: Record<StepKind, string> = { account: 'Account', contact: 'Contact', shipping: 'Shipping', billing: 'Billing', payment: 'Payment', review: 'Review' };
const WALLETS: PaymentMethod[] = ['apple-pay', 'google-pay', 'paypal'];

const Svg = ({ d, size = 14 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);

function useCountdown(deadline: string, on: boolean) {
  const target = useMemo(() => {
    const t = Date.parse(deadline);
    if (!Number.isNaN(t)) return t;
    const e = new Date(); e.setHours(23, 59, 59, 0); return e.getTime();
  }, [deadline]);
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!on) return; const i = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(i); }, [on]);
  const s = Math.max(0, Math.floor((target - now) / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  const days = Math.floor(s / 86400);
  return `${days ? `${days}d ` : ''}${pad(Math.floor((s % 86400) / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

export interface PreviewInitial { stage: 'paywall' | 'checkout' | 'success' | 'declined'; step?: number; showErrors?: boolean; pay?: PaymentMethod }
export interface PreviewProps { paywall: Paywall; device: Device; segmentId?: string; onEvent?: (e: string) => void; annotate?: boolean; initial?: PreviewInitial }

export function PaywallPreview({ paywall: raw, device, segmentId, onEvent, annotate = true, initial }: PreviewProps) {
  const p = useMemo(() => resolve(raw, segmentId ?? raw.activeSegment), [raw, segmentId]);
  const s = p.style;
  const narrow = device === 'mobile';
  const [period, setPeriod] = useState<Period>(p.pricing.defaultPeriod);
  const [planId, setPlanId] = useState(p.pricing.defaultPlanId || p.plans[0]?.id);
  const [stage, setStage] = useState<'paywall' | 'checkout' | 'success' | 'declined'>(initial?.stage ?? 'paywall');
  const [step, setStep] = useState(initial?.step ?? 0);
  const [addOns, setAddOns] = useState<string[]>([]);
  const [form, setForm] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>(initial?.showErrors ? Object.fromEntries(['email', 'password', 'name', 'addr', 'zip', 'city', 'baddr', 'card', 'iban'].map((k) => [k, true])) : {});
  const [pay, setPay] = useState<PaymentMethod | ''>(initial?.pay ?? '');
  const [summaryOpen, setSummaryOpen] = useState(p.checkout.orderSummary === 'sticky');

  // Reset when the design's defaults change.
  useEffect(() => { setPeriod(p.pricing.defaultPeriod); }, [p.pricing.defaultPeriod]);
  useEffect(() => { setPlanId(p.pricing.defaultPlanId || p.plans[0]?.id); }, [p.pricing.defaultPlanId, p.plans.length]);
  useEffect(() => { setAddOns(p.checkout.addOns.filter((a) => a.preselected).map((a) => a.id)); }, [p.checkout.addOns]);
  useEffect(() => { setSummaryOpen(p.checkout.orderSummary === 'sticky'); }, [p.checkout.orderSummary]);

  const plan = p.plans.find((x) => x.id === planId) ?? p.plans[0];
  const steps: StepKind[] = (() => { const e = enabledSteps(p); return p.checkout.accountRequired && !e.includes('account') ? ['account', ...e] : e; })();
  const countdown = useCountdown(p.pricing.discount.deadline, p.pricing.discount.enabled && p.pricing.discount.countdown);
  const dark = s.theme === 'dark';
  const muted = mix(s.text, s.surface, 0.38);
  const line = mix(s.text, s.surface, 0.85);
  const accentFg = contrast('#ffffff', s.accent) >= contrast('#111111', s.accent) ? '#ffffff' : '#111111';
  const pad = s.density === 'compact' ? 14 : s.density === 'spacious' ? 30 : 22;
  const motion = s.animation === 'none' ? 'none' : `all ${s.animation === 'lively' ? 320 : 180}ms cubic-bezier(.2,0,0,1)`;
  const t = tokens(p.cta);
  const emit = (e: string) => onEvent?.(e);

  const root: CSSProperties = { background: s.bg, color: s.text, fontFamily: s.font, width: DEVICE_WIDTH[device], maxWidth: '100%', minHeight: narrow ? 720 : 560, borderRadius: narrow ? 28 : 12, overflow: 'hidden', position: 'relative' };
  const card: CSSProperties = { background: s.surface, borderRadius: s.radius, border: `1px solid ${line}`, padding: pad, transition: motion };
  const primary = (full = true): CSSProperties => ({
    background: t.background, color: t.fg, border: `${t.borderWidth}px ${t.borderStyle} ${t.border}`, borderRadius: t.radius, minHeight: Math.max(t.height, t.minTarget),
    padding: `${t.padY}px ${t.padX}px`, fontFamily: t.fontFamily, fontSize: t.fontSize, fontWeight: t.fontWeight, letterSpacing: t.letterSpacing, textTransform: t.textTransform as CSSProperties['textTransform'],
    width: full ? '100%' : 'auto', cursor: 'pointer', boxShadow: t.shadow, transition: motion,
  });
  const secondary: CSSProperties = { background: 'transparent', color: s.text, border: `1.5px solid ${mix(s.text, s.surface, 0.6)}`, borderRadius: t.radius, minHeight: Math.max(44, t.minTarget), padding: '10px 16px', fontWeight: 600, fontSize: 15, width: '100%', cursor: 'pointer', fontFamily: s.font };
  const linkBtn: CSSProperties = { background: 'none', border: 0, color: muted, textDecoration: 'underline', cursor: 'pointer', fontSize: 14, padding: '10px 6px', minHeight: 44, fontFamily: s.font };

  const Flag = ({ children }: { children: ReactNode }) => annotate ? (
    <span data-annot style={{ display: 'inline-block', fontSize: 11, fontWeight: 600, padding: '2px 6px', borderRadius: 6, border: '1px dashed #d97706', color: dark ? '#fbbf24' : '#92400e', background: dark ? '#422006' : '#fffbeb', marginLeft: 6, fontFamily: 'system-ui' }}>{children}</span>
  ) : null;

  const showToggle = p.pricing.periods.length > 1 && p.plans.some((x) => x.monthly > 0 && x.annual > 0);
  const maxSave = Math.max(0, ...p.plans.map((x) => priceFor(p, x, 'annual').savingsPct));

  const PriceTag = ({ pl, big = true }: { pl: Plan; big?: boolean }) => {
    const pv = priceFor(p, pl, period);
    if (!isPaid(pl)) return <div style={{ fontSize: big ? 32 : 20, fontWeight: 700 }}>Free</div>;
    const showPerMonth = pv.per === 'year' && p.kind !== 'app-paywall';
    const main = showPerMonth ? pv.perMonth : pv.amount;
    const ref = pl.compareAt > 0 ? pl.compareAt : p.pricing.discount.enabled && pv.original > pv.amount ? pv.original : 0;
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, flexWrap: 'wrap' }}>
          {ref > 0 && <s style={{ color: muted, fontSize: big ? 16 : 13 }} aria-label={`was ${money(ref, p.pricing.currency)}`}>{money(ref, p.pricing.currency)}</s>}
          <span style={{ fontSize: big ? 34 : 20, fontWeight: 750, letterSpacing: -0.5 }}>{money(Math.round(main * 100) / 100, p.pricing.currency)}</span>
          <span style={{ color: muted, fontSize: 14 }}>{pv.per ? `/${showPerMonth ? 'month' : pv.per}` : ''}</span>
        </div>
        <div style={{ color: muted, fontSize: 13, marginTop: 2 }}>
          {showPerMonth ? pv.billedNote : pv.per === 'month' ? 'Billed monthly' : pv.billedNote}
          {p.pricing.perDayFraming && pv.per && <> · {money(Math.round(pv.perDay * 100) / 100, p.pricing.currency)}/day</>}
          {p.pricing.showAnnualSavings && period === 'annual' && pv.savingsPct > 0 && <span style={{ color: s.accent, fontWeight: 600 }}> · Save {pv.savingsPct}%</span>}
        </div>
      </div>
    );
  };

  const choose = (pl: Plan) => { setPlanId(pl.id); emit(`select:${pl.name}`); };
  const go = (pl: Plan) => {
    setPlanId(pl.id); emit(`cta:${pl.name}`);
    if (!isPaid(pl) || /sales|contact/i.test(pl.ctaLabel)) { setStage('success'); emit(`complete:${pl.name}`); return; }
    if (!steps.length) { setStage('success'); emit(`complete:${pl.name}`); return; }
    setStep(0); setStage('checkout');
  };

  // ------------------------------------------------------------------ paywall stage
  const header = (
    <div style={{ textAlign: 'center', maxWidth: 640, margin: '0 auto' }}>
      {p.copy.eyebrow && <div style={{ fontSize: 13, fontWeight: 650, color: s.accent, textTransform: 'uppercase', letterSpacing: 1 }}>{p.copy.eyebrow}</div>}
      <h2 style={{ fontSize: narrow ? Math.min(s.headlineSize, 28) : s.headlineSize, lineHeight: 1.15, fontWeight: 750, letterSpacing: -0.6, margin: '6px 0 8px' }}>{p.copy.headline || 'Your headline'}</h2>
      {p.copy.subheadline && <p style={{ color: muted, fontSize: 16, lineHeight: 1.5, margin: 0 }}>{p.copy.subheadline}</p>}
      {p.pricing.discount.enabled && (
        <div style={{ display: 'inline-flex', gap: 8, alignItems: 'center', marginTop: 12, padding: '6px 12px', borderRadius: 999, background: mix(s.accent, s.surface, 0.85), color: s.text, fontSize: 13, fontWeight: 600 }}>
          {p.pricing.discount.label || 'Offer'}{p.pricing.discount.percent > 0 && `: ${p.pricing.discount.percent}% off`}
          {p.pricing.discount.countdown && <span style={{ fontVariantNumeric: 'tabular-nums' }} aria-live="off">· ends in {countdown}</span>}
          {p.pricing.discount.countdown && !p.pricing.discount.deadlineIsReal && <Flag>Fake deadline</Flag>}
        </div>
      )}
    </div>
  );

  const toggle = showToggle && (
    <div role="radiogroup" aria-label="Billing period" style={{ display: 'flex', justifyContent: 'center', margin: '18px 0 4px' }}>
      <div style={{ display: 'inline-flex', padding: 4, borderRadius: 999, background: s.surface, border: `1px solid ${line}` }}>
        {(['monthly', 'annual'] as Period[]).filter((x) => p.pricing.periods.includes(x)).map((x) => (
          <button key={x} role="radio" aria-checked={period === x} onClick={() => { setPeriod(x); emit(`period:${x}`); }}
            style={{ border: 0, borderRadius: 999, padding: '8px 16px', minHeight: 40, fontWeight: 600, fontSize: 14, cursor: 'pointer', fontFamily: s.font, transition: motion, background: period === x ? s.accent : 'transparent', color: period === x ? accentFg : s.text }}>
            {x === 'monthly' ? 'Monthly' : 'Annual'}{x === 'annual' && p.pricing.showAnnualSavings && maxSave > 0 && <span style={{ opacity: 0.85, fontWeight: 500 }}> · save up to {maxSave}%</span>}
          </button>
        ))}
      </div>
    </div>
  );

  const feats = (pl: Plan) => pl.features.length > 0 && (
    <ul style={{ listStyle: 'none', padding: 0, margin: '14px 0 0', display: 'grid', gap: 8, fontSize: 14 }}>
      {pl.features.map((f, i) => <li key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><span style={{ color: s.accent, marginTop: 2 }}><Svg d="M5 12l5 5L20 7" /></span>{f}</li>)}
    </ul>
  );

  const planCards = (
    <div style={{ display: 'grid', gap: 16, marginTop: 20, gridTemplateColumns: narrow ? '1fr' : `repeat(${Math.min(p.plans.length, device === 'tablet' ? 2 : 4)}, 1fr)`, rowGap: narrow ? 22 : 16 }}>
      {p.plans.map((pl) => (
        <div key={pl.id} onClick={() => choose(pl)} style={{ ...card, borderColor: pl.highlight ? s.accent : planId === pl.id ? mix(s.accent, s.surface, 0.5) : line, borderWidth: pl.highlight ? 2 : 1, boxShadow: pl.highlight ? `0 10px 30px -12px ${s.accent}66` : 'none', position: 'relative', display: 'flex', flexDirection: 'column' }}>
          {pl.badge && <div style={{ position: 'absolute', top: -11, left: pad, background: s.accent, color: accentFg, fontSize: 12, fontWeight: 700, padding: '3px 10px', borderRadius: 999 }}>{pl.badge}</div>}
          <div style={{ fontWeight: 700, fontSize: 18 }}>{pl.name}</div>
          {pl.tagline && <div style={{ color: muted, fontSize: 14, marginBottom: 12 }}>{pl.tagline}</div>}
          <PriceTag pl={pl} />
          {pl.trialDays > 0 && <div style={{ fontSize: 13, marginTop: 6, fontWeight: 600 }}>{pl.trialDays}-day free trial</div>}
          <div style={{ flex: 1 }}>{feats(pl)}</div>
          <button style={{ ...(pl.highlight ? primary() : secondary), marginTop: 18 }} onClick={(e) => { e.stopPropagation(); go(pl); }}>{pl.ctaLabel || 'Choose'}</button>
        </div>
      ))}
    </div>
  );

  const planList = (
    <div role="radiogroup" aria-label="Choose a plan" style={{ display: 'grid', gap: 12, marginTop: 20, maxWidth: 520, marginInline: 'auto' }}>
      {p.plans.map((pl) => {
        const on = planId === pl.id;
        return (
          <button key={pl.id} role="radio" aria-checked={on} onClick={() => choose(pl)} style={{ ...card, textAlign: 'left', cursor: 'pointer', color: s.text, fontFamily: s.font, display: 'flex', gap: 14, alignItems: 'center', borderWidth: on ? 2 : 1, borderColor: on ? s.accent : line, position: 'relative' }}>
            <span aria-hidden style={{ width: 22, height: 22, borderRadius: 999, border: `2px solid ${on ? s.accent : mix(s.text, s.surface, 0.55)}`, display: 'grid', placeItems: 'center', flex: 'none' }}>{on && <span style={{ width: 11, height: 11, borderRadius: 999, background: s.accent }} />}</span>
            <span style={{ flex: 1 }}>
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 700, fontSize: 17 }}>{pl.name}{pl.badge && <span style={{ background: s.accent, color: accentFg, fontSize: 11, padding: '2px 8px', borderRadius: 999 }}>{pl.badge}</span>}</span>
              {pl.tagline && <span style={{ display: 'block', fontSize: 13, color: muted }}>{pl.tagline}</span>}
              {pl.trialDays > 0 && <span style={{ display: 'block', fontSize: 13, color: muted }}>{pl.trialDays}-day free trial, then</span>}
            </span>
            <span style={{ textAlign: 'right' }}><PriceTag pl={pl} big={false} /></span>
          </button>
        );
      })}
    </div>
  );

  const table = p.features.enabled && p.features.rows.length > 0 && p.kind !== 'ecommerce-checkout' && (
    // On narrow screens the table can scroll sideways, so keyboard users must be able to focus it to scroll.
    <div style={{ ...card, marginTop: 20, padding: 0, overflowX: 'auto' }} {...(narrow ? { tabIndex: 0, role: 'region', 'aria-label': 'Plan comparison (scrolls sideways)' } : {})}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14, minWidth: narrow ? 120 + p.plans.length * 90 : undefined }}>
        <caption style={{ textAlign: 'left', padding: `${pad / 1.5}px ${pad}px`, fontWeight: 700 }}>Compare plans</caption>
        <thead><tr><th scope="col" style={{ textAlign: 'left', padding: '10px 16px', color: muted, fontWeight: 600 }}>Feature</th>{p.plans.map((pl) => <th key={pl.id} scope="col" style={{ padding: '10px 12px', color: pl.highlight ? s.accent : s.text }}>{pl.name}</th>)}</tr></thead>
        <tbody>{p.features.rows.map((r) => (
          <tr key={r.id} style={{ borderTop: `1px solid ${line}` }}><th scope="row" style={{ textAlign: 'left', padding: '10px 16px', fontWeight: 500 }}>{r.label}</th>
            {p.plans.map((pl) => { const v = r.values[pl.id]; return <td key={pl.id} style={{ textAlign: 'center', padding: '10px 12px' }}>{v === true ? <span style={{ color: s.accent, display: 'inline-flex', verticalAlign: 'middle' }} role="img" aria-label="Included"><Svg d="M5 12l5 5L20 7" /></span> : v === false || v === undefined || v === '' ? <span style={{ color: muted }} role="img" aria-label="Not included">—</span> : v}</td>; })}</tr>
        ))}</tbody>
      </table>
    </div>
  );

  const trust = (
    <div style={{ marginTop: 20, display: 'grid', gap: 14 }}>
      {(p.trust.badges.length > 0 || p.trust.guaranteeDays > 0) && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', justifyContent: 'center', fontSize: 13, color: muted }}>
          {p.trust.guaranteeDays > 0 && <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Svg d={BADGE['money-back'].icon} />{p.trust.guaranteeDays}-day money-back guarantee</span>}
          {p.trust.badges.filter((b) => !(b === 'money-back' && p.trust.guaranteeDays > 0)).map((b) => <span key={b} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><Svg d={BADGE[b].icon} />{BADGE[b].label}{b === 'cancel-anytime' && p.checkout.cancelFlow !== 'one-click' && <Flag>Cancel isn’t easy</Flag>}</span>)}
        </div>
      )}
      {p.trust.socialProof.enabled && <div style={{ textAlign: 'center', fontSize: 14, fontWeight: 600 }}>{p.trust.socialProof.text}{!p.trust.socialProof.verified && <Flag>{isPlaceholderProof(p.trust.socialProof) ? 'To fill in' : 'Not verified'}</Flag>}</div>}
      {p.trust.testimonials.length > 0 && (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: narrow ? '1fr' : `repeat(${Math.min(2, p.trust.testimonials.length)}, 1fr)`, maxWidth: 760, margin: '0 auto', width: '100%' }}>
          {p.trust.testimonials.map((q) => (
            <figure key={q.id} style={{ ...card, margin: 0, borderStyle: q.verified ? 'solid' : 'dashed' }}>
              <blockquote style={{ margin: 0, fontSize: 15, lineHeight: 1.5 }}>“{q.quote}”</blockquote>
              <figcaption style={{ marginTop: 8, fontSize: 13, color: muted }}>{q.author}{q.role && `, ${q.role}`}{!q.verified && <Flag>{isPlaceholderQuote(q) ? 'To fill in' : 'Not verified'}</Flag>}</figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );

  const valueProps = p.copy.valueProps.length > 0 && (
    <ul style={{ listStyle: 'none', padding: 0, margin: '18px auto 0', display: 'grid', gap: 10, maxWidth: 460, fontSize: 15 }}>
      {p.copy.valueProps.map((v, i) => <li key={i} style={{ display: 'flex', gap: 10 }}><span style={{ color: s.accent }}><Svg d="M5 12l5 5L20 7" size={18} /></span>{v}</li>)}
    </ul>
  );

  const useCards = p.style.layout === 'cards' && p.kind !== 'app-paywall';
  const single = !useCards && plan;
  const declinable = ['app-paywall', 'freemium-upgrade', 'content-paywall'].includes(p.kind);
  const paywallStage = (
    <div style={{ padding: narrow ? '28px 18px' : `${pad * 1.6}px ${pad * 1.4}px` }}>
      {declinable && p.copy.declineLabel && narrow && <button style={{ ...linkBtn, position: 'absolute', top: 14, right: 12, textDecoration: 'none', fontSize: 22, padding: '6px 12px' }} aria-label="Close" onClick={() => { setStage('declined'); emit('decline'); }} data-dismiss>×</button>}
      {header}
      {p.kind !== 'ecommerce-checkout' && valueProps}
      {toggle}
      {useCards ? planCards : planList}
      {single && (
        <div style={{ maxWidth: 520, margin: '18px auto 0' }}>
          <button style={primary()} onClick={() => go(plan)}>{plan.ctaLabel || p.cta.copy.label}</button>
          {p.cta.copy.supporting && <div style={{ textAlign: 'center', fontSize: 13, color: muted, marginTop: 8 }}>{p.cta.copy.supporting}</div>}
        </div>
      )}
      {p.trust.showRenewalTerms && plan && renewalText(p, plan, period) && <p style={{ textAlign: 'center', fontSize: 12.5, color: muted, maxWidth: 560, margin: '14px auto 0', lineHeight: 1.5 }}>{renewalText(p, plan, period)}</p>}
      {!p.trust.showRenewalTerms && plan && plan.trialDays > 0 && <p style={{ textAlign: 'center', marginTop: 12 }}><Flag>Renewal terms hidden</Flag></p>}
      {declinable && p.copy.declineLabel && <div style={{ textAlign: 'center', marginTop: 4 }}><button style={linkBtn} onClick={() => { setStage('declined'); emit('decline'); }} data-dismiss>{p.copy.declineLabel}</button></div>}
      {table}
      {trust}
    </div>
  );

  // ------------------------------------------------------------------ checkout stage
  const tot = plan ? totals(p, plan, period, addOns) : null;
  const emailOk = /^\S+@\S+\.\S+$/.test(form.email ?? '');
  const field = (id: string, label: string, opts: { type?: string; auto?: string; required?: boolean; validate?: (v: string) => string } = {}) => {
    const v = form[id] ?? '';
    const err = p.checkout.inlineValidation && touched[id] ? (opts.validate?.(v) ?? (opts.required !== false && !v.trim() ? `Enter your ${label.toLowerCase()}` : '')) : '';
    const fid = `pw-${id}`;
    return (
      <div key={id} style={{ display: 'grid', gap: 4 }}>
        <label htmlFor={fid} style={{ fontSize: 13, fontWeight: 600 }}>{label}{opts.required === false && <span style={{ color: muted, fontWeight: 400 }}> (optional)</span>}</label>
        <input id={fid} type={opts.type ?? 'text'} value={v} autoComplete={p.checkout.autofill ? opts.auto : 'off'} aria-invalid={!!err} aria-describedby={err ? `${fid}-e` : undefined}
          onChange={(e) => setForm({ ...form, [id]: e.target.value })} onBlur={() => setTouched({ ...touched, [id]: true })}
          style={{ minHeight: 44, borderRadius: Math.min(s.radius, 10), border: `1.5px solid ${err ? '#dc2626' : mix(s.text, s.surface, 0.7)}`, background: dark ? mix(s.surface, '#000000', 0.2) : '#ffffff', color: s.text, padding: '0 12px', fontSize: 16, fontFamily: s.font }} />
        {err && <span id={`${fid}-e`} role="alert" style={{ color: dark ? '#fca5a5' : '#b42318', fontSize: 12.5 }}>{err}</span>}
      </div>
    );
  };
  const extra = Array.from({ length: p.checkout.extraFields }, (_, i) => field(`extra${i}`, ['Phone', 'Company', 'How did you hear about us?', 'Job title', 'Team size'][i % 5], { required: false }));

  const stepBody = (k: StepKind) => {
    switch (k) {
      case 'account': return <>{field('email', 'Email', { type: 'email', auto: 'email', validate: (v) => (/^\S+@\S+\.\S+$/.test(v) ? '' : 'Enter a valid email, like name@example.com') })}{field('password', 'Create password', { type: 'password', auto: 'new-password', validate: (v) => (v.length >= 8 ? '' : 'Use at least 8 characters') })}</>;
      case 'contact': return <>{!steps.includes('account') && field('email', 'Email', { type: 'email', auto: 'email', validate: (v) => (/^\S+@\S+\.\S+$/.test(v) ? '' : 'Enter a valid email, like name@example.com') })}{field('name', 'Full name', { auto: 'name' })}{extra}</>;
      case 'shipping': return <>{field('addr', 'Street address', { auto: 'street-address' })}<div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{field('zip', 'Postcode', { auto: 'postal-code' })}{field('city', 'City', { auto: 'address-level2' })}</div></>;
      case 'billing': return <>{field('baddr', 'Billing address', { auto: 'billing street-address' })}{field('vat', 'VAT number', { required: false })}</>;
      case 'payment': {
        const wallets = p.checkout.payments.filter((m) => WALLETS.includes(m));
        const others = p.checkout.payments.filter((m) => !WALLETS.includes(m));
        const order = p.checkout.expressFirst ? [...wallets, ...others] : [...others, ...wallets];
        return (
          <>
            {p.checkout.expressFirst && wallets.length > 0 && <div style={{ fontSize: 13, color: muted }}>Express checkout</div>}
            <div role="radiogroup" aria-label="Payment method" style={{ display: 'grid', gap: 8, gridTemplateColumns: narrow ? '1fr' : '1fr 1fr' }}>
              {order.map((m) => (
                <button key={m} role="radio" aria-checked={pay === m} onClick={() => { setPay(m); emit(`pay:${m}`); }} style={{ minHeight: 48, borderRadius: Math.min(s.radius, 10), border: `${pay === m ? 2 : 1.5}px solid ${pay === m ? s.accent : mix(s.text, s.surface, 0.7)}`, background: m === 'apple-pay' ? '#000' : s.surface, color: m === 'apple-pay' ? '#fff' : s.text, fontWeight: 650, fontSize: 15, cursor: 'pointer', fontFamily: s.font }}>{PAY_LABEL[m]}</button>
              ))}
            </div>
            {pay === 'card' && <>{field('card', 'Card number', { auto: 'cc-number', validate: (v) => (v.replace(/\s/g, '').length >= 12 ? '' : 'Enter the card number (test only, nothing is charged)') })}<div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>{field('exp', 'Expiry (MM/YY)', { auto: 'cc-exp' })}{field('cvc', 'Security code', { auto: 'cc-csc' })}</div></>}
            {pay === 'sepa' && field('iban', 'IBAN', { validate: (v) => (v.replace(/\s/g, '').length >= 15 ? '' : 'Enter your IBAN (test only)') })}
            <div style={{ fontSize: 12, color: muted }}>Prototype only. No payment details are stored or sent.</div>
          </>
        );
      }
      case 'review': return (
        <>
          {p.checkout.addOns.length > 0 && (
            <fieldset style={{ border: `1px solid ${line}`, borderRadius: Math.min(s.radius, 10), padding: 12, display: 'grid', gap: 8 }}>
              <legend style={{ fontSize: 13, fontWeight: 600, padding: '0 4px' }}>Optional extras</legend>
              {p.checkout.addOns.map((a) => (
                <label key={a.id} style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 32, fontSize: 14 }}>
                  <input type="checkbox" checked={addOns.includes(a.id)} onChange={(e) => setAddOns(e.target.checked ? [...addOns, a.id] : addOns.filter((x) => x !== a.id))} style={{ width: 18, height: 18, accentColor: s.accent }} />
                  {a.label} <span style={{ color: muted }}>+{money(a.price, p.pricing.currency)}</span>{a.preselected && <Flag>Pre-selected</Flag>}
                </label>
              ))}
            </fieldset>
          )}
          {plan && renewalText(p, plan, period) && p.trust.showRenewalTerms && <p style={{ fontSize: 13, color: muted, margin: 0, lineHeight: 1.5 }}>{renewalText(p, plan, period)}</p>}
        </>
      );
    }
  };

  const stepValid = (k: StepKind) => {
    if (k === 'payment') return !!pay && (pay !== 'card' || (form.card ?? '').replace(/\s/g, '').length >= 12) && (pay !== 'sepa' || (form.iban ?? '').replace(/\s/g, '').length >= 15);
    if (k === 'account') return emailOk && (form.password ?? '').length >= 8;
    if (k === 'contact') return (steps.includes('account') || emailOk) && !!(form.name ?? '').trim();
    if (k === 'shipping') return !!(form.addr && form.zip && form.city);
    if (k === 'billing') return !!form.baddr;
    return true;
  };
  const touchAll = () => setTouched(Object.fromEntries(['email', 'password', 'name', 'addr', 'zip', 'city', 'baddr', 'card', 'iban'].map((k) => [k, true])));

  const summary = tot && plan && p.checkout.orderSummary !== 'none' && (
    <aside aria-label="Order summary" style={{ ...card, alignSelf: 'start' }}>
      <button onClick={() => setSummaryOpen(!summaryOpen)} aria-expanded={summaryOpen} style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', width: '100%', fontWeight: 700, minHeight: 32, alignItems: 'center' }}>
        <span>Order summary</span><span>{money(tot.dueToday, p.pricing.currency)} {summaryOpen ? '▴' : '▾'}</span>
      </button>
      {summaryOpen && (
        <dl style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '6px 12px', fontSize: 14, margin: '10px 0 0' }}>
          <dt>{plan.name} · {priceFor(p, plan, period).per === 'year' ? 'annual' : priceFor(p, plan, period).per === 'month' ? 'monthly' : 'one-time'}</dt><dd style={{ margin: 0 }}>{money(tot.subtotal, p.pricing.currency)}</dd>
          {tot.discount > 0 && <><dt>{p.pricing.discount.label || 'Discount'}</dt><dd style={{ margin: 0, color: s.accent }}>−{money(tot.discount, p.pricing.currency)}</dd></>}
          {tot.addOns > 0 && <><dt>Extras</dt><dd style={{ margin: 0 }}>{money(tot.addOns, p.pricing.currency)}</dd></>}
          {tot.fees > 0 && <><dt>Shipping & fees{!p.pricing.feesShownUpfront && <Flag>Shown late</Flag>}</dt><dd style={{ margin: 0 }}>{money(tot.fees, p.pricing.currency)}</dd></>}
          <dt style={{ borderTop: `1px solid ${line}`, paddingTop: 8, fontWeight: 700 }}>{plan.trialDays > 0 ? 'Due today' : 'Total'}</dt><dd style={{ margin: 0, borderTop: `1px solid ${line}`, paddingTop: 8, fontWeight: 700 }}>{money(tot.dueToday, p.pricing.currency)}</dd>
          {plan.trialDays > 0 && <><dt style={{ color: muted }}>After trial</dt><dd style={{ margin: 0, color: muted }}>{money(tot.total, p.pricing.currency)}</dd></>}
          <dt style={{ gridColumn: '1 / -1', fontSize: 12, color: muted }}>{p.pricing.taxIncluded ? 'Prices include VAT where applicable.' : 'Tax calculated at payment.'}</dt>
        </dl>
      )}
    </aside>
  );

  const k = steps[step];
  const last = step === steps.length - 1;
  const checkoutStage = plan && (
    <div style={{ padding: narrow ? '22px 18px' : `${pad * 1.4}px` }}>
      <button style={{ ...linkBtn, textDecoration: 'none', paddingLeft: 0 }} onClick={() => (step ? setStep(step - 1) : setStage('paywall'))}>← Back</button>
      {p.checkout.progressIndicator && steps.length > 1 && (
        <ol aria-label="Checkout progress" style={{ display: 'flex', gap: 6, listStyle: 'none', padding: 0, margin: '6px 0 18px' }}>
          {steps.map((x, i) => (
            <li key={x} aria-current={i === step ? 'step' : undefined} style={{ flex: 1 }}>
              <div style={{ height: 4, borderRadius: 4, background: i <= step ? s.accent : line, transition: motion }} />
              {!narrow && <div style={{ fontSize: 12, marginTop: 6, color: i === step ? s.text : muted, fontWeight: i === step ? 650 : 500 }}>{i + 1}. {STEP_LABEL[x]}</div>}
            </li>
          ))}
        </ol>
      )}
      <div style={{ display: 'grid', gap: 18, gridTemplateColumns: narrow || p.checkout.orderSummary === 'none' ? '1fr' : '1.4fr 1fr', alignItems: 'start' }}>
        {narrow && summary}
        <section aria-label={STEP_LABEL[k]} style={{ ...card, display: 'grid', gap: 12 }}>
          <h3 style={{ margin: 0, fontSize: 20 }}>{narrow && p.checkout.progressIndicator && steps.length > 1 ? `Step ${step + 1} of ${steps.length}: ` : ''}{STEP_LABEL[k]}</h3>
          {k === 'account' && p.checkout.guestCheckout && <div style={{ fontSize: 13, color: muted }}>Or <button style={{ ...linkBtn, padding: 0, minHeight: 0 }} onClick={() => setStep(step + 1)}>continue as guest</button></div>}
          {stepBody(k)}
          <button style={primary()} onClick={() => { if (!stepValid(k)) { touchAll(); emit(`error:${k}`); return; } emit(`step:${k}`); if (last) { setStage('success'); emit(`complete:${plan.name}`); } else setStep(step + 1); }}>
            {last ? (plan.trialDays > 0 ? `Start ${plan.trialDays}-day free trial` : `Pay ${money(tot!.dueToday, p.pricing.currency)}`) : 'Continue'}
          </button>
          {!stepValid(k) && !p.checkout.inlineValidation && Object.keys(touched).length > 0 && <div role="alert" style={{ color: dark ? '#fca5a5' : '#b42318', fontSize: 13 }}>Some fields need attention.</div>}
          {p.trust.badges.includes('secure-payment') && k === 'payment' && <div style={{ fontSize: 12.5, color: muted, display: 'flex', gap: 6, alignItems: 'center' }}><Svg d={BADGE['secure-payment'].icon} /> Payments are encrypted</div>}
        </section>
        {!narrow && summary}
      </div>
    </div>
  );

  const end = (title: string, body: string) => (
    <div style={{ padding: 40, textAlign: 'center', display: 'grid', gap: 10, placeItems: 'center', minHeight: 420 }}>
      <div style={{ width: 56, height: 56, borderRadius: 999, background: mix(s.accent, s.surface, 0.8), color: s.accent, display: 'grid', placeItems: 'center' }}><Svg d={stage === 'declined' ? 'M5 12h14' : 'M5 12l5 5L20 7'} size={26} /></div>
      <h3 style={{ margin: 0, fontSize: 24 }}>{title}</h3>
      <p style={{ margin: 0, color: muted, maxWidth: 420 }}>{body}</p>
      <button style={{ ...secondary, width: 'auto', marginTop: 8 }} onClick={() => { setStage('paywall'); setStep(0); setForm({}); setTouched({}); setPay(''); }}>Restart prototype</button>
    </div>
  );

  return (
    <div style={root} data-testid="paywall-preview" data-stage={stage} data-step={step} lang="en">
      {stage === 'paywall' && paywallStage}
      {stage === 'checkout' && checkoutStage}
      {stage === 'success' && plan && end(isPaid(plan) ? (plan.trialDays > 0 ? 'Your trial has started' : 'Payment complete') : /sales|contact/i.test(plan.ctaLabel) ? 'Thanks, we’ll be in touch' : 'You’re all set', isPaid(plan) ? `${plan.name} is active. A confirmation email would be sent to ${form.email || 'you'}.${plan.trialDays > 0 && p.trust.showRenewalTerms ? ` We’ll remind you before your trial ends.` : ''}` : 'This ends the prototype flow.')}
      {stage === 'declined' && end('Dismissed', 'The visitor continues with the free experience. In a real product, respect this choice and don’t re-prompt immediately.')}
    </div>
  );
}
