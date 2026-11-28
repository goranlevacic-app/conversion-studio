// Realistic interface environments. Each scenario renders its own layout and
// exposes "slots" — places where the CTA can live. Overlay placements (modal,
// sticky footer, FAB, notification) are rendered by the simulator frame.

import type { CSSProperties, ReactNode } from 'react';
import type { Placement } from '../engine/types';

export interface Theme { page: string; text: string; muted: string; card: string; border: string; soft: string; dark: boolean }
export const THEMES: Record<'light' | 'dark', Theme> = {
  light: { page: '#ffffff', text: '#1a1d24', muted: '#5b6274', card: '#f5f6f8', border: '#e3e6eb', soft: '#eceef2', dark: false },
  dark: { page: '#16181d', text: '#eceef2', muted: '#9aa1ae', card: '#1f2229', border: '#2f333c', soft: '#262a32', dark: true },
};

export interface ScenarioProps {
  slot: (p: Placement) => ReactNode;
  th: Theme;
  headline: string;
  body: string;
  competing: boolean;
  mobile: boolean;
  onProduct: () => void;
  onField: () => void;
  onCart: () => void;
  onStep: () => void;
}

export interface Scenario { id: string; name: string; slots: Placement[]; defaultSlot: Placement; render: (p: ScenarioProps) => ReactNode; defaults: { headline: string; body: string } }

const Img = ({ h = 160, th, label, r = 10 }: { h?: number; th: Theme; label?: string; r?: number }) => (
  <div aria-hidden="true" style={{ height: h, borderRadius: r, background: th.dark ? 'linear-gradient(135deg,#2a2f3a,#1f2229)' : 'linear-gradient(135deg,#e8ebf1,#d9dee7)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: th.muted, fontSize: 12 }}>{label}</div>
);
const Lines = ({ n = 3, th, w = [100, 92, 70] }: { n?: number; th: Theme; w?: number[] }) => (
  <div aria-hidden="true" style={{ display: 'grid', gap: 7 }}>{Array.from({ length: n }).map((_, i) => <div key={i} style={{ height: 8, borderRadius: 4, background: th.soft, width: `${w[i % w.length]}%` }} />)}</div>
);
const Secondary = ({ th, children }: { th: Theme; children: ReactNode }) => (
  <button type="button" tabIndex={-1} style={{ minHeight: 44, padding: '10px 18px', borderRadius: 10, border: `1px solid ${th.border}`, background: 'transparent', color: th.text, fontWeight: 600, fontSize: 15 }}>{children}</button>
);
const Nav = ({ th, brand, right, mobile }: { th: Theme; brand: string; right?: ReactNode; mobile: boolean }) => (
  <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: mobile ? '12px 16px' : '14px 32px', borderBottom: `1px solid ${th.border}`, gap: 12 }}>
    <strong style={{ fontSize: 16, letterSpacing: '-.01em' }}>{brand}</strong>
    {!mobile && <nav aria-hidden="true" style={{ display: 'flex', gap: 22, fontSize: 13, color: th.muted }}><span>Product</span><span>Solutions</span><span>Pricing</span><span>Docs</span></nav>}
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>{right}</div>
  </header>
);
const Field = ({ th, label, onFocus, type = 'text' }: { th: Theme; label: string; onFocus?: () => void; type?: string }) => (
  <label style={{ display: 'grid', gap: 5, fontSize: 13, fontWeight: 500 }}>
    {label}
    <input type={type} onBlur={(e) => e.target.value && onFocus?.()} style={{ height: 44, borderRadius: 8, border: `1px solid ${th.border}`, background: th.page, color: th.text, padding: '0 12px', fontSize: 15 }} />
  </label>
);
const wrap = (mobile: boolean): CSSProperties => ({ padding: mobile ? '20px 16px' : '40px 32px', maxWidth: 1120, margin: '0 auto' });
const h1 = (mobile: boolean): CSSProperties => ({ fontSize: mobile ? 28 : 44, lineHeight: 1.1, letterSpacing: '-.02em', margin: '0 0 14px', fontWeight: 750 });
const Filler = ({ th, mobile, sections = 3 }: { th: Theme; mobile: boolean; sections?: number }) => (
  <>{Array.from({ length: sections }).map((_, i) => (
    <section key={i} style={{ ...wrap(mobile), display: 'grid', gridTemplateColumns: mobile ? '1fr' : '1fr 1fr', gap: 28, alignItems: 'center' }}>
      <div><h3 style={{ fontSize: 20, margin: '0 0 10px' }}>{['Built for how teams actually work', 'Everything in one place', 'Secure by default', 'Loved by 3,000+ teams'][i % 4]}</h3><Lines n={4} th={th} /></div>
      <Img h={mobile ? 140 : 200} th={th} />
    </section>))}</>
);

