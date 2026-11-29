// Paywall exporters: standalone interactive HTML/CSS prototype, DTCG design tokens,
// developer spec, and the evaluation report. All derived from the same model the preview uses.
import type { Paywall, Plan, Period } from './types';
import { money, priceFor, renewalText, isPaid, enabledSteps, segmentLabel } from './model';
import { evaluatePaywall, DIMS, ethicsChecklist, band } from './scoring';
import { PRINCIPLES } from './principles';
import { sourceById } from '../data/sources';
import { mix, contrast } from '../engine/color';
import { tokens as ctaTokens } from '../engine/style';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'paywall';
export const paywallFileName = (p: Paywall, ext: string) => `${slug(p.name)}.${ext}`;

function priceData(p: Paywall, pl: Plan) {
  const one = (per: Period) => {
    const v = priceFor(p, pl, per);
    const showPerMonth = v.per === 'year' && p.kind !== 'app-paywall';
    return { main: money(Math.round((showPerMonth ? v.perMonth : v.amount) * 100) / 100, p.pricing.currency), per: v.per ? `/${showPerMonth ? 'month' : v.per}` : '', note: `${showPerMonth ? v.billedNote : v.per === 'month' ? 'Billed monthly' : v.billedNote}${p.pricing.showAnnualSavings && per === 'annual' && v.savingsPct > 0 ? ` · Save ${v.savingsPct}%` : ''}`, due: pl.trialDays > 0 ? 0 : v.amount + p.pricing.fees, renewal: p.trust.showRenewalTerms ? renewalText(p, pl, per) : '' };
  };
  return { monthly: one('monthly'), annual: one('annual') };
}

