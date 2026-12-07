// Learning hub: the principle library (with ethics and limits) + hands-on self-experiments.
import { RuleAccuracy } from './accuracy/RuleAccuracy';
import { useState } from 'react';
import { PRINCIPLES } from '../paywall/principles';
import { PrincipleBody } from './paywall/PaywallInsights';
import { Learn } from './behavior/Learn';
import { useLearn } from '../lib/behaviorStore';
import { Segmented, cx } from './ui';

export type LearnTab = 'library' | 'exercises' | 'accuracy';
export function LearnHub({ onOpenStudio, tab: tabProp, onTab }: { onOpenStudio: () => void; tab?: LearnTab; onTab?: (t: LearnTab) => void }) {
  const [localTab, setLocalTab] = useState<LearnTab>('library');
  const tab = tabProp ?? localTab;
  const setTab = (t: LearnTab) => (onTab ? onTab(t) : setLocalTab(t));
  const [open, setOpen] = useState<string>(PRINCIPLES[0].id);
  const [learn, setLearn] = useLearn();
  const pr = PRINCIPLES.find((x) => x.id === open)!;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto max-w-5xl px-5 py-8">
        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent-700">Learn</div>
        <h2 className="mt-1 font-display text-[40px] leading-tight text-ink-950">How people decide to buy</h2>
        <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-ink-600">Twelve principles from psychology and UX research, each with how to use it ethically, the misuse to avoid, and the limits of the evidence. Then try short experiments with your own measurements. This is the one place for learning: Design’s Psychology tab applies the same principles to your design.</p>
        <div className="mt-5"><Segmented label="Learn section" value={tab} onChange={setTab} options={[{ value: 'library', label: 'Principle library' }, { value: 'exercises', label: 'Try it yourself' }, { value: 'accuracy', label: 'Rule accuracy' }]} /></div>
        {tab === 'accuracy' ? <RuleAccuracy /> : tab === 'library' ? (
          <div className="mt-5 grid items-start gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
            <ul className="space-y-0.5" aria-label="Principles">
              {PRINCIPLES.map((x) => (
                <li key={x.id}><button type="button" aria-current={open === x.id ? 'true' : undefined} onClick={() => setOpen(x.id)} className={cx('w-full rounded-md px-3 py-2 text-left text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', open === x.id ? 'bg-accent-100 font-medium text-accent-700' : 'text-ink-700 hover:bg-ink-100')}>{x.name}</button></li>
              ))}
            </ul>
            <article className="rounded-xl border border-ink-200 bg-surface">
              <h3 className="px-4 pt-4 font-display text-[28px] text-ink-950">{pr.name}</h3>
              <div className="px-1.5 pb-2 text-[14px]"><PrincipleBody pr={pr} /></div>
              <div className="border-t border-ink-200 px-4 py-3 text-[12px] text-ink-500">See how your current design uses it: <button type="button" className="font-medium text-accent-700 underline" onClick={onOpenStudio}>open Design → Psychology tab</button></div>
            </article>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-ink-200 bg-surface p-4"><Learn data={learn} set={setLearn} /></div>
        )}
      </div>
    </div>
  );
}