export const SCENARIOS: Scenario[] = [
  {
    id: 'ecommerce', name: 'E-commerce product page', slots: ['pdp', 'header', 'product-card', 'inline', 'sidebar'], defaultSlot: 'pdp',
    defaults: { headline: 'Merino Crew Sweater', body: 'Soft, breathable merino wool, knitted in Portugal. Machine washable.' },
    render: ({ slot, th, headline, body, competing, mobile, onProduct }) => (
      <>
        <Nav th={th} brand="NORTHWOOL" mobile={mobile} right={<>{slot('header')}<span aria-hidden="true" style={{ fontSize: 13 }}>Bag (0)</span></>} />
        <div style={{ ...wrap(mobile), display: 'grid', gridTemplateColumns: mobile ? '1fr' : '1.1fr 1fr', gap: 36 }}>
          <div style={{ display: 'grid', gap: 10 }}><Img h={mobile ? 320 : 460} th={th} label="Product image" /><div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>{[0, 1, 2, 3].map((i) => <Img key={i} h={70} th={th} r={6} />)}</div></div>
          <div>
            <p style={{ color: th.muted, fontSize: 13, margin: '0 0 6px' }}>Men · Knitwear</p>
            <h1 style={{ ...h1(mobile), fontSize: mobile ? 26 : 32 }}>{headline}</h1>
            <p style={{ fontSize: 20, fontWeight: 650, margin: '0 0 6px' }}>€89.00</p>
            <p style={{ color: th.muted, fontSize: 13, margin: '0 0 18px' }}>★★★★★ 4.8 · 312 reviews</p>
            <p style={{ fontSize: 13, fontWeight: 600, margin: '0 0 8px' }}>Size</p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 20 }}>{['XS', 'S', 'M', 'L', 'XL'].map((s) => <button key={s} type="button" onClick={onProduct} style={{ minWidth: 48, minHeight: 44, borderRadius: 8, border: `1px solid ${th.border}`, background: th.page, color: th.text, fontWeight: 600 }}>{s}</button>)}</div>
            <div style={{ display: 'grid', gap: 10, marginBottom: 20 }}>{slot('pdp')}{competing && <Secondary th={th}>♡ Save to wishlist</Secondary>}</div>
            <p style={{ color: th.muted, fontSize: 14, lineHeight: 1.6 }}>{body}</p>
            {slot('inline')}
          </div>
        </div>
        <section style={wrap(mobile)}><h2 style={{ fontSize: 20 }}>You may also like</h2>
          <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr 1fr' : 'repeat(4,1fr)', gap: 16 }}>{[0, 1, 2, 3].map((i) => <div key={i} style={{ display: 'grid', gap: 8 }}><Img h={160} th={th} /><span style={{ fontSize: 13 }}>Wool Beanie</span><span style={{ fontSize: 13, color: th.muted }}>€29</span>{i === 0 && slot('product-card')}</div>)}</div>
        </section>
        <Filler th={th} mobile={mobile} sections={1} />
      </>
    ),
  },
  {
    id: 'saas', name: 'SaaS landing page', slots: ['hero', 'header', 'inline', 'pricing'], defaultSlot: 'hero',
    defaults: { headline: 'Ship projects without the status meetings', body: 'Plan, track and report in one shared workspace. Set up in minutes, not weeks.' },
    render: ({ slot, th, headline, body, competing, mobile }) => (
      <>
        <Nav th={th} brand="◆ Relay" mobile={mobile} right={<>{!mobile && <span style={{ fontSize: 13 }}>Sign in</span>}{slot('header')}</>} />
        <section style={{ ...wrap(mobile), textAlign: mobile ? 'left' : 'center', paddingTop: mobile ? 32 : 80, paddingBottom: mobile ? 32 : 64 }}>
          <p style={{ display: 'inline-block', fontSize: 12, padding: '4px 10px', borderRadius: 99, background: th.card, color: th.muted, margin: '0 0 18px' }}>New · Automated weekly reports</p>
          <h1 style={{ ...h1(mobile), maxWidth: 760, marginInline: mobile ? 0 : 'auto' }}>{headline}</h1>
          <p style={{ fontSize: mobile ? 16 : 19, color: th.muted, maxWidth: 600, margin: mobile ? '0 0 24px' : '0 auto 28px', lineHeight: 1.5 }}>{body}</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: mobile ? 'flex-start' : 'center', alignItems: 'flex-start', flexWrap: 'wrap' }}>{slot('hero')}{competing && <Secondary th={th}>Watch 2-min demo</Secondary>}</div>
          <div style={{ marginTop: 40 }}><Img h={mobile ? 200 : 380} th={th} label="Product screenshot" /></div>
        </section>
        <section style={{ ...wrap(mobile), display: 'flex', gap: 28, justifyContent: 'center', color: th.muted, fontSize: 14, flexWrap: 'wrap' }}>{['Acme', 'Globex', 'Initech', 'Umbrella', 'Hooli'].map((l) => <span key={l} style={{ fontWeight: 700 }}>{l}</span>)}</section>
        <Filler th={th} mobile={mobile} sections={2} />
        <section style={{ ...wrap(mobile), textAlign: 'center' }}><h2 style={{ fontSize: 26 }}>Ready to try it with your team?</h2><div style={{ display: 'flex', justifyContent: 'center' }}>{slot('inline')}</div></section>
      </>
    ),
  },
  {
    id: 'pricing', name: 'Pricing page', slots: ['pricing', 'header', 'inline'], defaultSlot: 'pricing',
    defaults: { headline: 'Simple pricing that scales with you', body: 'All plans include unlimited projects and 24/7 support.' },
    render: ({ slot, th, headline, body, mobile }) => (
      <>
        <Nav th={th} brand="◆ Relay" mobile={mobile} right={slot('header')} />
        <section style={{ ...wrap(mobile), textAlign: 'center' }}><h1 style={h1(mobile)}>{headline}</h1><p style={{ color: th.muted }}>{body}</p></section>
        <section style={{ ...wrap(mobile), display: 'grid', gridTemplateColumns: mobile ? '1fr' : 'repeat(3,1fr)', gap: 18, paddingTop: 0 }}>
          {[{ n: 'Starter', p: '€0', f: ['3 projects', 'Basic reports'] }, { n: 'Team', p: '€12', f: ['Unlimited projects', 'Automated reports', 'Integrations'], pop: true }, { n: 'Business', p: '€29', f: ['SSO & audit log', 'Advanced permissions', 'Priority support'] }].map((pl) => (
            <div key={pl.n} style={{ border: `${pl.pop ? 2 : 1}px solid ${pl.pop ? th.text : th.border}`, borderRadius: 14, padding: 22, display: 'grid', gap: 12, alignContent: 'start', background: th.page }}>
              {pl.pop && <span style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.06em' }}>Most popular</span>}
              <strong style={{ fontSize: 18 }}>{pl.n}</strong>
              <span><span style={{ fontSize: 34, fontWeight: 750 }}>{pl.p}</span><span style={{ color: th.muted }}> /user/mo</span></span>
              <ul style={{ margin: 0, paddingLeft: 18, color: th.muted, fontSize: 14, lineHeight: 1.8 }}>{pl.f.map((x) => <li key={x}>{x}</li>)}</ul>
              {pl.pop ? slot('pricing') : <Secondary th={th}>{pl.n === 'Starter' ? 'Start free' : 'Contact sales'}</Secondary>}
            </div>))}
        </section>
        <section style={{ ...wrap(mobile) }}><h2 style={{ fontSize: 20 }}>Frequently asked questions</h2>{[0, 1, 2, 3].map((i) => <div key={i} style={{ borderTop: `1px solid ${th.border}`, padding: '16px 0' }}><Lines n={2} th={th} w={[60, 90]} /></div>)}<div>{slot('inline')}</div></section>
      </>
    ),
  },
  {
    id: 'mobile-checkout', name: 'Mobile checkout', slots: ['checkout', 'form', 'inline'], defaultSlot: 'checkout',
    defaults: { headline: 'Checkout', body: 'Review your order and pay securely.' },
    render: ({ slot, th, headline, body, mobile, onField }) => (
      <div style={{ maxWidth: 520, margin: '0 auto' }}>
        <header style={{ padding: '14px 16px', borderBottom: `1px solid ${th.border}`, display: 'flex', justifyContent: 'space-between' }}><strong>{headline}</strong><span style={{ fontSize: 13, color: th.muted }}>🔒 Secure</span></header>
        <div style={{ padding: 16, display: 'grid', gap: 16 }}>
          <p style={{ margin: 0, color: th.muted, fontSize: 14 }}>{body}</p>
          <div style={{ background: th.card, borderRadius: 12, padding: 14, display: 'grid', gap: 10 }}>{[['Merino Crew Sweater (M)', '€89.00'], ['Wool Beanie', '€29.00'], ['Shipping', 'Free'], ['Discount', '−€33.10']].map(([a, b]) => <div key={a} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}><span>{a}</span><span>{b}</span></div>)}<div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: `1px solid ${th.border}`, paddingTop: 10 }}><span>Total</span><span>€84.90</span></div></div>
          <Field th={th} label="Email" type="email" onFocus={onField} />
          <Field th={th} label="Card number" onFocus={onField} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}><Field th={th} label="Expiry" onFocus={onField} /><Field th={th} label="CVC" onFocus={onField} /></div>
          {slot('form')}
          <Lines n={3} th={th} />
          <div>{slot('checkout')}</div>
          {slot('inline')}
          <p style={{ fontSize: 12, color: th.muted, textAlign: 'center' }}>By paying you agree to the Terms of Sale.</p>
          {!mobile && <Lines n={2} th={th} />}
          <div style={{ height: 120 }} />
        </div>
      </div>
    ),
  },
  {
    id: 'registration', name: 'Registration form', slots: ['form', 'header', 'inline'], defaultSlot: 'form',
    defaults: { headline: 'Create your account', body: 'Join 40,000 people planning smarter.' },
    render: ({ slot, th, headline, body, competing, mobile, onField }) => (
      <>
        <Nav th={th} brand="◆ Relay" mobile={mobile} right={<span style={{ fontSize: 13 }}>Already have an account? <u>Sign in</u></span>} />
        <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr' : '1fr 1fr', minHeight: 640 }}>
          <div style={{ padding: mobile ? 20 : 56, display: 'grid', alignContent: 'start', gap: 16, maxWidth: 460 }}>
            <h1 style={{ ...h1(mobile), fontSize: mobile ? 26 : 32 }}>{headline}</h1><p style={{ margin: 0, color: th.muted }}>{body}</p>
            <Field th={th} label="Full name" onFocus={onField} /><Field th={th} label="Work email" type="email" onFocus={onField} /><Field th={th} label="Password" type="password" onFocus={onField} />
            <p style={{ fontSize: 12, color: th.muted, margin: 0 }}>At least 8 characters.</p>
            {slot('form')}
            {competing && <Secondary th={th}>Continue with Google</Secondary>}
            {slot('inline')}
          </div>
          {!mobile && <div style={{ background: th.card, padding: 56, display: 'grid', alignContent: 'center', gap: 18 }}><Img h={260} th={th} /><Lines n={3} th={th} /></div>}
        </div>
      </>
    ),
  },
  {
    id: 'banking', name: 'Banking application', slots: ['onboarding', 'inline', 'empty-state', 'header'], defaultSlot: 'onboarding',
    defaults: { headline: 'A current account that works as hard as you do', body: 'No monthly fee · Instant card freeze · Free transfers in the EU' },
    render: ({ slot, th, headline, body, mobile }) => (
      <div style={{ maxWidth: mobile ? undefined : 520, margin: '0 auto', background: th.page }}>
        <header style={{ padding: '14px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><strong style={{ fontSize: 16 }}>▲ Kuna Bank</strong><span>{slot('header')}</span></header>
        <div style={{ padding: 18, display: 'grid', gap: 18 }}>
          <div style={{ borderRadius: 18, height: 190, background: 'linear-gradient(135deg,#0b4fa8,#1e3a8a)', color: '#fff', padding: 18, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}><span style={{ fontSize: 13, opacity: .8 }}>Personal account</span><span style={{ fontSize: 18, letterSpacing: '.15em' }}>•••• •••• •••• 4821</span></div>
          <h1 style={{ ...h1(true), fontSize: 24 }}>{headline}</h1>
          <p style={{ margin: 0, color: th.muted, lineHeight: 1.5 }}>{body}</p>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 10 }}>{['Open in about 5 minutes with your ID', 'Deposits protected up to €100,000', 'Regulated by the national central bank'].map((x) => <li key={x} style={{ display: 'flex', gap: 10, fontSize: 14 }}><span aria-hidden="true">✓</span>{x}</li>)}</ul>
          <div>{slot('onboarding')}</div>
          {slot('inline')}
          <div style={{ background: th.card, borderRadius: 12, padding: 16 }}>{slot('empty-state') ?? <Lines n={3} th={th} />}</div>
          <Lines n={4} th={th} />
          <div style={{ height: 160 }} />
        </div>
      </div>
    ),
  },
  {
    id: 'paywall', name: 'Subscription paywall', slots: ['inline', 'pricing', 'header'], defaultSlot: 'inline',
    defaults: { headline: 'The quiet revolution in European rail', body: 'You’ve read your 3 free articles this month. Subscribe to keep reading.' },
    render: ({ slot, th, headline, body, competing, mobile }) => (
      <>
        <Nav th={th} brand="The Ledger" mobile={mobile} right={slot('header')} />
        <article style={{ ...wrap(mobile), maxWidth: 720 }}>
          <p style={{ color: th.muted, fontSize: 13 }}>Transport · 8 min read</p>
          <h1 style={{ ...h1(mobile), fontFamily: 'Georgia, serif', fontWeight: 700 }}>{headline}</h1>
          <Img h={mobile ? 180 : 320} th={th} />
          <div style={{ margin: '20px 0', position: 'relative' }}><Lines n={6} th={th} w={[100, 96, 98, 90, 94, 60]} /><div style={{ position: 'absolute', inset: '30% 0 0', background: `linear-gradient(transparent, ${th.page})` }} /></div>
          <div style={{ border: `1px solid ${th.border}`, borderRadius: 14, padding: mobile ? 18 : 28, textAlign: 'center', display: 'grid', gap: 12, justifyItems: 'center' }}>
            <strong style={{ fontSize: 20 }}>Keep reading</strong><p style={{ margin: 0, color: th.muted }}>{body}</p>
            {slot('inline')}{slot('pricing')}
            {competing && <span style={{ fontSize: 14 }}>Already a subscriber? <u>Sign in</u></span>}
          </div>
          <div style={{ height: 300 }} />
        </article>
      </>
    ),
  },
  {
    id: 'dashboard', name: 'Dashboard', slots: ['sidebar', 'header', 'inline', 'empty-state'], defaultSlot: 'header',
    defaults: { headline: 'Overview', body: 'Revenue is up 12% compared with last month.' },
    render: ({ slot, th, headline, body, mobile }) => (
      <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr' : '220px 1fr', minHeight: 760 }}>
        {!mobile && <aside style={{ borderRight: `1px solid ${th.border}`, padding: 18, display: 'grid', alignContent: 'start', gap: 6, background: th.card }}><strong style={{ marginBottom: 14 }}>◆ Relay</strong>{['Overview', 'Projects', 'Reports', 'Team', 'Settings'].map((x, i) => <span key={x} style={{ padding: '8px 10px', borderRadius: 6, background: i === 0 ? th.soft : 'transparent', fontSize: 14 }}>{x}</span>)}<div style={{ marginTop: 24 }}>{slot('sidebar')}</div></aside>}
        <main style={{ padding: mobile ? 16 : 28, display: 'grid', alignContent: 'start', gap: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}><h1 style={{ fontSize: 22, margin: 0 }}>{headline}</h1>{slot('header')}</div>
          <p style={{ margin: 0, color: th.muted }}>{body}</p>
          <div style={{ display: 'grid', gridTemplateColumns: mobile ? '1fr 1fr' : 'repeat(4,1fr)', gap: 14 }}>{['€48.2k', '1,284', '3.9%', '22 min'].map((v, i) => <div key={i} style={{ border: `1px solid ${th.border}`, borderRadius: 10, padding: 14 }}><span style={{ fontSize: 12, color: th.muted }}>{['Revenue', 'Active users', 'Conversion', 'Avg. session'][i]}</span><div style={{ fontSize: 22, fontWeight: 700 }}>{v}</div></div>)}</div>
          <Img h={240} th={th} label="Chart" />
          {slot('inline')}
          <div style={{ border: `1px dashed ${th.border}`, borderRadius: 10, padding: 24, textAlign: 'center' }}>{slot('empty-state') ?? <Lines n={2} th={th} w={[50, 30]} />}</div>
          {mobile && slot('sidebar')}
          <Lines n={5} th={th} />
        </main>
      </div>
    ),
  },
  {
    id: 'onboarding', name: 'Onboarding flow', slots: ['onboarding', 'inline'], defaultSlot: 'onboarding',
    defaults: { headline: 'Bring your team along', body: 'Projects move faster with everyone in one place. You can invite people later too.' },
    render: ({ slot, th, headline, body, mobile, onStep }) => (
      <div style={{ maxWidth: 560, margin: '0 auto', padding: mobile ? 20 : 48, display: 'grid', gap: 22 }}>
        <div aria-hidden="true" style={{ display: 'flex', gap: 6 }}>{[0, 1, 2, 3].map((i) => <div key={i} onClick={onStep} style={{ flex: 1, height: 4, borderRadius: 4, background: i < 2 ? th.text : th.soft }} />)}</div>
        <span style={{ fontSize: 13, color: th.muted }}>Step 2 of 4</span>
        <Img h={mobile ? 180 : 240} th={th} label="Illustration" />
        <h1 style={{ ...h1(mobile), fontSize: mobile ? 24 : 30 }}>{headline}</h1>
        <p style={{ margin: 0, color: th.muted, lineHeight: 1.5 }}>{body}</p>
        <Field th={th} label="Email addresses" onFocus={onStep} />
        <div style={{ display: 'grid', gap: 10 }}>{slot('onboarding')}{slot('inline')}<button type="button" onClick={onStep} style={{ background: 'none', border: 0, color: th.muted, fontSize: 14, minHeight: 44 }}>Skip for now</button></div>
        <div style={{ height: 200 }} />
      </div>
    ),
  },
  {
    id: 'promo', name: 'Promotional modal host', slots: ['inline', 'hero'], defaultSlot: 'inline',
    defaults: { headline: 'Winter collection', body: 'Warm layers for cold days. Explore the new arrivals.' },
    render: ({ slot, th, headline, body, mobile }) => (
      <>
        <Nav th={th} brand="NORTHWOOL" mobile={mobile} />
        <section style={{ ...wrap(mobile) }}><Img h={mobile ? 260 : 420} th={th} label="Campaign image" /><h1 style={{ ...h1(mobile), marginTop: 22 }}>{headline}</h1><p style={{ color: th.muted }}>{body}</p>{slot('hero')}</section>
        <section style={{ ...wrap(mobile), display: 'grid', gridTemplateColumns: mobile ? '1fr 1fr' : 'repeat(4,1fr)', gap: 16 }}>{Array.from({ length: 8 }).map((_, i) => <div key={i} style={{ display: 'grid', gap: 6 }}><Img h={180} th={th} /><Lines n={2} th={th} w={[70, 30]} /></div>)}</section>
        <section style={wrap(mobile)}>{slot('inline')}</section>
        <Filler th={th} mobile={mobile} sections={1} />
      </>
    ),
  },
  {
    id: 'leadgen', name: 'Lead generation form', slots: ['form', 'hero', 'sidebar', 'inline'], defaultSlot: 'form',
    defaults: { headline: 'The 2026 Checkout UX Checklist', body: '42 practical checks your team can run in an afternoon. Free PDF.' },
    render: ({ slot, th, headline, body, competing, mobile, onField }) => (
      <>
        <Nav th={th} brand="◆ Relay Research" mobile={mobile} />
        <section style={{ ...wrap(mobile), display: 'grid', gridTemplateColumns: mobile ? '1fr' : '1.2fr 1fr', gap: 40, alignItems: 'start' }}>
          <div><h1 style={h1(mobile)}>{headline}</h1><p style={{ color: th.muted, fontSize: 17, lineHeight: 1.5 }}>{body}</p>{slot('hero')}<Img h={mobile ? 200 : 300} th={th} label="Report cover" /><blockquote style={{ margin: '20px 0 0', padding: 16, background: th.card, borderRadius: 10, fontSize: 14 }}>“We fixed 9 issues in a week.” <span style={{ color: th.muted }}>— Head of Product, Globex</span></blockquote></div>
          <div style={{ border: `1px solid ${th.border}`, borderRadius: 14, padding: 22, display: 'grid', gap: 14 }}>
            <strong>Get the checklist</strong>
            <Field th={th} label="Work email" type="email" onFocus={onField} /><Field th={th} label="Company" onFocus={onField} />
            {slot('form')}{competing && <Secondary th={th}>Preview first 5 pages</Secondary>}
            <p style={{ fontSize: 12, color: th.muted, margin: 0 }}>We’ll only use your email to send the report.</p>
            {slot('sidebar')}
          </div>
        </section>
        <Filler th={th} mobile={mobile} sections={2} />
        <section style={wrap(mobile)}>{slot('inline')}</section>
      </>
    ),
  },
  {
    id: 'empty', name: 'Empty state', slots: ['empty-state', 'header', 'inline'], defaultSlot: 'empty-state',
    defaults: { headline: 'No projects yet', body: 'Projects keep tasks, files and updates together. Create one to get started, or import from another tool.' },
    render: ({ slot, th, headline, body, competing, mobile }) => (
      <div style={{ minHeight: 720 }}>
        <Nav th={th} brand="◆ Relay" mobile={mobile} right={slot('header')} />
        <div style={{ display: 'grid', justifyItems: 'center', textAlign: 'center', padding: mobile ? '64px 20px' : '110px 32px', gap: 14 }}>
          <div aria-hidden="true" style={{ width: 72, height: 72, borderRadius: 18, background: th.card, display: 'grid', placeItems: 'center', fontSize: 30 }}>▢</div>
          <h1 style={{ fontSize: 22, margin: 0 }}>{headline}</h1><p style={{ margin: 0, maxWidth: 420, color: th.muted, lineHeight: 1.5 }}>{body}</p>
          <div style={{ display: 'flex', gap: 10, marginTop: 8, flexWrap: 'wrap', justifyContent: 'center' }}>{slot('empty-state')}{competing && <Secondary th={th}>Import projects</Secondary>}</div>
          {slot('inline')}
        </div>
        <div style={{ height: 300 }} />
      </div>
    ),
  },
];

export const OVERLAY_PLACEMENTS: Placement[] = ['modal', 'sticky-footer', 'fab', 'notification'];