export function htmlPrototype(p: Paywall): string {
  const s = p.style, t = ctaTokens(p.cta);
  const muted = mix(s.text, s.surface, 0.38), line = mix(s.text, s.surface, 0.85);
  const accentFg = contrast('#ffffff', s.accent) >= contrast('#111111', s.accent) ? '#ffffff' : '#111111';
  const steps = enabledSteps(p);
  const showToggle = p.pricing.periods.length > 1 && p.plans.some((x) => x.monthly > 0 && x.annual > 0);
  const data = Object.fromEntries(p.plans.map((pl) => [pl.id, { name: pl.name, paid: isPaid(pl), sales: /sales|contact/i.test(pl.ctaLabel), trial: pl.trialDays, ...priceData(p, pl) }]));
  const cur = p.pricing.currency;
  const planHTML = p.plans.map((pl) => `
      <article class="plan${pl.highlight ? ' is-rec' : ''}" data-plan="${pl.id}">
        ${pl.badge ? `<span class="badge">${esc(pl.badge)}</span>` : ''}
        <h3>${esc(pl.name)}</h3>${pl.tagline ? `<p class="muted">${esc(pl.tagline)}</p>` : ''}
        <p class="price">${isPaid(pl) ? `<span class="amt" data-amt></span><span class="muted" data-per></span>` : '<span class="amt">Free</span>'}</p>
        ${isPaid(pl) ? '<p class="muted small" data-note></p>' : ''}
        ${pl.trialDays ? `<p class="small strong">${pl.trialDays}-day free trial</p>` : ''}
        ${pl.features.length ? `<ul class="feats">${pl.features.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
        <button class="${pl.highlight || p.plans.length === 1 ? 'btn-primary' : 'btn-secondary'}" data-go="${pl.id}">${esc(pl.ctaLabel || 'Choose')}</button>
      </article>`).join('');
  const table = p.features.enabled && p.features.rows.length ? `
    <div class="card table-wrap"><table><caption>Compare plans</caption><thead><tr><th scope="col">Feature</th>${p.plans.map((pl) => `<th scope="col">${esc(pl.name)}</th>`).join('')}</tr></thead><tbody>
    ${p.features.rows.map((r) => `<tr><th scope="row">${esc(r.label)}</th>${p.plans.map((pl) => { const v = r.values[pl.id]; return `<td>${v === true ? '<span aria-label="Included">✓</span>' : v === false || v === undefined || v === '' ? '<span aria-label="Not included" class="muted">—</span>' : esc(String(v))}</td>`; }).join('')}</tr>`).join('')}
    </tbody></table></div>` : '';
  const BL: Record<string, string> = { 'secure-payment': 'Secure payment', 'money-back': 'Money-back guarantee', 'cancel-anytime': 'Cancel anytime', privacy: 'Privacy protected', support: 'Human support', reviews: 'Reviewed by customers' };
  const trust = [p.trust.guaranteeDays ? `${p.trust.guaranteeDays}-day money-back guarantee` : '', ...p.trust.badges.filter((b) => !(b === 'money-back' && p.trust.guaranteeDays)).map((b) => BL[b])].filter(Boolean);
  const quotes = p.trust.testimonials.filter((q) => q.verified);
  const SL: Record<string, string> = { account: 'Account', contact: 'Contact', shipping: 'Shipping', billing: 'Billing', payment: 'Payment', review: 'Review' };
  const F = (id: string, label: string, type = 'text', ac = '') => `<label class="field"><span>${label}</span><input name="${id}" type="${type}" ${p.checkout.autofill && ac ? `autocomplete="${ac}"` : 'autocomplete="off"'} required><em class="err" role="alert" hidden></em></label>`;
  const stepHTML: Record<string, string> = {
    account: F('email', 'Email', 'email', 'email') + F('password', 'Create password', 'password', 'new-password'),
    contact: (steps.includes('account') ? '' : F('email', 'Email', 'email', 'email')) + F('name', 'Full name', 'text', 'name'),
    shipping: F('addr', 'Street address', 'text', 'street-address') + F('zip', 'Postcode', 'text', 'postal-code') + F('city', 'City', 'text', 'address-level2'),
    billing: F('baddr', 'Billing address', 'text', 'billing street-address'),
    payment: `<div role="radiogroup" aria-label="Payment method" class="pays">${(p.checkout.expressFirst ? [...p.checkout.payments].sort((a, b) => Number(['apple-pay', 'google-pay', 'paypal'].includes(b)) - Number(['apple-pay', 'google-pay', 'paypal'].includes(a))) : p.checkout.payments).map((m) => `<label class="pay"><input type="radio" name="pay" value="${m}" required> ${({ card: 'Card', paypal: 'PayPal', 'apple-pay': 'Apple Pay', 'google-pay': 'Google Pay', sepa: 'SEPA debit', klarna: 'Klarna' } as Record<string, string>)[m]}</label>`).join('')}</div><p class="muted small">Prototype only. No payment details are collected.</p>`,
    review: `${p.checkout.addOns.map((a) => `<label class="pay"><input type="checkbox" name="addon" value="${a.price}" ${a.preselected ? 'checked' : ''}> ${esc(a.label)} <span class="muted">+${money(a.price, cur)}</span></label>`).join('')}<p class="muted small" data-renewal></p>`,
  };
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(p.name)} · prototype</title>
<style>
:root{--bg:${s.bg};--surface:${s.surface};--text:${s.text};--muted:${muted};--line:${line};--accent:${s.accent};--on-accent:${accentFg};--radius:${s.radius}px;--btn-radius:${t.radius}px;--btn-h:${Math.max(t.height, t.minTarget)}px;--font:${s.font};--headline:${s.headlineSize}px;--pad:${s.density === 'compact' ? 14 : s.density === 'spacious' ? 30 : 22}px;--ease:${s.animation === 'none' ? '0ms' : s.animation === 'lively' ? '320ms' : '180ms'} cubic-bezier(.2,0,0,1)}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font-family:var(--font);line-height:1.45}
main{max-width:1080px;margin:0 auto;padding:48px 20px}
.head{text-align:center;max-width:640px;margin:0 auto}.eyebrow{color:var(--accent);font-weight:650;font-size:13px;text-transform:uppercase;letter-spacing:1px}
h1{font-size:var(--headline);line-height:1.15;letter-spacing:-.6px;margin:6px 0 8px}.muted{color:var(--muted)}.small{font-size:13px}.strong{font-weight:600}
.toggle{display:flex;justify-content:center;margin:20px 0 6px}.toggle div{display:inline-flex;padding:4px;border-radius:999px;background:var(--surface);border:1px solid var(--line)}
.toggle button{border:0;border-radius:999px;padding:8px 16px;min-height:40px;font:600 14px var(--font);cursor:pointer;background:transparent;color:var(--text);transition:all var(--ease)}
.toggle button[aria-checked=true]{background:var(--accent);color:var(--on-accent)}
.plans{display:grid;gap:16px;margin-top:22px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}
.plan,.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:var(--pad);position:relative;display:flex;flex-direction:column;transition:all var(--ease)}
.plan.is-rec{border:2px solid var(--accent);box-shadow:0 10px 30px -12px color-mix(in srgb,var(--accent) 40%,transparent)}
.plan.is-sel{outline:2px solid color-mix(in srgb,var(--accent) 50%,transparent)}
.badge{position:absolute;top:-11px;left:var(--pad);background:var(--accent);color:var(--on-accent);font-size:12px;font-weight:700;padding:3px 10px;border-radius:999px}
.plan h3{margin:0;font-size:18px}.plan p{margin:2px 0}.price{margin-top:12px!important}.amt{font-size:34px;font-weight:750;letter-spacing:-.5px}
.feats{list-style:none;padding:0;margin:14px 0 0;display:grid;gap:8px;font-size:14px;flex:1;align-content:start}.feats li::before{content:"✓";color:var(--accent);margin-right:8px;font-weight:700}
.btn-primary,.btn-secondary{margin-top:18px;min-height:var(--btn-h);border-radius:var(--btn-radius);font:${t.fontWeight} ${t.fontSize}px var(--font);cursor:pointer;width:100%;padding:0 ${t.padX}px;transition:all var(--ease)}
.btn-primary{background:var(--accent);color:var(--on-accent);border:0}.btn-primary:hover{filter:brightness(.93)}
.btn-secondary{background:transparent;color:var(--text);border:1.5px solid color-mix(in srgb,var(--text) 40%,transparent)}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.terms{text-align:center;font-size:12.5px;max-width:560px;margin:16px auto 0}.trust{display:flex;flex-wrap:wrap;gap:8px 18px;justify-content:center;margin-top:20px;font-size:13px}
.quotes{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-top:16px}blockquote{margin:0}
.table-wrap{margin-top:20px;padding:0;overflow-x:auto}table{width:100%;border-collapse:collapse;font-size:14px}caption{text-align:left;padding:14px 16px;font-weight:700}th,td{padding:10px 12px;text-align:center}th[scope=row],thead th:first-child{text-align:left}tbody tr{border-top:1px solid var(--line)}
.decline{display:block;margin:6px auto 0;background:none;border:0;color:var(--muted);text-decoration:underline;font:14px var(--font);min-height:44px;cursor:pointer}
.checkout{display:grid;gap:18px;grid-template-columns:1.4fr 1fr;align-items:start;max-width:880px;margin:0 auto}@media(max-width:720px){.checkout{grid-template-columns:1fr}.summary{order:-1}}
.progress{display:flex;gap:6px;list-style:none;padding:0;margin:8px 0 18px;max-width:880px;margin-inline:auto}.progress li{flex:1;font-size:12px;color:var(--muted)}.progress li::before{content:"";display:block;height:4px;border-radius:4px;background:var(--line);margin-bottom:6px}.progress li.done::before{background:var(--accent)}.progress li[aria-current]{color:var(--text);font-weight:650}
.field{display:grid;gap:4px;margin-bottom:12px;font-size:13px;font-weight:600}.field input{min-height:44px;border-radius:10px;border:1.5px solid color-mix(in srgb,var(--text) 30%,transparent);background:var(--surface);color:var(--text);padding:0 12px;font:16px var(--font)}
.err{color:#b42318;font-style:normal;font-weight:500;font-size:12.5px}.pays{display:grid;gap:8px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.pay{display:flex;gap:10px;align-items:center;min-height:48px;padding:0 12px;border:1.5px solid var(--line);border-radius:10px;font-weight:600;font-size:14px;margin-bottom:8px}
.summary dl{display:grid;grid-template-columns:1fr auto;gap:6px 12px;margin:10px 0 0;font-size:14px}.summary dd{margin:0}.total{border-top:1px solid var(--line);padding-top:8px;font-weight:700}
.back{background:none;border:0;color:var(--muted);font:14px var(--font);cursor:pointer;min-height:44px;padding:0}
.done{text-align:center;padding:80px 20px}[hidden]{display:none!important}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
</style></head>
<body><main>
<section id="paywall" aria-labelledby="pw-h">
  <header class="head">${p.copy.eyebrow ? `<div class="eyebrow">${esc(p.copy.eyebrow)}</div>` : ''}<h1 id="pw-h">${esc(p.copy.headline)}</h1>${p.copy.subheadline ? `<p class="muted">${esc(p.copy.subheadline)}</p>` : ''}
  ${p.pricing.discount.enabled ? `<p class="small strong">${esc(p.pricing.discount.label)}: ${p.pricing.discount.percent}% off${p.pricing.discount.deadline && p.pricing.discount.deadlineIsReal ? ` · ends ${esc(p.pricing.discount.deadline)}` : ''}</p>` : ''}</header>
  ${p.copy.valueProps.length ? `<ul class="feats" style="max-width:460px;margin:18px auto 0">${p.copy.valueProps.map((v) => `<li>${esc(v)}</li>`).join('')}</ul>` : ''}
  ${showToggle ? `<div class="toggle"><div role="radiogroup" aria-label="Billing period">${p.pricing.periods.map((x) => `<button role="radio" data-period="${x}" aria-checked="${x === p.pricing.defaultPeriod}">${x === 'monthly' ? 'Monthly' : 'Annual'}</button>`).join('')}</div></div>` : ''}
  <div class="plans">${planHTML}</div>
  <p class="terms muted" data-terms></p>
  ${['app-paywall', 'freemium-upgrade', 'content-paywall'].includes(p.kind) && p.copy.declineLabel ? `<button class="decline" data-decline>${esc(p.copy.declineLabel)}</button>` : ''}
  ${table}
  ${trust.length ? `<div class="trust muted">${trust.map((x) => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
  ${p.trust.socialProof.enabled && p.trust.socialProof.verified ? `<p class="terms strong">${esc(p.trust.socialProof.text)}</p>` : ''}
  ${quotes.length ? `<div class="quotes">${quotes.map((q) => `<figure class="card"><blockquote>“${esc(q.quote)}”</blockquote><figcaption class="muted small">${esc(q.author)}${q.role ? `, ${esc(q.role)}` : ''}</figcaption></figure>`).join('')}</div>` : ''}
</section>
<section id="checkout" hidden aria-label="Checkout">
  <button class="back" data-back>← Back</button>
  ${p.checkout.progressIndicator && steps.length > 1 ? `<ol class="progress">${steps.map((k, i) => `<li data-pi="${i}">${i + 1}. ${SL[k]}</li>`).join('')}</ol>` : ''}
  <div class="checkout">
    <form class="card" novalidate>${steps.map((k, i) => `<fieldset data-step="${i}" ${i ? 'hidden' : ''} style="border:0;padding:0;margin:0"><legend style="font-size:20px;font-weight:700;margin-bottom:12px">${SL[k]}</legend>${stepHTML[k]}</fieldset>`).join('')}
    <button class="btn-primary" type="submit" data-next>Continue</button></form>
    ${p.checkout.orderSummary !== 'none' ? `<aside class="card summary" aria-label="Order summary"><strong>Order summary</strong><dl><dt data-s-plan></dt><dd data-s-price></dd>${p.pricing.fees ? `<dt>Shipping &amp; fees</dt><dd>${money(p.pricing.fees, cur)}</dd>` : ''}<dt class="total" data-s-label>Total</dt><dd class="total" data-s-total></dd></dl><p class="muted small">${p.pricing.taxIncluded ? 'Prices include VAT where applicable.' : 'Tax calculated at payment.'}</p></aside>` : ''}
  </div>
</section>
<section id="done" class="done" hidden aria-live="polite"><h2 data-done-title>Done</h2><p class="muted" data-done-body></p><button class="btn-secondary" style="width:auto;padding:0 20px" data-restart>Restart</button></section>
</main>
<script>
(function(){
var PLANS=${JSON.stringify(data)},STEPS=${JSON.stringify(steps)},CUR=${JSON.stringify(cur)},VALIDATE=${p.checkout.inlineValidation};
var period=${JSON.stringify(p.pricing.defaultPeriod)},plan=${JSON.stringify(p.pricing.defaultPlanId || p.plans[0]?.id)},step=0;
var $=function(s,r){return (r||document).querySelector(s)},$$=function(s,r){return Array.prototype.slice.call((r||document).querySelectorAll(s))};
function fmt(n){return CUR+(n%1===0?n.toFixed(0):n.toFixed(2))}
function render(){$$('[data-plan]').forEach(function(el){var d=PLANS[el.dataset.plan][period];el.classList.toggle('is-sel',el.dataset.plan===plan);var a=$('[data-amt]',el);if(a&&PLANS[el.dataset.plan].paid){a.textContent=d.main;$('[data-per]',el).textContent=d.per;$('[data-note]',el).textContent=d.note;}});
$$('[data-period]').forEach(function(b){b.setAttribute('aria-checked',String(b.dataset.period===period))});
var t=$('[data-terms]');if(t)t.textContent=PLANS[plan][period].renewal;}
function show(id){['paywall','checkout','done'].forEach(function(x){document.getElementById(x).hidden=x!==id});window.scrollTo(0,0)}
function showStep(){$$('[data-step]').forEach(function(f){f.hidden=Number(f.dataset.step)!==step});$$('[data-pi]').forEach(function(li){var i=Number(li.dataset.pi);li.classList.toggle('done',i<=step);if(i===step)li.setAttribute('aria-current','step');else li.removeAttribute('aria-current')});
var last=step===STEPS.length-1,P=PLANS[plan],d=P[period];$('[data-next]').textContent=last?(P.trial?'Start '+P.trial+'-day free trial':'Pay '+fmt(d.due+addons())):'Continue';
var r=$('[data-renewal]');if(r)r.textContent=d.renewal;var sp=$('[data-s-plan]');if(sp){sp.textContent=P.name;$('[data-s-price]').textContent=d.main+d.per;$('[data-s-label]').textContent=P.trial?'Due today':'Total';$('[data-s-total]').textContent=fmt(d.due+addons());}}
function addons(){return $$('input[name=addon]:checked').reduce(function(s,i){return s+Number(i.value)},0)}
function check(i){var ok=i.type==='email'?/^\\S+@\\S+\\.\\S+$/.test(i.value):i.type==='password'?i.value.length>=8:i.value.trim()!=='';var e=i.parentNode.querySelector('.err');if(e){e.hidden=ok;e.textContent=ok?'':(i.type==='email'?'Enter a valid email, like name@example.com':i.type==='password'?'Use at least 8 characters':'Please fill this in');}i.setAttribute('aria-invalid',String(!ok));return ok}
if(VALIDATE)$$('.field input').forEach(function(i){i.addEventListener('blur',function(){check(i)})});
$$('[data-plan]').forEach(function(el){el.addEventListener('click',function(){plan=el.dataset.plan;render()})});
$$('[data-period]').forEach(function(b){b.addEventListener('click',function(){period=b.dataset.period;render()})});
$$('[data-go]').forEach(function(b){b.addEventListener('click',function(e){e.stopPropagation();plan=b.dataset.go;render();var P=PLANS[plan];if(!P.paid||P.sales||!STEPS.length){done();return}step=0;showStep();show('checkout')})});
$$('input[name=addon]').forEach(function(i){i.addEventListener('change',showStep)});
$('[data-back]').addEventListener('click',function(){if(step>0){step--;showStep()}else show('paywall')});
$('form').addEventListener('submit',function(e){e.preventDefault();var fs=$('[data-step="'+step+'"]');var ok=$$('.field input',fs).map(check).every(Boolean);var pay=$$('input[name=pay]',fs);if(pay.length&&!pay.some(function(x){return x.checked}))ok=false;if(!ok){var bad=$('[aria-invalid=true]',fs)||pay[0];if(bad)bad.focus();return}if(step<STEPS.length-1){step++;showStep()}else done()});
function done(){var P=PLANS[plan];$('[data-done-title]').textContent=P.paid?(P.trial?'Your trial has started':'Payment complete'):(P.sales?'Thanks, we\\u2019ll be in touch':'You\\u2019re all set');$('[data-done-body]').textContent=P.paid?P.name+' is active.':'This ends the prototype.';show('done')}
var dl=$('[data-decline]');if(dl)dl.addEventListener('click',function(){$('[data-done-title]').textContent='Dismissed';$('[data-done-body]').textContent='The visitor continues with the free experience.';show('done')});
$('[data-restart]').addEventListener('click',function(){show('paywall')});
render();
})();
</script></body></html>`;
}

/** Design tokens in W3C DTCG format (importable via Tokens Studio / Figma variables import plugins). */
export function paywallTokens(p: Paywall): string {
  const s = p.style, t = ctaTokens(p.cta);
  const c = (v: string) => ({ $type: 'color', $value: v });
  const d = (v: number) => ({ $type: 'dimension', $value: `${v}px` });
  return JSON.stringify({
    $description: `Design tokens for “${p.name}” (Conversion Studio)`,
    color: { background: c(s.bg), surface: c(s.surface), text: c(s.text), muted: c(mix(s.text, s.surface, 0.38)), border: c(mix(s.text, s.surface, 0.85)), accent: c(s.accent), 'on-accent': c(contrast('#ffffff', s.accent) >= contrast('#111111', s.accent) ? '#ffffff' : '#111111') },
    radius: { card: d(s.radius), button: d(t.radius), field: d(Math.min(s.radius, 10)) },
    space: { 'card-padding': d(s.density === 'compact' ? 14 : s.density === 'spacious' ? 30 : 22), gap: d(16) },
    size: { 'button-height': d(Math.max(t.height, t.minTarget)), 'field-height': d(44), 'min-target': d(Math.max(24, t.minTarget)) },
    typography: {
      family: { $type: 'fontFamily', $value: s.font },
      headline: { $type: 'typography', $value: { fontFamily: s.font, fontSize: `${s.headlineSize}px`, fontWeight: 750, lineHeight: 1.15, letterSpacing: '-0.6px' } },
      price: { $type: 'typography', $value: { fontFamily: s.font, fontSize: '34px', fontWeight: 750, lineHeight: 1.1 } },
      body: { $type: 'typography', $value: { fontFamily: s.font, fontSize: '15px', fontWeight: 400, lineHeight: 1.5 } },
      button: { $type: 'typography', $value: { fontFamily: t.fontFamily, fontSize: `${t.fontSize}px`, fontWeight: t.fontWeight, lineHeight: 1.2 } },
    },
    motion: { duration: { $type: 'duration', $value: s.animation === 'none' ? '0ms' : s.animation === 'lively' ? '320ms' : '180ms' }, easing: { $type: 'cubicBezier', $value: [0.2, 0, 0, 1] } },
  }, null, 2);
}

export function paywallSpec(p: Paywall): string {
  const e = evaluatePaywall(p);
  const L: string[] = [];
  L.push(`# ${p.name}: developer & design spec`, '', `Type: ${p.kind} · Platform: ${p.platform} · Pricing model: ${p.pricing.model} · Currency: ${p.pricing.currency}`, '');
  L.push('## Plans', '', '| Plan | Monthly | Annual (per year) | One-off | Trial | Badge | Recommended | Button |', '|---|---|---|---|---|---|---|---|');
  for (const pl of p.plans) L.push(`| ${pl.name} | ${pl.monthly ? money(pl.monthly, p.pricing.currency) : '—'} | ${pl.annual ? money(pl.annual, p.pricing.currency) : '—'} | ${pl.lifetime ? money(pl.lifetime, p.pricing.currency) : '—'} | ${pl.trialDays ? `${pl.trialDays} days` : '—'} | ${pl.badge || '—'} | ${pl.highlight ? 'yes' : ''} | ${pl.ctaLabel} |`);
  L.push('', `Default plan: **${p.plans.find((x) => x.id === p.pricing.defaultPlanId)?.name ?? p.plans[0]?.name}** · Default billing: **${p.pricing.defaultPeriod}** · Periods offered: ${p.pricing.periods.join(', ')}`, '');
  L.push('### Pricing rules', `- Annual savings label: ${p.pricing.showAnnualSavings ? 'computed as 1 − annual ÷ (monthly × 12), rounded; hide when ≤ 0' : 'off'}`, `- Per-day framing: ${p.pricing.perDayFraming ? 'shown next to, never instead of, the billed amount' : 'off'}`, `- Tax: ${p.pricing.taxIncluded ? 'included in displayed prices' : 'added at payment; say so next to the price'}`, `- Fees: ${p.pricing.fees ? `${money(p.pricing.fees, p.pricing.currency)}, ${p.pricing.feesShownUpfront ? 'shown from the first screen' : 'currently only shown in checkout (flagged)'}` : 'none'}`);
  if (p.pricing.discount.enabled) L.push(`- Discount: ${p.pricing.discount.percent}% “${p.pricing.discount.label}”${p.pricing.discount.deadline ? `, ends ${p.pricing.discount.deadline}` : ''}${p.pricing.discount.countdown ? ', countdown shown' : ''}. Countdown must read from the real server-side end date.`);
  for (const pl of p.plans.filter((x) => x.compareAt)) L.push(`- ${pl.name} reference price ${money(pl.compareAt, p.pricing.currency)} (30-day low: ${pl.priorLowest30d ? money(pl.priorLowest30d, p.pricing.currency) : 'not provided'})`);
  for (const pl of p.plans.filter(isPaid)) { const r = renewalText(p, pl, p.pricing.defaultPeriod); if (r && p.trust.showRenewalTerms) L.push(`- Renewal text (${pl.name}): “${r}”`); }
  L.push('', '## Copy', `- Eyebrow: ${p.copy.eyebrow || '—'}`, `- Headline: ${p.copy.headline}`, `- Subheadline: ${p.copy.subheadline || '—'}`, `- Benefits: ${p.copy.valueProps.join(' · ') || '—'}`, `- Decline: ${p.copy.declineLabel || '—'}`, '');
  L.push('## Checkout', `- Steps: ${enabledSteps(p).join(' → ') || 'none (direct)'}`, `- Guest checkout: ${p.checkout.guestCheckout ? 'yes' : 'no'} · Account required: ${p.checkout.accountRequired ? 'yes' : 'no'}`, `- Payment methods (in order): ${p.checkout.payments.join(', ')}${p.checkout.expressFirst ? ' (wallets first)' : ''}`, `- Order summary: ${p.checkout.orderSummary} · Inline validation on blur: ${p.checkout.inlineValidation ? 'yes' : 'no'} · Autofill attributes: ${p.checkout.autofill ? 'yes' : 'no'} · Progress indicator: ${p.checkout.progressIndicator ? 'yes' : 'no'}`, `- Add-ons: ${p.checkout.addOns.map((a) => `${a.label} (${money(a.price, p.pricing.currency)}, ${a.preselected ? 'PRE-SELECTED: change to opt-in' : 'opt-in'})`).join('; ') || 'none'}`, `- Cancellation flow: ${p.checkout.cancelFlow}`, '');
  L.push('## Layout & responsive behaviour', `- Desktop: ${p.style.layout === 'cards' ? `${p.plans.length} plan cards in a row` : 'single-column plan list with radio selection and one primary button'}`, '- Tablet (≤ 900px): cards wrap to 2 columns', '- Mobile (≤ 480px): stack plans vertically; primary button full width, ≥ 48px tall; comparison table collapses to per-plan lists', '');
  L.push('## Accessibility requirements', '- Plan choice and billing toggle are radio groups (`role="radiogroup"`, arrow-key navigable); selected state not conveyed by colour alone', '- All text ≥ 4.5:1 contrast; accent borders/badges ≥ 3:1 against cards', '- Targets ≥ 24×24 CSS px (WCAG 2.5.8), primary actions ≥ 44px', '- Errors are announced (`role="alert"`) and linked to fields (`aria-describedby`); focus moves to the first invalid field', '- Honour `prefers-reduced-motion`; countdowns must not be announced every second (`aria-live="off"`)', '- Comparison table uses `<th scope>` headers and a caption', '');
  if (p.segments.length) { L.push('## Audience variations (behaviour & channel only)'); for (const s of p.segments) L.push(`- **${s.name}** (${segmentLabel(s)}): ${Object.entries(s.overrides).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${k} = ${k === 'defaultPlanId' ? p.plans.find((x) => x.id === v)?.name : v}`).join(', ') || 'no overrides'}`); L.push(''); }
  L.push('## Tokens', 'See the DTCG tokens export (`*.tokens.json`).', '', `## Quality gate`, `Overall ${e.overall}/100 (${band(e.overall).label}). Deceptive patterns: ${e.ethics.length ? e.ethics.map((x) => x.title).join('; ') : 'none'}.`);
  return L.join('\n');
}

export function paywallReport(p: Paywall): string {
  const e = evaluatePaywall(p);
  const L: string[] = [];
  const used = new Set<string>();
  L.push(`# Paywall evaluation: ${p.name}`, '', `Generated ${new Date().toISOString().slice(0, 10)} by Conversion Studio.`, '');
  L.push('> Scores are heuristic design assessments based on published research, standards and conventions. They are **not** measured or predicted conversion rates. “Estimated conversion potential” is a composite index; validate it with a controlled experiment before acting on it.', '');
  L.push(`## Summary`, `- Overall: **${e.overall}/100** (${band(e.overall).label})`, `- Estimated conversion potential (heuristic): ${e.scores.conversion}/100`, `- Deceptive patterns: ${e.ethics.length}`, '');
  L.push('## Dimension scores', '', '| Dimension | Score | What it measures |', '|---|---|---|');
  for (const d of DIMS) L.push(`| ${d.label} | ${e.scores[d.id]} | ${d.help} |`);
  L.push('', '## Ethics check', '');
  for (const c of ethicsChecklist(e)) L.push(`- ${c.pass ? '✅' : '❌'} ${c.label}${c.pass ? '' : `: ${c.decision!.why}`}`);
  const sec = (title: string, list: typeof e.decisions) => {
    if (!list.length) return;
    L.push('', `## ${title}`, '');
    for (const d of list) {
      d.sources.forEach((s) => used.add(s));
      L.push(`### ${d.title}`, `*${d.area} · evidence: ${d.evidence} · confidence: ${d.confidence}${d.ethics ? ' · ETHICS' : ''}* · impact: ${Object.entries(d.impacts).map(([k, v]) => `${DIMS.find((x) => x.id === k)?.short} ${v! > 0 ? '+' : ''}${v}`).join(', ')}`, '', `- **Why:** ${d.why}`, `- **Principles:** ${d.principles.join(', ')}`, `- **${d.polarity === 'negative' ? 'Improvement' : 'Keep it strong'}:** ${d.improvement}`, `- **Trade-offs:** ${d.tradeoffs}`, '');
    }
  };
  sec('Issues to address', e.decisions.filter((d) => d.polarity === 'negative'));
  sec('What is working', e.decisions.filter((d) => d.polarity === 'positive'));
  L.push('', '## Behavioural principles in this design', '');
  for (const pr of PRINCIPLES) { const a = pr.assess(p); pr.sources.forEach((s) => used.add(s)); L.push(`- **${pr.name}** (${a.status}): ${a.text} *Limits:* ${pr.limits}`); }
  L.push('', '## Suggested experiments', '- Test the highest-impact issue fix against the current design (one change at a time).', '- Primary metric: completed purchases or trial starts per visitor. Guardrails: refunds, cancellations within 30 days, support contacts.', '- Size the test before starting (CTA studio → Experiment tab has a calculator).', '');
  L.push('## Sources', '');
  for (const id of used) { const s = sourceById(id); if (s) L.push(`- ${s.title}. ${s.org}. ${s.url}`); }
  return L.join('\n');
}
