// "Audit an existing paywall": answer quick questions about a live page and get it scored.
import { useState, type ReactNode } from 'react';
import { DEFAULT_ANSWERS, answersToPaywall, parsePlans, type AuditAnswers } from '../../paywall/audit';
import type { Evidence } from '../../live/analyze';
import { MARKET_LABEL, type Market, type Paywall, type PaymentMethod, type ExperienceKind } from '../../paywall/types';
import { Btn, Modal, Select, Text, Toggle, Segmented } from '../ui';

const Sec = ({ n, title, children }: { n: number; title: string; children: ReactNode }) => (
  <fieldset className="space-y-3 rounded-lg border border-border p-3">
    <legend className="px-1 text-xs font-semibold text-foreground">{n}. {title}</legend>
    {children}
  </fieldset>
);
function Count({ label, value, onChange, max = 30, hint }: { label: string; value: number; onChange: (v: number) => void; max?: number; hint?: string }) {
  return (
    <label className="block text-2xs font-medium text-muted-foreground">{label}
      <input type="number" min={0} max={max} value={value} onChange={(e) => onChange(Math.max(0, Math.min(max, Math.round(Number(e.target.value) || 0))))} className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs tabular-nums text-foreground" />
      {hint && <span className="mt-0.5 block text-2xs font-normal text-muted-foreground">{hint}</span>}
    </label>
  );
}
const PAYS: { id: PaymentMethod; label: string }[] = [{ id: 'card', label: 'Card' }, { id: 'paypal', label: 'PayPal' }, { id: 'apple-pay', label: 'Apple Pay' }, { id: 'google-pay', label: 'Google Pay' }, { id: 'sepa', label: 'SEPA' }, { id: 'klarna', label: 'Klarna' }];

