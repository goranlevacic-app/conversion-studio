// Automated accessibility check across the whole flow. Each stage of the prototype (paywall,
// every checkout step, with and without errors, and the success screen) is rendered for real
// and tested with axe-core (WCAG 2.0–2.2 A/AA rules), plus keyboard order and error
// announcement checks. Automated tools find only part of the problems: the report says so.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Paywall, PaymentMethod } from '../../paywall/types';
import { enabledSteps, isPaid } from '../../paywall/model';
import { PaywallPreview, DEVICE_WIDTH, type Device, type PreviewInitial } from './PaywallPreview';
import { Btn, cx } from '../ui';

interface StageDef { id: string; label: string; initial: PreviewInitial }
export interface StageResult {
  id: string; label: string;
  violations: { id: string; impact: string; help: string; helpUrl: string; tags: string[]; nodes: { target: string; summary: string }[] }[];
  incomplete: number; passes: number;
  order: string[]; // keyboard focus order (accessible names)
  announce: { ok: boolean; text: string }[];
}

const STEP_LABEL: Record<string, string> = { account: 'Account', contact: 'Contact', shipping: 'Shipping', billing: 'Billing', payment: 'Payment', review: 'Review' };

export function stagesFor(p: Paywall): StageDef[] {
  const out: StageDef[] = [{ id: 'paywall', label: 'Paywall', initial: { stage: 'paywall' } }];
  const steps = enabledSteps(p);
  const pay: PaymentMethod | undefined = p.checkout.payments.includes('card') ? 'card' : p.checkout.payments[0];
  if (p.plans.some(isPaid)) steps.forEach((k, i) => {
    out.push({ id: `step-${k}`, label: `Checkout: ${STEP_LABEL[k]}`, initial: { stage: 'checkout', step: i, pay: k === 'payment' ? pay : undefined } });
    if (k !== 'review') out.push({ id: `step-${k}-errors`, label: `Checkout: ${STEP_LABEL[k]} with errors shown`, initial: { stage: 'checkout', step: i, showErrors: true, pay: k === 'payment' ? pay : undefined } });
  });
  out.push({ id: 'success', label: 'Confirmation', initial: { stage: 'success' } });
  return out;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
function nameOf(el: Element): string {
  const aria = el.getAttribute('aria-label');
  if (aria) return aria;
  const id = el.getAttribute('id');
  if (id) { const l = el.ownerDocument.querySelector(`label[for="${id}"]`); if (l) return (l.textContent ?? '').trim(); }
  const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (t) return t.length > 48 ? t.slice(0, 47) + '…' : t;
  return `(${el.tagName.toLowerCase()} without a name)`;
}

function extraChecks(root: HTMLElement, def: StageDef): StageResult['announce'] {
  const res: StageResult['announce'] = [];
  const pos = [...root.querySelectorAll('[tabindex]')].filter((e) => Number(e.getAttribute('tabindex')) > 0);
  res.push(pos.length ? { ok: false, text: `${pos.length} element(s) use a positive tabindex, which breaks the natural keyboard order.` } : { ok: true, text: 'No positive tabindex: keyboard order follows the page.' });
  if (def.initial.showErrors) {
    const invalid = [...root.querySelectorAll('[aria-invalid="true"]')];
    const alerts = root.querySelectorAll('[role="alert"],[aria-live="assertive"],[aria-live="polite"]');
    if (!invalid.length && !alerts.length) res.push({ ok: true, text: 'No form errors on this step.' });
    else {
      const unlinked = invalid.filter((el) => { const ids = (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean); return !ids.some((i) => root.querySelector(`#${CSS.escape(i)}`)); });
      res.push(unlinked.length ? { ok: false, text: `${unlinked.length} invalid field(s) aren’t linked to their error message (aria-describedby).` } : { ok: true, text: `${invalid.length} invalid field(s), each linked to its error message.` });
      res.push(alerts.length ? { ok: true, text: `Errors are announced to screen readers (${alerts.length} alert/live region).` } : { ok: false, text: 'Errors are shown but not announced (no role="alert" or live region).' });
    }
  }
  const radiogroups = [...root.querySelectorAll('[role="radiogroup"]')];
  const unnamed = radiogroups.filter((g) => !g.getAttribute('aria-label') && !g.getAttribute('aria-labelledby'));
  if (radiogroups.length) res.push(unnamed.length ? { ok: false, text: `${unnamed.length} radio group(s) have no accessible name.` } : { ok: true, text: `${radiogroups.length} choice group(s) are named for screen readers.` });
  return res;
}

const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))));

