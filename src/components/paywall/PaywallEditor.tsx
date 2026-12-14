// Properties panels for the paywall studio. One section is shown at a time.
import { lazy, Suspense, useId, useState, type ReactNode } from 'react';
const ButtonEditor = lazy(() => import('./ButtonEditor').then((m) => ({ default: m.ButtonEditor })));
import { MARKET_LABEL, type Paywall, type Plan, type BadgeKind, type PaymentMethod, type StepKind, type Segment, type Channel, type ExperienceKind, type PricingModel, type Market } from '../../paywall/types';
import { Text, Select, Range, Color, Toggle, Segmented, Btn, Icon, I, cx } from '../ui';
import { uid, mergeCTA } from '../../engine/defaults';
import { segmentLabel } from '../../paywall/model';
import { REGION_PRESETS, newRegion, convertPrices } from '../../paywall/regions';
import { flattenTokens, matchTokens, applyTokens } from '../../paywall/tokensImport';
import { syncButtonToAccent } from '../../paywall/templates';
import { contrast } from '../../engine/color';

export type SectionId = 'basics' | 'plans' | 'pricing' | 'copy' | 'features' | 'trust' | 'checkout' | 'style' | 'audience';
export const SECTIONS: { id: SectionId; label: string; hint: string; icon: string }[] = [
  { id: 'basics', label: 'Experience', hint: 'Type, platform, model', icon: 'M4 5h16v14H4zM4 9h16' },
  { id: 'plans', label: 'Plans', hint: 'Tiers, prices, trials', icon: 'M4 6h5v12H4zM10 4h5v16h-5zM16 8h4v10h-4z' },
  { id: 'pricing', label: 'Pricing', hint: 'Billing, discounts, fees', icon: 'M12 3v18M17 7H9.5a2.5 2.5 0 0 0 0 5h5a2.5 2.5 0 0 1 0 5H7' },
  { id: 'copy', label: 'Headline & copy', hint: 'Message and value', icon: 'M5 6h14M5 12h10M5 18h7' },
  { id: 'features', label: 'Comparison table', hint: 'Feature rows', icon: 'M4 5h16v14H4zM4 10h16M10 5v14' },
  { id: 'trust', label: 'Trust', hint: 'Proof, guarantees, terms', icon: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' },
  { id: 'checkout', label: 'Checkout', hint: 'Steps and payment', icon: 'M3 5h2l2 11h11l2-8H6M9 20a1 1 0 1 0 0-.01M17 20a1 1 0 1 0 0-.01' },
  { id: 'style', label: 'Style', hint: 'Layout, colour, motion', icon: 'M12 3a9 9 0 1 0 0 18c1 0 1.5-.7 1.5-1.5 0-1.3 1-2 2-2H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z' },
  { id: 'audience', label: 'Audience', hint: 'Channel & behaviour variations', icon: 'M16 19v-1a4 4 0 0 0-8 0v1M12 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6M21 19v-1a3 3 0 0 0-2-2.8M17 5.2a3 3 0 0 1 0 5.6' },
];

type Up = (fn: (p: Paywall) => Paywall, key?: string) => void;

function Num({ label, value, onChange, min = 0, max, step = 1, prefix, hint }: { label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; prefix?: string; hint?: string }) {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-2xs font-medium text-muted-foreground">{label}</label>
      <div className="flex items-center rounded-md border border-border bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-ring/30">
        {prefix && <span className="pl-2 text-xs text-muted-foreground">{prefix}</span>}
        <input id={id} type="number" inputMode="decimal" className="w-full bg-transparent px-2 py-1.5 text-xs tabular-nums text-foreground focus:outline-none" value={Number.isFinite(value) ? value : 0} min={min} max={max} step={step} onChange={(e) => onChange(Math.max(min, Number(e.target.value) || 0))} />
      </div>
      {hint && <p className="text-2xs text-muted-foreground">{hint}</p>}
    </div>
  );
}
const Lines = ({ label, value, onChange, hint, rows = 4 }: { label: string; value: string[]; onChange: (v: string[]) => void; hint?: string; rows?: number }) => {
  const id = useId();
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-2xs font-medium text-muted-foreground">{label}</label>
      <textarea id={id} rows={rows} className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/30" value={value.join('\n')} onChange={(e) => onChange(e.target.value.split('\n'))} onBlur={(e) => onChange(e.target.value.split('\n').map((x) => x.trim()).filter(Boolean))} />
      <p className="text-2xs text-muted-foreground">{hint ?? 'One per line.'}</p>
    </div>
  );
};
const Group = ({ title, children, note }: { title: string; children: ReactNode; note?: ReactNode }) => (
  <fieldset className="space-y-3 rounded-lg border border-border p-3">
    <legend className="px-1 text-xs font-semibold text-subtle-foreground">{title}</legend>
    {note && <div className="text-2xs leading-relaxed text-muted-foreground">{note}</div>}
    {children}
  </fieldset>
);
const Note = ({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' }) => (
  <p className={cx('rounded-md px-2.5 py-2 text-2xs leading-relaxed', tone === 'warn' ? 'bg-warning-50 text-warning-text' : 'bg-muted text-subtle-foreground')}>{children}</p>
);

const KIND: { value: ExperienceKind; label: string }[] = [
  { value: 'saas-paywall', label: 'SaaS pricing page' }, { value: 'app-paywall', label: 'Mobile app paywall' }, { value: 'content-paywall', label: 'Content / subscription paywall' },
  { value: 'freemium-upgrade', label: 'Freemium upgrade prompt' }, { value: 'ecommerce-checkout', label: 'E-commerce checkout' },
];
const MODEL: { value: PricingModel; label: string }[] = [{ value: 'subscription', label: 'Subscription' }, { value: 'freemium', label: 'Freemium + paid tiers' }, { value: 'lifetime', label: 'Lifetime licence' }, { value: 'one-time', label: 'One-time purchase' }];
const BADGES: { id: BadgeKind; label: string }[] = [{ id: 'secure-payment', label: 'Secure payment' }, { id: 'money-back', label: 'Money-back guarantee' }, { id: 'cancel-anytime', label: 'Cancel anytime' }, { id: 'privacy', label: 'Privacy protected' }, { id: 'support', label: 'Human support' }, { id: 'reviews', label: 'Customer reviews' }];
const PAYS: { id: PaymentMethod; label: string }[] = [{ id: 'card', label: 'Card' }, { id: 'paypal', label: 'PayPal' }, { id: 'apple-pay', label: 'Apple Pay' }, { id: 'google-pay', label: 'Google Pay' }, { id: 'sepa', label: 'SEPA debit' }, { id: 'klarna', label: 'Klarna (pay later)' }];
const STEP: Record<StepKind, string> = { account: 'Create account', contact: 'Contact details', shipping: 'Shipping address', billing: 'Billing address', payment: 'Payment', review: 'Review & confirm' };
const CHANNELS: { value: Channel; label: string }[] = [{ value: 'any', label: 'Any channel' }, { value: 'organic', label: 'Organic search' }, { value: 'paid-search', label: 'Paid search' }, { value: 'paid-social', label: 'Paid social' }, { value: 'email', label: 'Email' }, { value: 'referral', label: 'Referral' }, { value: 'app-store', label: 'App store' }, { value: 'direct', label: 'Direct' }];

const toggleIn = <T,>(arr: T[], v: T, on: boolean) => (on ? (arr.includes(v) ? arr : [...arr, v]) : arr.filter((x) => x !== v));

export function SectionPanel({ id, p, up }: { id: SectionId; p: Paywall; up: Up }) {
  switch (id) {
    case 'basics': return <Basics p={p} up={up} />;
    case 'plans': return <Plans p={p} up={up} />;
    case 'pricing': return <Pricing p={p} up={up} />;
    case 'copy': return <CopyPanel p={p} up={up} />;
    case 'features': return <Features p={p} up={up} />;
    case 'trust': return <TrustPanel p={p} up={up} />;
    case 'checkout': return <CheckoutPanel p={p} up={up} />;
    case 'style': return <StylePanel p={p} up={up} />;
    case 'audience': return <Audience p={p} up={up} />;
  }
}

function Basics({ p, up }: { p: Paywall; up: Up }) {
  return (
    <div className="space-y-3">
      <Text label="Design name" value={p.name} onChange={(v) => up((x) => ({ ...x, name: v }), 'name')} />
      <Select label="What are you designing?" value={p.kind} onChange={(v) => up((x) => ({ ...x, kind: v }))} options={KIND} />
      <Select label="Where does it appear?" value={p.platform} onChange={(v) => up((x) => ({ ...x, platform: v, cta: mergeCTA(x.cta, { context: { platform: v } }) }))} options={[{ value: 'saas', label: 'Web app (SaaS)' }, { value: 'desktop-web', label: 'Website (desktop)' }, { value: 'mobile-web', label: 'Website (mobile)' }, { value: 'native-mobile', label: 'Mobile app' }, { value: 'ecommerce', label: 'Online shop' }, { value: 'tablet', label: 'Tablet' }]} />
      <Select label="Pricing model" value={p.pricing.model} onChange={(v) => up((x) => ({ ...x, pricing: { ...x.pricing, model: v } }))} options={MODEL} />
      <Select label="Where do you sell?" value={p.market ?? 'global'} onChange={(v: Market) => up((x) => ({ ...x, market: v }))} options={(Object.keys(MARKET_LABEL) as Market[]).map((m) => ({ value: m, label: MARKET_LABEL[m] }))} hint="The ethics check then cites that market’s consumer rules" />
      <Segmented label="Currency" value={p.pricing.currency} onChange={(v) => up((x) => ({ ...x, pricing: { ...x.pricing, currency: v } }))} options={[{ value: '€', label: '€ EUR' }, { value: '$', label: '$ USD' }, { value: '£', label: '£ GBP' }]} />
      <Note>The platform affects mobile checks and which layouts are recommended. Use the device switch above the canvas to preview other screen sizes.</Note>
    </div>
  );
}

function Plans({ p, up }: { p: Paywall; up: Up }) {
  const [open, setOpen] = useState<string | null>(p.plans.find((x) => x.highlight)?.id ?? p.plans[0]?.id ?? null);
  const setPlan = (id: string, patch: Partial<Plan>, key?: string) => up((x) => ({ ...x, plans: x.plans.map((pl) => (pl.id === id ? { ...pl, ...patch } : pl)) }), key);
  const move = (i: number, d: number) => up((x) => { const a = [...x.plans]; const j = i + d; if (j < 0 || j >= a.length) return x; [a[i], a[j]] = [a[j], a[i]]; return { ...x, plans: a }; });
  const add = () => { const n: Plan = { id: uid(), name: `Plan ${p.plans.length + 1}`, tagline: '', monthly: 10, annual: 100, lifetime: 0, trialDays: 0, features: [], highlight: false, badge: '', ctaLabel: 'Choose plan', compareAt: 0, priorLowest30d: 0 }; up((x) => ({ ...x, plans: [...x.plans, n] })); setOpen(n.id); };
  const lifetime = p.pricing.model === 'lifetime' || p.pricing.model === 'one-time';
  return (
    <div className="space-y-2">
      <Select label="Pre-selected plan" value={p.pricing.defaultPlanId || p.plans[0]?.id || ''} onChange={(v) => up((x) => ({ ...x, pricing: { ...x.pricing, defaultPlanId: v } }))} options={p.plans.map((x) => ({ value: x.id, label: x.name }))} />
      {p.plans.map((pl, i) => (
        <div key={pl.id} className={cx('rounded-lg border', open === pl.id ? 'border-accent-400' : 'border-border')}>
          <div className="flex items-center gap-1 px-2 py-1.5">
            <button type="button" aria-expanded={open === pl.id} onClick={() => setOpen(open === pl.id ? null : pl.id)} className="flex min-h-[28px] flex-1 items-center gap-2 rounded text-left text-xs font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <span>{pl.name || 'Untitled'}</span>
              {pl.highlight && <span className="rounded bg-accent-100 px-1.5 text-2xs font-semibold text-primary-text">Recommended</span>}
              <span className="ml-auto font-normal tabular-nums text-muted-foreground">{lifetime ? `${p.pricing.currency}${pl.lifetime}` : pl.monthly || pl.annual ? `${p.pricing.currency}${pl.monthly || (pl.annual / 12).toFixed(2)}/mo` : 'Free'}</span>
            </button>
            <Btn size="xs" variant="ghost" aria-label={`Move ${pl.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</Btn>
            <Btn size="xs" variant="ghost" aria-label={`Move ${pl.name} down`} disabled={i === p.plans.length - 1} onClick={() => move(i, 1)}>↓</Btn>
          </div>
          {open === pl.id && (
            <div className="space-y-3 border-t border-border p-3">
              <div className="grid grid-cols-2 gap-2">
                <Text label="Name" value={pl.name} onChange={(v) => setPlan(pl.id, { name: v }, `pn${pl.id}`)} />
                <Text label="Badge" value={pl.badge} placeholder="e.g. Most popular" onChange={(v) => setPlan(pl.id, { badge: v }, `pb${pl.id}`)} />
              </div>
              <Text label="Who it’s for" value={pl.tagline} onChange={(v) => setPlan(pl.id, { tagline: v }, `pt${pl.id}`)} />
              {lifetime ? <Num label="Price (one-off)" prefix={p.pricing.currency} value={pl.lifetime} step={0.01} onChange={(v) => setPlan(pl.id, { lifetime: v }, `pl${pl.id}`)} /> : (
                <div className="grid grid-cols-2 gap-2">
                  <Num label="Monthly price" prefix={p.pricing.currency} value={pl.monthly} step={0.01} onChange={(v) => setPlan(pl.id, { monthly: v }, `pm${pl.id}`)} hint="0 = free / not offered" />
                  <Num label="Annual price (per year)" prefix={p.pricing.currency} value={pl.annual} step={0.01} onChange={(v) => setPlan(pl.id, { annual: v }, `pa${pl.id}`)} />
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Num label="Free trial (days)" value={pl.trialDays} max={90} onChange={(v) => setPlan(pl.id, { trialDays: v }, `ptd${pl.id}`)} />
                <Text label="Button label" value={pl.ctaLabel} onChange={(v) => setPlan(pl.id, { ctaLabel: v }, `pc${pl.id}`)} />
              </div>
              <Toggle label="Recommend this plan" hint="Highlighted with your accent colour" checked={pl.highlight} onChange={(v) => up((x) => ({ ...x, plans: x.plans.map((y) => ({ ...y, highlight: y.id === pl.id ? v : v ? false : y.highlight })) }))} />
              <Lines label="What’s included" value={pl.features} onChange={(v) => setPlan(pl.id, { features: v }, `pf${pl.id}`)} />
              <details className="rounded-md bg-card-2 p-2">
                <summary className="cursor-pointer text-2xs font-medium text-subtle-foreground">Reference (“was”) price</summary>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Num label="Was price" prefix={p.pricing.currency} value={pl.compareAt} step={0.01} onChange={(v) => setPlan(pl.id, { compareAt: v }, `pw${pl.id}`)} hint="0 = none" />
                  <Num label="Lowest price, last 30 days" prefix={p.pricing.currency} value={pl.priorLowest30d} step={0.01} onChange={(v) => setPlan(pl.id, { priorLowest30d: v }, `pp${pl.id}`)} />
                </div>
                <p className="mt-2 text-2xs text-muted-foreground">For goods sold in the EU, an announced price reduction must use the lowest price of the prior 30 days as the reference (Directive 2019/2161, Art. 6a). Entering it lets the checker verify your claim.</p>
              </details>
              <Btn size="xs" variant="danger" disabled={p.plans.length <= 1} onClick={() => up((x) => ({ ...x, plans: x.plans.filter((y) => y.id !== pl.id), pricing: { ...x.pricing, defaultPlanId: x.pricing.defaultPlanId === pl.id ? x.plans.find((y) => y.id !== pl.id)!.id : x.pricing.defaultPlanId } }))}><Icon d={I.trash} size={12} /> Remove plan</Btn>
            </div>
          )}
        </div>
      ))}
      <Btn size="sm" onClick={add}><Icon d={I.plus} size={12} /> Add plan</Btn>
    </div>
  );
}

function Pricing({ p, up }: { p: Paywall; up: Up }) {
  const pr = p.pricing, d = pr.discount;
  const set = (patch: Partial<typeof pr>, key?: string) => up((x) => ({ ...x, pricing: { ...x.pricing, ...patch } }), key);
  const setD = (patch: Partial<typeof d>, key?: string) => up((x) => ({ ...x, pricing: { ...x.pricing, discount: { ...x.pricing.discount, ...patch } } }), key);
  return (
    <div className="space-y-3">
      {(pr.model === 'subscription' || pr.model === 'freemium') && (
        <Group title="Billing">
          <Toggle label="Offer monthly billing" checked={pr.periods.includes('monthly')} onChange={(v) => set({ periods: toggleIn(pr.periods, 'monthly', v).length ? toggleIn(pr.periods, 'monthly', v) : pr.periods })} />
          <Toggle label="Offer annual billing" checked={pr.periods.includes('annual')} onChange={(v) => set({ periods: toggleIn(pr.periods, 'annual', v).length ? toggleIn(pr.periods, 'annual', v) : pr.periods })} />
          {pr.periods.length > 1 && <Segmented label="Default period" value={pr.defaultPeriod} onChange={(v) => set({ defaultPeriod: v })} options={[{ value: 'monthly', label: 'Monthly first' }, { value: 'annual', label: 'Annual first' }]} />}
          <Toggle label="Show annual savings" hint="Calculated from your prices, never typed in" checked={pr.showAnnualSavings} onChange={(v) => set({ showAnnualSavings: v })} />
          <Toggle label="Show price per day" hint="Total stays visible" checked={pr.perDayFraming} onChange={(v) => set({ perDayFraming: v })} />
        </Group>
      )}
      <Group title="Taxes & fees">
        <Toggle label="Prices include tax (VAT)" checked={pr.taxIncluded} onChange={(v) => set({ taxIncluded: v })} />
        <Num label="Extra fees (shipping, service)" prefix={pr.currency} value={pr.fees} step={0.01} onChange={(v) => set({ fees: v }, 'fees')} />
        {pr.fees > 0 && <Toggle label="Show fees from the start" hint="Late fees are the top abandonment reason" checked={pr.feesShownUpfront} onChange={(v) => set({ feesShownUpfront: v })} />}
      </Group>
      <Regions p={p} up={up} />
      <Group title="Discount">
        <Toggle label="Run a discount" checked={d.enabled} onChange={(v) => setD({ enabled: v })} />
        {d.enabled && <>
          <div className="grid grid-cols-2 gap-2">
            <Num label="Percent off" value={d.percent} max={90} onChange={(v) => setD({ percent: v }, 'dp')} />
            <Text label="Label" value={d.label} onChange={(v) => setD({ label: v }, 'dl')} />
          </div>
          <div className="space-y-1">
            <label htmlFor="pw-deadline" className="block text-2xs font-medium text-muted-foreground">Ends on</label>
            <input id="pw-deadline" type="date" className="w-full rounded-md border border-border bg-card px-2 py-1.5 text-xs text-foreground" value={d.deadline} onChange={(e) => setD({ deadline: e.target.value })} />
          </div>
          <Toggle label="The deadline is real and enforced" hint="The offer really ends then" checked={d.deadlineIsReal} onChange={(v) => setD({ deadlineIsReal: v })} />
          <Toggle label="Show a countdown" checked={d.countdown} onChange={(v) => setD({ countdown: v })} />
          {d.countdown && !d.deadlineIsReal && <Note tone="warn">A countdown without a real deadline is a deceptive pattern. The checker will flag it.</Note>}
        </>}
      </Group>
    </div>
  );
}

function CopyPanel({ p, up }: { p: Paywall; up: Up }) {
  const [full, setFull] = useState(false);
  const set = (patch: Partial<Paywall['copy']>, key: string) => up((x) => ({ ...x, copy: { ...x.copy, ...patch } }), key);
  return (
    <div className="space-y-3">
      <Text label="Eyebrow (small label above)" value={p.copy.eyebrow} onChange={(v) => set({ eyebrow: v }, 'ce')} />
      <Text label="Headline" value={p.copy.headline} onChange={(v) => set({ headline: v }, 'ch')} hint={`${p.copy.headline.trim().split(/\s+/).filter(Boolean).length} words · aim for ≤ 10`} />
      <Text label="Subheadline" multiline value={p.copy.subheadline} onChange={(v) => set({ subheadline: v }, 'cs')} />
      <Lines label="Key benefits" value={p.copy.valueProps} onChange={(v) => set({ valueProps: v }, 'cv')} hint="One per line · 3–5 works well" />
      {['app-paywall', 'freemium-upgrade', 'content-paywall'].includes(p.kind) && <Text label="Decline option" value={p.copy.declineLabel} onChange={(v) => set({ declineLabel: v }, 'cd')} hint="Keep it neutral, e.g. “Not now”" />}
      <Select label="Talking about what users keep or lose" value={p.copy.lossFraming} onChange={(v) => set({ lossFraming: v }, 'cl')} options={[{ value: 'none', label: 'Don’t mention it' }, { value: 'honest', label: 'Honest reassurance (“Your work stays safe”)' }, { value: 'pressure', label: 'Pressure (“You’ll lose everything”)' }]} />
      <Group title="Main button">
        <Text label="Fallback label" value={p.cta.copy.label} onChange={(v) => up((x) => ({ ...x, cta: mergeCTA(x.cta, { copy: { label: v } }) }), 'ctal')} hint="Plan buttons use each plan’s own label" />
        <Text label="Text under the button" value={p.cta.copy.supporting} onChange={(v) => up((x) => ({ ...x, cta: mergeCTA(x.cta, { copy: { supporting: v } }) }), 'ctas')} />
        <Btn size="sm" onClick={() => setFull(true)}><Icon d={I.wand} size={12} /> Edit button in detail</Btn>
        <p className="text-2xs text-muted-foreground">Size, shape, states, loading and success feedback, accessibility and copy checks: the full CTA studio editor.</p>
      </Group>
      {full && <Suspense fallback={null}><ButtonEditor p={p} up={up} onClose={() => setFull(false)} /></Suspense>}
    </div>
  );
}

function Features({ p, up }: { p: Paywall; up: Up }) {
  const f = p.features;
  const setRows = (rows: typeof f.rows, key?: string) => up((x) => ({ ...x, features: { ...x.features, rows } }), key);
  const parse = (v: string): boolean | string => (/^(y|yes|✓|true)$/i.test(v.trim()) ? true : /^(n|no|-|—|false)?$/i.test(v.trim()) ? false : v);
  return (
    <div className="space-y-3">
      <Toggle label="Show a comparison table" checked={f.enabled} onChange={(v) => up((x) => ({ ...x, features: { ...x.features, enabled: v } }))} />
      {f.enabled && <>
        <Note>Type <strong>yes</strong> or <strong>no</strong> for a tick or dash, or any text (e.g. “Unlimited”). List only features that differ between plans.</Note>
        {f.rows.map((r) => (
          <div key={r.id} className="space-y-2 rounded-lg border border-border p-2">
            <div className="flex items-end gap-1">
              <div className="flex-1"><Text label="Feature" value={r.label} onChange={(v) => setRows(f.rows.map((y) => (y.id === r.id ? { ...y, label: v } : y)), `fr${r.id}`)} /></div>
              <Btn size="xs" variant="ghost" aria-label={`Remove ${r.label}`} onClick={() => setRows(f.rows.filter((y) => y.id !== r.id))}><Icon d={I.trash} size={12} /></Btn>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {p.plans.map((pl) => {
                const v = r.values[pl.id];
                return (
                  <label key={pl.id} className="text-2xs text-muted-foreground">{pl.name}
                    <input className="mt-0.5 w-full rounded border border-border bg-card px-1.5 py-1 text-xs text-foreground" defaultValue={v === true ? 'yes' : v === false || v === undefined ? 'no' : v}
                      onBlur={(e) => setRows(f.rows.map((y) => (y.id === r.id ? { ...y, values: { ...y.values, [pl.id]: parse(e.target.value) } } : y)))} />
                  </label>
                );
              })}
            </div>
          </div>
        ))}
        <Btn size="sm" onClick={() => setRows([...f.rows, { id: uid(), label: 'New feature', values: {} }])}><Icon d={I.plus} size={12} /> Add row</Btn>
      </>}
    </div>
  );
}

function TrustPanel({ p, up }: { p: Paywall; up: Up }) {
  const t = p.trust;
  const set = (patch: Partial<typeof t>, key?: string) => up((x) => ({ ...x, trust: { ...x.trust, ...patch } }), key);
  return (
    <div className="space-y-3">
      <Group title="Reassurance">
        {BADGES.map((b) => <Toggle key={b.id} label={b.label} checked={t.badges.includes(b.id)} onChange={(v) => set({ badges: toggleIn(t.badges, b.id, v) })} />)}
        <Num label="Money-back guarantee (days)" value={t.guaranteeDays} max={365} onChange={(v) => set({ guaranteeDays: v }, 'gd')} hint="0 = none" />
        <Toggle label="Show renewal terms" hint="Price, renewal and how to cancel, next to the button" checked={t.showRenewalTerms} onChange={(v) => set({ showRenewalTerms: v })} />
        {t.badges.includes('cancel-anytime') && <Select label="How do customers cancel?" value={p.checkout.cancelFlow} onChange={(v) => up((x) => ({ ...x, checkout: { ...x.checkout, cancelFlow: v } }))} options={[{ value: 'one-click', label: 'One click in settings' }, { value: 'multi-step', label: 'Several steps / retention offers' }, { value: 'contact-support', label: 'Contact support' }]} />}
      </Group>
      <Group title="Social proof" note="Only publish real, current numbers.">
        <Toggle label="Show a usage claim" checked={t.socialProof.enabled} onChange={(v) => set({ socialProof: { ...t.socialProof, enabled: v } })} />
        {t.socialProof.enabled && <>
          <Text label="Claim" value={t.socialProof.text} onChange={(v) => set({ socialProof: { ...t.socialProof, text: v } }, 'sp')} />
          <Toggle label="This number is real and current" checked={t.socialProof.verified} onChange={(v) => set({ socialProof: { ...t.socialProof, verified: v } })} />
        </>}
      </Group>
      <Group title="Testimonials" note="Use quotes from real customers who agreed to be featured. Placeholders are flagged until you mark them verified.">
        {t.testimonials.map((q) => (
          <div key={q.id} className="space-y-2 rounded-lg border border-border p-2">
            <Text label="Quote" multiline value={q.quote} onChange={(v) => set({ testimonials: t.testimonials.map((y) => (y.id === q.id ? { ...y, quote: v } : y)) }, `tq${q.id}`)} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="Name" value={q.author} onChange={(v) => set({ testimonials: t.testimonials.map((y) => (y.id === q.id ? { ...y, author: v } : y)) }, `ta${q.id}`)} />
              <Text label="Role, company" value={q.role} onChange={(v) => set({ testimonials: t.testimonials.map((y) => (y.id === q.id ? { ...y, role: v } : y)) }, `tr${q.id}`)} />
            </div>
            <Toggle label="Real customer, consent given" checked={q.verified} onChange={(v) => set({ testimonials: t.testimonials.map((y) => (y.id === q.id ? { ...y, verified: v } : y)) })} />
            <Btn size="xs" variant="ghost" onClick={() => set({ testimonials: t.testimonials.filter((y) => y.id !== q.id) })}><Icon d={I.trash} size={12} /> Remove</Btn>
          </div>
        ))}
        <Btn size="sm" onClick={() => set({ testimonials: [...t.testimonials, { id: uid(), quote: '', author: '', role: '', verified: false }] })}><Icon d={I.plus} size={12} /> Add testimonial</Btn>
      </Group>
    </div>
  );
}

function CheckoutPanel({ p, up }: { p: Paywall; up: Up }) {
  const c = p.checkout;
  const set = (patch: Partial<typeof c>, key?: string) => up((x) => ({ ...x, checkout: { ...x.checkout, ...patch } }), key);
  const move = (i: number, dd: number) => { const a = [...c.steps]; const j = i + dd; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; set({ steps: a }); };
  return (
    <div className="space-y-3">
      <Group title="Steps" note={`${c.steps.filter((s) => s.enabled).length} steps after the plan choice.`}>
        {c.steps.map((s, i) => (
          <div key={s.kind} className="flex items-center gap-1">
            <div className="flex-1"><Toggle label={STEP[s.kind]} checked={s.enabled} onChange={(v) => set({ steps: c.steps.map((y) => (y.kind === s.kind ? { ...y, enabled: v } : y)) })} /></div>
            <Btn size="xs" variant="ghost" aria-label={`Move ${STEP[s.kind]} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</Btn>
            <Btn size="xs" variant="ghost" aria-label={`Move ${STEP[s.kind]} down`} disabled={i === c.steps.length - 1} onClick={() => move(i, 1)}>↓</Btn>
          </div>
        ))}
        <Toggle label="Allow guest checkout" checked={c.guestCheckout} onChange={(v) => set({ guestCheckout: v, accountRequired: v ? false : c.accountRequired })} />
        <Toggle label="Require an account to buy" checked={c.accountRequired} onChange={(v) => set({ accountRequired: v, guestCheckout: v ? false : c.guestCheckout })} />
        <Toggle label="Progress indicator" checked={c.progressIndicator} onChange={(v) => set({ progressIndicator: v })} />
        {p.market === 'eu' && <Toggle label="Online withdrawal function (EU)" hint="Required since 19 June 2026 where the 14-day right applies" checked={!!c.withdrawalButton} onChange={(v) => set({ withdrawalButton: v })} />}
      </Group>
      <Group title="Payment">
        {PAYS.map((m) => <Toggle key={m.id} label={m.label} checked={c.payments.includes(m.id)} onChange={(v) => { const n = toggleIn(c.payments, m.id, v); if (n.length) set({ payments: n }); }} />)}
        <Toggle label="Show wallets first (express checkout)" checked={c.expressFirst} onChange={(v) => set({ expressFirst: v })} />
      </Group>
      <Group title="Forms">
        <Toggle label="Check fields as people type" checked={c.inlineValidation} onChange={(v) => set({ inlineValidation: v })} />
        <Toggle label="Support browser autofill" checked={c.autofill} onChange={(v) => set({ autofill: v })} />
        <Range label="Extra optional fields" value={c.extraFields} min={0} max={6} onChange={(v) => set({ extraFields: v }, 'xf')} />
        <Select label="Order summary" value={c.orderSummary} onChange={(v) => set({ orderSummary: v })} options={[{ value: 'sticky', label: 'Always open' }, { value: 'collapsed', label: 'Collapsed (tap to open)' }, { value: 'none', label: 'Hidden' }]} />
      </Group>
      <Group title="Optional extras">
        {c.addOns.map((a) => (
          <div key={a.id} className="space-y-2 rounded-lg border border-border p-2">
            <div className="grid grid-cols-[1fr_90px] gap-2">
              <Text label="Extra" value={a.label} onChange={(v) => set({ addOns: c.addOns.map((y) => (y.id === a.id ? { ...y, label: v } : y)) }, `al${a.id}`)} />
              <Num label="Price" prefix={p.pricing.currency} step={0.01} value={a.price} onChange={(v) => set({ addOns: c.addOns.map((y) => (y.id === a.id ? { ...y, price: v } : y)) }, `ap${a.id}`)} />
            </div>
            <Toggle label="Pre-selected" hint="Not recommended: customers should opt in" checked={a.preselected} onChange={(v) => set({ addOns: c.addOns.map((y) => (y.id === a.id ? { ...y, preselected: v } : y)) })} />
            <Btn size="xs" variant="ghost" onClick={() => set({ addOns: c.addOns.filter((y) => y.id !== a.id) })}><Icon d={I.trash} size={12} /> Remove</Btn>
          </div>
        ))}
        <Btn size="sm" onClick={() => set({ addOns: [...c.addOns, { id: uid(), label: 'Gift wrapping', price: 4, preselected: false }] })}><Icon d={I.plus} size={12} /> Add extra</Btn>
      </Group>
    </div>
  );
}

const THEME_PRESETS = {
  light: { bg: '#f7f7fb', surface: '#ffffff', text: '#14151a' },
  dark: { bg: '#0d0e12', surface: '#17181e', text: '#f1f2f6' },
};
const FONTS = [
  { value: 'Inter, system-ui, sans-serif', label: 'Inter / system' }, { value: 'Geist, system-ui, sans-serif', label: 'Geist' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Georgia (serif)' }, { value: '"Instrument Serif", Georgia, serif', label: 'Instrument Serif' },
  { value: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', label: 'Rounded' },
];

function StylePanel({ p, up }: { p: Paywall; up: Up }) {
  const s = p.style;
  const set = (patch: Partial<typeof s>, key?: string) => up((x) => ({ ...x, style: { ...x.style, ...patch } }), key);
  const setAccent = (v: string) => up((x) => ({ ...x, style: { ...x.style, accent: v }, cta: mergeCTA(x.cta, { visual: { bg: v, borderColor: v, fg: contrast('#ffffff', v) >= contrast('#111111', v) ? '#ffffff' : '#111111', focusColor: v, surfaceBg: x.style.surface } }) }), 'accent');
  return (
    <div className="space-y-3">
      <Segmented label="Plan layout" value={s.layout} onChange={(v) => set({ layout: v })} options={[{ value: 'cards', label: 'Cards' }, { value: 'stacked', label: 'List' }, { value: 'table', label: 'List + table' }]} />
      <Segmented label="Theme" value={s.theme} onChange={(v) => up((x) => ({ ...x, style: { ...x.style, theme: v, ...THEME_PRESETS[v] }, cta: mergeCTA(x.cta, { visual: { surfaceBg: THEME_PRESETS[v].surface } }) }))} options={[{ value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />
      <div className="grid grid-cols-2 gap-2">
        <Color label="Accent" value={s.accent} onChange={setAccent} />
        <Color label="Text" value={s.text} onChange={(v) => set({ text: v }, 'tx')} />
        <Color label="Background" value={s.bg} onChange={(v) => set({ bg: v }, 'bg')} />
        <Color label="Cards" value={s.surface} onChange={(v) => set({ surface: v }, 'sf')} />
      </div>
      <p className="text-2xs text-muted-foreground">Text contrast: <strong className={contrast(s.text, s.surface) >= 4.5 ? 'text-success-text' : 'text-destructive-text'}>{contrast(s.text, s.surface).toFixed(1)}:1</strong> on cards · accent vs cards {contrast(s.accent, s.surface).toFixed(1)}:1</p>
      <Select label="Font" value={s.font} onChange={(v) => up((x) => ({ ...x, style: { ...x.style, font: v }, cta: mergeCTA(x.cta, { visual: { fontFamily: v } }) }))} options={FONTS} />
      <Range label="Headline size" value={s.headlineSize} min={22} max={56} unit="px" onChange={(v) => set({ headlineSize: v }, 'hs')} />
      <Range label="Corner radius" value={s.radius} min={0} max={28} unit="px" onChange={(v) => up((x) => ({ ...x, style: { ...x.style, radius: v }, cta: mergeCTA(x.cta, { visual: { radius: Math.min(v, 14) } }) }), 'rad')} />
      <Segmented label="Spacing" value={s.density} onChange={(v) => set({ density: v })} options={[{ value: 'compact', label: 'Compact' }, { value: 'comfortable', label: 'Comfortable' }, { value: 'spacious', label: 'Spacious' }]} />
      <Segmented label="Motion" value={s.animation} onChange={(v) => set({ animation: v })} options={[{ value: 'none', label: 'None' }, { value: 'subtle', label: 'Subtle' }, { value: 'lively', label: 'Lively' }]} />
      <TokenImport up={up} />
      <Range label="Button height" value={p.cta.visual.height} min={32} max={64} unit="px" onChange={(v) => up((x) => ({ ...x, cta: mergeCTA(x.cta, { visual: { height: v } }) }), 'bh')} />
    </div>
  );
}

function Audience({ p, up }: { p: Paywall; up: Up }) {
  const setSeg = (id: string, patch: Partial<Segment>, key?: string) => up((x) => ({ ...x, segments: x.segments.map((s) => (s.id === id ? { ...s, ...patch } : s)) }), key);
  const setO = (s: Segment, patch: Partial<Segment['overrides']>, key?: string) => setSeg(s.id, { overrides: { ...s.overrides, ...patch } }, key);
  const add = () => { const s: Segment = { id: uid(), name: `Variation ${p.segments.length + 1}`, channel: 'any', visitor: 'returning', intent: 'any', device: 'any', overrides: {} }; up((x) => ({ ...x, segments: [...x.segments, s], activeSegment: s.id })); };
  return (
    <div className="space-y-3">
      <Note>Variations are based on <strong>behaviour and channel only</strong> (how people arrived, whether they’ve visited before, what they did, their device). No demographic targeting, and prices stay the same for everyone; only messaging, defaults and trials change.</Note>
      <Select label="Previewing" value={p.activeSegment} onChange={(v) => up((x) => ({ ...x, activeSegment: v }))} options={[{ value: 'base', label: 'Everyone (base design)' }, ...p.segments.map((s) => ({ value: s.id, label: s.name }))]} />
      {p.segments.map((s) => (
        <Group key={s.id} title={s.name || 'Variation'} note={segmentLabel(s)}>
          <Text label="Name" value={s.name} onChange={(v) => setSeg(s.id, { name: v }, `sn${s.id}`)} />
          <div className="grid grid-cols-2 gap-2">
            <Select label="Arrived from" value={s.channel} onChange={(v) => setSeg(s.id, { channel: v })} options={CHANNELS} />
            <Select label="Visitor" value={s.visitor} onChange={(v) => setSeg(s.id, { visitor: v })} options={[{ value: 'any', label: 'Any' }, { value: 'new', label: 'First visit' }, { value: 'returning', label: 'Returning' }]} />
            <Select label="Intent (from behaviour)" value={s.intent} onChange={(v) => setSeg(s.id, { intent: v })} options={[{ value: 'any', label: 'Any' }, { value: 'low', label: 'Low (browsing)' }, { value: 'medium', label: 'Medium (compared plans)' }, { value: 'high', label: 'High (started checkout)' }]} />
            <Select label="Device" value={s.device} onChange={(v) => setSeg(s.id, { device: v })} options={[{ value: 'any', label: 'Any' }, { value: 'mobile', label: 'Mobile' }, { value: 'desktop', label: 'Desktop' }]} />
          </div>
          <Text label="Headline for this variation" value={s.overrides.headline ?? ''} placeholder={p.copy.headline} onChange={(v) => setO(s, { headline: v || undefined }, `oh${s.id}`)} />
          <Text label="Subheadline" value={s.overrides.subheadline ?? ''} placeholder={p.copy.subheadline} onChange={(v) => setO(s, { subheadline: v || undefined }, `os${s.id}`)} />
          <div className="grid grid-cols-2 gap-2">
            <Select label="Pre-selected plan" value={s.overrides.defaultPlanId ?? ''} onChange={(v) => setO(s, { defaultPlanId: v || undefined })} options={[{ value: '', label: 'Same as base' }, ...p.plans.map((x) => ({ value: x.id, label: x.name }))]} />
            <Num label="Trial days (blank = base)" value={s.overrides.trialDays ?? 0} max={90} onChange={(v) => setO(s, { trialDays: v || undefined }, `ot${s.id}`)} />
          </div>
          <Btn size="xs" variant="danger" onClick={() => up((x) => ({ ...x, segments: x.segments.filter((y) => y.id !== s.id), activeSegment: x.activeSegment === s.id ? 'base' : x.activeSegment }))}><Icon d={I.trash} size={12} /> Remove variation</Btn>
        </Group>
      ))}
      <Btn size="sm" onClick={add}><Icon d={I.plus} size={12} /> Add variation</Btn>
    </div>
  );
}


function Regions({ p, up }: { p: Paywall; up: Up }) {
  const regions = p.regions ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [preset, setPreset] = useState(REGION_PRESETS[0].name);
  const setR = (id: string, patch: Partial<NonNullable<Paywall['regions']>[number]>, key?: string) => up((x) => ({ ...x, regions: (x.regions ?? []).map((r) => (r.id === id ? { ...r, ...patch } : r)) }), key);
  const add = () => { const pr = REGION_PRESETS.find((x) => x.name === preset)!; const r = newRegion(p, pr); up((x) => ({ ...x, regions: [...(x.regions ?? []), r] })); setOpen(r.id); };
  const lifetime = p.pricing.model === 'lifetime' || p.pricing.model === 'one-time';
  return (
    <Group title="Countries & currencies" note={<>Base prices are in {p.pricing.currency}. Add a price book per region; preview it with the Region switch above the canvas. Exchange rates are never fetched: type today’s rate, convert, then adjust.</>}>
      {regions.map((r) => (
        <div key={r.id} className={cx('rounded-lg border', open === r.id ? 'border-accent-400' : 'border-border')}>
          <button type="button" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs font-semibold">
            <span className="flex-1">{r.name} · {r.code}</span>
            <span className="font-normal text-muted-foreground">{r.taxIncluded ? 'incl. tax' : 'excl. tax'}</span>
          </button>
          {open === r.id && (
            <div className="space-y-3 border-t border-border p-2.5">
              <div className="grid grid-cols-2 gap-2">
                <Text label="Region name" value={r.name} onChange={(v) => setR(r.id, { name: v }, `rn${r.id}`)} />
                <Text label="Currency symbol" value={r.symbol} onChange={(v) => setR(r.id, { symbol: v }, `rs${r.id}`)} />
              </div>
              <Select label="Consumer rules" value={r.market} onChange={(v: Market) => setR(r.id, { market: v })} options={(Object.keys(MARKET_LABEL) as Market[]).map((m) => ({ value: m, label: MARKET_LABEL[m] }))} />
              <Toggle label="Prices include tax" hint={r.market === 'eu' ? 'Required for EU consumers' : 'Common in most countries outside the US'} checked={r.taxIncluded} onChange={(v) => setR(r.id, { taxIncluded: v })} />
              <Segmented label="Rounding" value={r.rounding} onChange={(v) => setR(r.id, { rounding: v })} options={[{ value: 'charm', label: r.decimals ? 'Just below (9.99)' : 'Just below (1,980)' }, { value: 'round', label: 'Round (10)' }, { value: 'exact', label: 'Exact' }]} />
              <div className="flex items-end gap-2">
                <div className="flex-1"><Num label={`1 ${p.pricing.currency} = ? ${r.code}`} value={r.rate ?? 0} step={0.0001} onChange={(v) => setR(r.id, { rate: v || null }, `rr${r.id}`)} hint="Type today’s exchange rate" /></div>
                <Btn size="sm" disabled={!r.rate} onClick={() => setR(r.id, { prices: convertPrices(p, r) })}>Convert</Btn>
              </div>
              {p.plans.map((pl) => {
                const v = r.prices[pl.id] ?? { monthly: 0, annual: 0, lifetime: 0 };
                const setP = (patch: Partial<typeof v>, k: string) => setR(r.id, { prices: { ...r.prices, [pl.id]: { ...v, ...patch } } }, `${k}${r.id}${pl.id}`);
                return (
                  <div key={pl.id} className="grid grid-cols-[70px_1fr_1fr] items-end gap-2">
                    <span className="pb-2 text-2xs font-medium text-subtle-foreground">{pl.name}</span>
                    {lifetime ? <Num label="One-off" prefix={r.symbol} value={v.lifetime} step={r.decimals ? 0.01 : 1} onChange={(x) => setP({ lifetime: x }, 'rl')} /> : <>
                      <Num label="Monthly" prefix={r.symbol} value={v.monthly} step={r.decimals ? 0.01 : 1} onChange={(x) => setP({ monthly: x }, 'rm')} />
                      <Num label="Annual" prefix={r.symbol} value={v.annual} step={r.decimals ? 0.01 : 1} onChange={(x) => setP({ annual: x }, 'ra')} />
                    </>}
                  </div>
                );
              })}
              <Btn size="xs" variant="danger" onClick={() => up((x) => ({ ...x, regions: (x.regions ?? []).filter((y) => y.id !== r.id) }))}><Icon d={I.trash} size={12} /> Remove region</Btn>
            </div>
          )}
        </div>
      ))}
      <div className="flex items-end gap-2">
        <div className="flex-1"><Select label="Add a region" value={preset} onChange={setPreset} options={REGION_PRESETS.map((x) => ({ value: x.name, label: `${x.name} (${x.code})` }))} /></div>
        <Btn size="sm" onClick={add}><Icon d={I.plus} size={12} /> Add</Btn>
      </div>
    </Group>
  );
}


function TokenImport({ up }: { up: Up }) {
  const [open, setOpen] = useState(false);
  const [txt, setTxt] = useState('');
  let matches: ReturnType<typeof matchTokens> = [], err = '';
  if (txt.trim()) { try { matches = matchTokens(flattenTokens(JSON.parse(txt))); if (!matches.length) err = 'No colour, radius or font tokens recognised.'; } catch { err = 'That isn’t valid JSON.'; } }
  return (
    <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)} className="rounded-lg border border-border p-2">
      <summary className="cursor-pointer text-xs font-medium">Import tokens (from Figma or a design system)</summary>
      <p className="mt-2 text-2xs leading-relaxed text-muted-foreground">Paste W3C design tokens (JSON), e.g. from the Conversion Studio Figma plugin’s Tokens tab or Tokens Studio. Accent, background, surface, text, radius and font are matched by name.</p>
      <textarea aria-label="Tokens JSON" rows={5} value={txt} onChange={(e) => setTxt(e.target.value)} className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 font-mono text-2xs text-foreground" placeholder='{ "color": { "primary": { "$type": "color", "$value": "#0a7cff" } } }' />
      {err && <p className="text-2xs text-warning-text">{err}</p>}
      {matches.length > 0 && <ul className="mt-1 space-y-0.5 text-2xs text-subtle-foreground">{matches.map((m) => <li key={m.field}><strong>{m.field}</strong> ← {m.path} = {m.value}</li>)}</ul>}
      <Btn size="sm" className="mt-2" disabled={!matches.length} onClick={() => { up((x) => syncButtonToAccent(applyTokens(x, matches))); setTxt(''); setOpen(false); }}>Apply {matches.length || ''} token{matches.length === 1 ? '' : 's'}</Btn>
    </details>
  );
}