export function AuditWizard({ onClose, onCreate, initial, evidence, title = 'Audit an existing paywall', intro }: { onClose: () => void; onCreate: (p: Paywall) => void; initial?: Partial<AuditAnswers>; evidence?: Evidence[]; title?: string; intro?: string }) {
  const [a, setA] = useState<AuditAnswers>({ ...DEFAULT_ANSWERS, ...initial });
  const set = <K extends keyof AuditAnswers>(k: K, v: AuditAnswers[K]) => setA((x) => ({ ...x, [k]: v }));
  const plans = parsePlans(a.plans);
  const yesNo = (k: keyof AuditAnswers, label: string, hint?: string) => <Toggle label={label} hint={hint} checked={a[k] as boolean} onChange={(v) => set(k, v as never)} />;
  return (
    <Modal size="xl" title={title} onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={() => onCreate(answersToPaywall(a))}>Score it</Btn></>}>
      <p className="mb-3 text-sm leading-relaxed text-subtle-foreground">{intro ?? 'Open the paywall you want to check (yours or a competitor’s) and answer what you see. The app rebuilds it as a design and scores every decision. The result is only as accurate as your answers; anything you skip uses a neutral default.'}</p>
      {evidence && (() => {
        const check = evidence.filter((e) => e.status !== 'found');
        return check.length ? <p className="mb-3 rounded-md bg-warning-50 p-2 text-xs text-warning-text border border-warning-200"><strong>Check these against the page:</strong> {check.map((e) => e.label).join(', ')}.</p> : null;
      })()}
      <div className="grid max-h-[62vh] gap-3 overflow-y-auto pr-1 md:grid-cols-2">
        <Sec n={1} title="The page">
          <Text label="Name" value={a.name} onChange={(v) => set('name', v)} placeholder="e.g. Competitor X pricing" />
          <Select label="Type" value={a.kind} onChange={(v: ExperienceKind) => set('kind', v)} options={[{ value: 'saas-paywall', label: 'SaaS pricing page' }, { value: 'app-paywall', label: 'Mobile app paywall' }, { value: 'content-paywall', label: 'Content paywall' }, { value: 'freemium-upgrade', label: 'Upgrade prompt' }, { value: 'ecommerce-checkout', label: 'Shop checkout' }]} />
          <Segmented label="Seen on" value={a.device} onChange={(v) => set('device', v)} options={[{ value: 'desktop', label: 'Desktop' }, { value: 'mobile', label: 'Mobile' }]} />
          <Select label="Sold in" value={a.market} onChange={(v: Market) => set('market', v)} options={(Object.keys(MARKET_LABEL) as Market[]).map((m) => ({ value: m, label: MARKET_LABEL[m] }))} />
          <Text label="Headline" value={a.headline} onChange={(v) => set('headline', v)} placeholder="Copy it from the page" />
          <Count label="Benefits listed above the plans" value={a.benefits} max={10} onChange={(v) => set('benefits', v)} />
        </Sec>
        <Sec n={2} title="Plans & prices">
          <Text label="Plans and prices" value={a.plans} onChange={(v) => set('plans', v)} hint={`Like “Starter: Free, Team: 12, Business: 27”. Read as: ${plans.map((x) => `${x.name} ${x.price ? `${a.currency}${x.price}` : 'free'}`).join(' · ') || 'nothing yet'}`} />
          <div className="grid grid-cols-2 gap-2">
            <Text label="Currency symbol" value={a.currency} onChange={(v) => set('currency', v)} />
            <Select label="Recommended plan" value={String(a.recommended)} onChange={(v) => set('recommended', Number(v))} options={[{ value: '-1', label: 'None' }, ...plans.map((x, i) => ({ value: String(i), label: x.name }))]} />
          </div>
          <Select label="Billing" value={a.billing} onChange={(v) => set('billing', v)} options={[{ value: 'both', label: 'Monthly and annual toggle' }, { value: 'monthly', label: 'Monthly only' }, { value: 'annual', label: 'Annual only' }, { value: 'one-time', label: 'One-time price' }]} />
          {a.billing === 'both' && yesNo('savingsShown', 'Annual saving is shown')}
          <Count label="Free trial (days)" value={a.trialDays} max={90} onChange={(v) => set('trialDays', v)} />
          <Segmented label="Feature lists per plan" value={a.featureLines} onChange={(v) => set('featureLines', v)} options={[{ value: 'none', label: 'None' }, { value: 'few', label: '2–6 lines' }, { value: 'many', label: '10+ lines' }]} />
          {yesNo('comparisonTable', 'Has a comparison table')}
          <Text label="Main button label" value={a.ctaLabel} onChange={(v) => set('ctaLabel', v)} />
        </Sec>
        <Sec n={3} title="Trust & honesty">
          {yesNo('renewalTermsVisible', 'Renewal price and date shown near the button')}
          <Select label="Discount" value={a.discount} onChange={(v) => set('discount', v)} options={[{ value: 'none', label: 'None' }, { value: 'real-deadline', label: 'With a real end date' }, { value: 'countdown-no-deadline', label: 'Countdown that seems to reset / no real end' }]} />
          <Select label="Extra fees (shipping, service, tax)" value={a.fees} onChange={(v) => set('fees', v)} options={[{ value: 'none', label: 'None' }, { value: 'upfront', label: 'Shown next to the price' }, { value: 'late', label: 'Only appear in checkout' }]} />
          <Select label="Testimonials" value={a.testimonials} onChange={(v) => set('testimonials', v)} options={[{ value: 'none', label: 'None' }, { value: 'real', label: 'Named, real-looking customers' }, { value: 'unverified', label: 'Anonymous or can’t be checked' }]} />
          <Select label="Usage claim (“used by 10,000 teams”)" value={a.socialProof} onChange={(v) => set('socialProof', v)} options={[{ value: 'none', label: 'None' }, { value: 'verified', label: 'Specific and believable' }, { value: 'unverified', label: 'Vague or unverifiable' }]} />
          <Count label="Money-back guarantee (days)" value={a.guaranteeDays} max={365} onChange={(v) => set('guaranteeDays', v)} />
          {yesNo('cancelAnytimeClaim', 'Says “cancel anytime”')}
          <Select label="How cancelling works (if you know)" value={a.cancelFlow} onChange={(v) => set('cancelFlow', v)} options={[{ value: 'one-click', label: 'Online, in a click or two' }, { value: 'multi-step', label: 'Several steps / retention offers' }, { value: 'contact-support', label: 'Must contact support' }]} />
          <Select label="Way to say no" value={a.decline} onChange={(v) => set('decline', v)} options={[{ value: 'neutral', label: 'Neutral (“Not now”)' }, { value: 'guilt', label: 'Guilt-trip (“No, I like paying more”)' }, { value: 'none', label: 'None' }]} />
        </Sec>
        <Sec n={4} title="Checkout & design">
          <Count label="Checkout steps after choosing a plan" value={a.checkoutSteps} max={6} onChange={(v) => set('checkoutSteps', Math.max(1, v))} />
          {yesNo('accountRequired', 'Must create an account to buy')}
          <div>
            <div className="mb-1 text-2xs font-medium text-muted-foreground">Payment methods</div>
            <div className="flex flex-wrap gap-1.5">{PAYS.map((m) => { const on = a.payments.includes(m.id); return <button key={m.id} type="button" aria-pressed={on} onClick={() => set('payments', on ? a.payments.filter((x) => x !== m.id) : [...a.payments, m.id])} className={`rounded-md border px-2 py-1 text-xs ${on ? 'border-accent-400 bg-accent-100 text-primary-text' : 'border-border text-subtle-foreground'}`}>{m.label}</button>; })}</div>
          </div>
          {yesNo('walletsFirst', 'Apple / Google Pay shown first')}
          {yesNo('preselectedAddOn', 'A paid extra is ticked by default')}
          <Count label="Optional extra form fields" value={a.extraFields} max={8} onChange={(v) => set('extraFields', v)} />
          {yesNo('inlineValidation', 'Errors appear while typing')}
          {yesNo('orderSummary', 'Order summary visible')}
          {yesNo('lowContrast', 'Some text is hard to read (light grey)')}
        </Sec>
      </div>
    </Modal>
  );
}
