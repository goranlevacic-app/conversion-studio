import { useState } from 'react';
import type { CTAConfig } from '../engine/types';
import { generate, refine, type GenerationResult } from '../engine/generator';
import { evaluate } from '../engine/scoring';
import { CTAButton } from './CTAButton';
import { Btn, Icon, I } from './ui';

const EXAMPLES = [
  'Create a primary CTA for a mobile banking application targeting first-time users who want to open a personal bank account.',
  'Add-to-cart button for a fashion e-commerce product page, returning customers with high intent.',
  'Newsletter signup popup for a news site, first-time visitors who are just browsing.',
  'Free trial CTA in the hero of a B2B SaaS landing page.',
  'Delete account button in settings of a SaaS web app.',
  'Book a table button for a restaurant website on mobile, for older users.',
];

export function Generator({ active, onApply, onAddVariants }: { active: CTAConfig; onApply: (c: CTAConfig, label: string) => void; onAddVariants: (vs: CTAConfig[]) => void }) {
  const [prompt, setPrompt] = useState(EXAMPLES[0]);
  const [res, setRes] = useState<GenerationResult | null>(null);
  const [instr, setInstr] = useState('');
  const [log, setLog] = useState<string[]>([]);
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
      <section className="space-y-3 rounded-lg border border-ink-200 bg-surface p-3">
        <h2 className="text-[13px] font-semibold">Describe the scenario</h2>
        <label className="sr-only" htmlFor="gen-prompt">Scenario description</label>
        <textarea id="gen-prompt" rows={4} className="w-full rounded-md border border-ink-200 p-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-accent-500/30" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="flex flex-wrap gap-1">{EXAMPLES.slice(1).map((e) => <button key={e} type="button" onClick={() => setPrompt(e)} className="rounded-full border border-ink-200 px-2 py-0.5 text-left text-[11px] text-ink-600 hover:border-accent-500">{e.length > 56 ? e.slice(0, 54) + '…' : e}</button>)}</div>
        <Btn variant="primary" onClick={() => setRes(generate(prompt))}><Icon d={I.wand} size={13} />Generate CTA</Btn>
        <p className="text-[11px] text-ink-500">Runs a transparent, rule-based parser locally. No text is sent to any external service. See README → “AI provider” to connect an LLM through the same interface.</p>
        {res && (
          <div className="space-y-2 border-t border-ink-100 pt-3">
            <p className="text-[11px] text-ink-500">Detected: {res.detected.map((d) => <span key={d} className="mr-1 inline-block rounded bg-ink-100 px-1.5 py-px font-mono text-[10px] text-ink-700">{d}</span>)}</p>
            <table className="w-full text-[12px]"><tbody>{res.decisions.map((d) => <tr key={d.area} className="border-t border-ink-100 align-top"><th className="w-24 py-1 pr-2 text-left font-medium text-ink-600">{d.area}</th><td className="py-1"><span className="font-medium text-ink-900">{d.decision}</span><br /><span className="text-[11px] text-ink-500">{d.why}</span></td></tr>)}</tbody></table>
            <div className="rounded-md bg-ink-50 p-2 text-[12px]"><strong className="text-[11px] uppercase tracking-wide text-ink-500">Suggested testing hypothesis</strong><br />{res.hypothesis}</div>
          </div>
        )}
      </section>
      <section className="space-y-3">
        {res ? (
          <div className="space-y-3 rounded-lg border border-ink-200 bg-surface p-3">
            <div className="flex items-center justify-between"><h2 className="text-[13px] font-semibold">Generated CTA</h2><span className="rounded bg-green-100 px-1.5 text-[12px] font-bold text-green-800">{evaluate(res.config).overall}</span></div>
            <div className="rounded-md p-6" style={{ background: res.config.visual.surfaceBg }}><CTAButton config={res.config} /></div>
            <p className="text-[12px] font-medium text-ink-700">Alternative variants</p>
            <div className="flex flex-wrap gap-3">{res.variants.map((v) => <div key={v.id} className="space-y-1"><CTAButton config={v} showSupporting={false} /><p className="text-[11px] text-ink-500">score {evaluate(v).overall}</p></div>)}</div>
            <div className="flex flex-wrap gap-2 pt-1">
              <Btn variant="primary" onClick={() => onApply({ ...res.config, id: active.id, name: active.name }, 'Applied generated CTA')}>Replace current variant</Btn>
              <Btn onClick={() => onAddVariants([res.config, ...res.variants])}>Add all as variants ({1 + res.variants.length})</Btn>
            </div>
          </div>
        ) : <div className="grid h-40 place-items-center rounded-lg border border-dashed border-ink-300 text-[12px] text-ink-500">Generate to see a CTA here</div>}
        <div className="space-y-2 rounded-lg border border-ink-200 bg-surface p-3">
          <h2 className="text-[13px] font-semibold">Refine the current variant ({active.name})</h2>
          <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (!instr.trim()) return; const r = refine(instr, active); onApply(r.config, `Refine: ${instr}`); setLog((l) => [...r.changes.map((c) => `“${instr}” → ${c}`), ...l].slice(0, 12)); setInstr(''); }}>
            <label className="sr-only" htmlFor="refine">Refinement instruction</label>
            <input id="refine" className="min-w-0 flex-1 rounded-md border border-ink-200 px-2 py-1.5 text-[13px] focus:outline-none focus:ring-2 focus:ring-accent-500/30" placeholder='e.g. make it green, pill shaped, label to "Book now"' value={instr} onChange={(e) => setInstr(e.target.value)} />
            <Btn type="submit" variant="primary">Apply</Btn>
          </form>
          <p className="text-[11px] text-ink-500">Understands colour names, bigger/smaller, pill/square, outline/solid, gradient, icon, full width, shadow, shorter, friendlier/formal, urgent, returning users, mobile, sticky, modal, accessible, and label to "…".</p>
          {log.length > 0 && <ul className="space-y-0.5 text-[11px] text-ink-700">{log.map((l, i) => <li key={i}>• {l}</li>)}</ul>}
        </div>
      </section>
    </div>
  );
}
