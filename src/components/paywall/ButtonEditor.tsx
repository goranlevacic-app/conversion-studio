// The full CTA studio editor, embedded for the paywall's main button: every visual,
// interaction, copy and accessibility setting, a live preview on the paywall's colours,
// and the CTA findings with one-click fixes.
import { useState } from 'react';
import type { Paywall } from '../../paywall/types';
import type { DeepPartial } from '../../engine/defaults';
import type { CTAConfig } from '../../engine/types';
import { mergeCTA } from '../../engine/defaults';
import { evaluate } from '../../engine/scoring';
import { ConfigPanel } from '../ConfigPanel';
import { CTAButton } from '../CTAButton';
import { Btn, EvidenceBadge, Modal, Toggle, Icon, I } from '../ui';

type Up = (fn: (p: Paywall) => Paywall, key?: string) => void;

export function ButtonEditor({ p, up, onClose }: { p: Paywall; up: Up; onClose: () => void }) {
  const [advanced, setAdvanced] = useState(false);
  const [locale, setLocale] = useState('en');
  const e = evaluate(p.cta);
  const change = (partial: DeepPartial<CTAConfig>) => up((x) => ({ ...x, cta: mergeCTA(x.cta, partial) }), 'cta-detail');
  const issues = e.findings.slice(0, 8);
  return (
    <Modal size="xl" title="Main button: full editor" onClose={onClose} footer={<Btn variant="primary" onClick={onClose}>Done</Btn>}>
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        <div className="max-h-[68vh] overflow-y-auto pr-1">
          <div className="mb-2"><Toggle label="Show advanced settings" checked={advanced} onChange={setAdvanced} /></div>
          <ConfigPanel config={p.cta} onChange={change} advanced={advanced} locale={locale} onLocale={setLocale} />
        </div>
        <div className="space-y-3">
          <div className="rounded-lg p-6 text-center" style={{ background: p.style.surface }}>
            <CTAButton config={p.cta} locale={locale} />
          </div>
          <div className="flex items-center justify-between text-xs"><span className="font-semibold">Button score</span><span className="font-semibold tabular-nums">{e.overall}/100</span></div>
          {issues.length ? (
            <ul className="space-y-1.5">
              {issues.map((f) => (
                <li key={f.ruleId} className="rounded-md border border-border p-2 text-xs">
                  <div className="flex items-start gap-2"><span className="flex-1 font-medium text-foreground">{f.title}</span><EvidenceBadge e={f.evidence} /></div>
                  <p className="mt-0.5 text-xs text-subtle-foreground">{f.suggestion}</p>
                  {f.fix && <Btn size="xs" className="mt-1" onClick={() => up((x) => ({ ...x, cta: f.fix!(x.cta) }))}><Icon d={I.wand} size={11} /> {f.fixLabel ?? 'Fix'}</Btn>}
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted-foreground">No issues found for this button.</p>}
          <p className="text-2xs text-muted-foreground">Plan buttons use each plan’s own label with this styling. Colour changes here override the accent from Style.</p>
        </div>
      </div>
    </Modal>
  );
}