export function A11yAudit({ p, onClose }: { p: Paywall; onClose: () => void }) {
  const [device, setDevice] = useState<Device>(p.platform === 'mobile-web' || p.platform === 'native-mobile' ? 'mobile' : 'desktop');
  const stages = stagesFor(p);
  const [i, setI] = useState(-1); // -1 = not started; stages.length = done
  const [results, setResults] = useState<StageResult[]>([]);
  const [error, setError] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const running = i >= 0 && i < stages.length;

  useEffect(() => {
    if (!running) return;
    let alive = true;
    (async () => {
      try {
        const axe = (await import('axe-core')).default;
        await nextFrame(); await new Promise((r) => setTimeout(r, 60));
        const el = host.current?.querySelector('[data-testid="paywall-preview"]') as HTMLElement | null;
        if (!el || !alive) return;
        const r = await axe.run(el, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
          resultTypes: ['violations', 'incomplete'],
        });
        const def = stages[i];
        const order = [...el.querySelectorAll(FOCUSABLE)].filter((e) => (e as HTMLElement).offsetParent !== null).map(nameOf);
        const res: StageResult = {
          id: def.id, label: def.label, passes: r.passes.length, incomplete: r.incomplete.length, order, announce: extraChecks(el, def),
          violations: r.violations.map((v) => ({ id: v.id, impact: v.impact ?? 'minor', help: v.help, helpUrl: v.helpUrl, tags: v.tags.filter((t) => /^wcag\d/.test(t)), nodes: v.nodes.slice(0, 5).map((n) => ({ target: String(n.target.join(' ')), summary: (n.failureSummary ?? '').split('\n').slice(1, 2).join(' ').trim() })) })),
        };
        if (!alive) return;
        setResults((x) => [...x, res]);
        setI((x) => x + 1);
      } catch (e) { if (alive) { setError(String((e as Error)?.message ?? e)); setI(stages.length); } }
    })();
    return () => { alive = false; };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => { setResults([]); setError(''); setI(0); };
  const total = results.reduce((s, r) => s + r.violations.length, 0);
  const problems = results.reduce((s, r) => s + r.announce.filter((a) => !a.ok).length, 0);

  return createPortal(
    <div className="fixed inset-0 z-[70] flex bg-black/70" role="dialog" aria-modal="true" aria-label="Accessibility check">
      <div className="m-auto flex h-[92vh] w-[min(1280px,96vw)] overflow-hidden rounded-xl border border-border bg-card shadow-lg">
        <div className="flex w-[420px] flex-none flex-col border-r border-border">
          <div className="border-b border-border p-4">
            <h2 className="text-lg font-semibold">Accessibility check</h2>
            <p className="mt-1 text-xs leading-relaxed text-subtle-foreground">Renders every stage of the flow, including checkout steps with errors showing, and tests it with axe-core against WCAG 2.2 A/AA rules. It also lists the keyboard order and checks that errors are announced.</p>
            <div className="mt-3 flex items-center gap-2">
              <div role="radiogroup" aria-label="Device" className="inline-flex rounded-md border border-border p-0.5 text-xs">
                {(['desktop', 'mobile'] as Device[]).map((d) => <button key={d} type="button" role="radio" aria-checked={device === d} disabled={running} onClick={() => setDevice(d)} className={cx('rounded px-2 py-0.5 capitalize', device === d ? 'bg-ink-200 font-medium text-foreground' : 'text-muted-foreground')}>{d}</button>)}
              </div>
              <Btn variant="primary" onClick={start} disabled={running}>{running ? `Checking ${i + 1} of ${stages.length}…` : results.length ? 'Run again' : `Check ${stages.length} stages`}</Btn>
              <Btn variant="ghost" onClick={onClose}>Close</Btn>
            </div>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4" aria-live="polite">
            {error && <p className="rounded-md bg-danger-50 p-2 text-xs text-destructive-text border border-danger-200" role="alert">The check couldn’t run: {error}</p>}
            {i === stages.length && !error && (
              <div className={cx('rounded-lg p-3 text-sm', total || problems ? 'bg-warning-50 text-warning-text' : 'bg-success-50 text-success-text')}>
                <strong>{total ? `${total} rule violation${total > 1 ? 's' : ''}` : 'No rule violations'}{problems ? ` and ${problems} other problem${problems > 1 ? 's' : ''}` : ''}</strong> across {results.length} stages.
                <p className="mt-1 text-xs opacity-80">Automated checks find only some accessibility problems. Also try the flow with a keyboard only, and with a screen reader (VoiceOver, NVDA or TalkBack).</p>
              </div>
            )}
            {results.map((r) => (
              <details key={r.id} open={r.violations.length > 0 || r.announce.some((a) => !a.ok)} className="rounded-lg border border-border">
                <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium">
                  <span aria-hidden className={cx('h-2 w-2 rounded-full', r.violations.length ? 'bg-destructive' : r.announce.some((a) => !a.ok) ? 'bg-warning' : 'bg-success')} />
                  <span className="flex-1">{r.label}</span>
                  <span className="text-2xs font-normal text-muted-foreground">{r.violations.length} issue{r.violations.length === 1 ? '' : 's'} · {r.passes} passed{r.incomplete ? ` · ${r.incomplete} to check by hand` : ''}</span>
                </summary>
                <div className="space-y-2 border-t border-border px-3 py-2 text-xs">
                  {r.violations.map((v) => (
                    <div key={v.id} className="rounded-md bg-danger-50/60 p-2">
                      <div className="font-medium text-foreground">{v.help} <span className="text-2xs font-normal uppercase text-destructive-text">{v.impact}</span></div>
                      <div className="text-2xs text-muted-foreground">{v.tags.join(', ')} · <a className="underline" href={v.helpUrl} target="_blank" rel="noreferrer">How to fix ↗</a></div>
                      <ul className="mt-1 list-disc pl-4 text-2xs text-subtle-foreground">{v.nodes.map((n, k) => <li key={k}><code>{n.target}</code>{n.summary && `: ${n.summary}`}</li>)}</ul>
                    </div>
                  ))}
                  <ul className="space-y-0.5">{r.announce.map((a, k) => <li key={k} className={a.ok ? 'text-subtle-foreground' : 'font-medium text-warning-text'}>{a.ok ? '✓' : '!'} {a.text}</li>)}</ul>
                  <div>
                    <div className="text-2xs font-medium text-muted-foreground">Keyboard order ({r.order.length})</div>
                    <ol className="mt-0.5 list-decimal pl-5 text-xs text-subtle-foreground">{r.order.map((o, k) => <li key={k}>{o}</li>)}</ol>
                  </div>
                </div>
              </details>
            ))}
            {i === -1 && <p className="text-xs text-muted-foreground">Stages: {stages.map((s) => s.label).join(' · ')}</p>}
          </div>
        </div>
        <div className="studio-canvas min-w-0 flex-1 overflow-auto p-4" ref={host} aria-hidden={!running}>
          {running ? (
            <div style={{ width: DEVICE_WIDTH[device] }}>
              {/* Rendered at true size: target-size and contrast are measured on real pixels. */}
              <PaywallPreview key={`${stages[i].id}-${device}`} paywall={p} device={device} annotate={false} initial={stages[i].initial} />
            </div>
          ) : <div className="grid h-full place-items-center text-sm text-muted-foreground">{i === -1 ? 'Each stage appears here while it’s checked.' : 'Done. Results are on the left.'}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
