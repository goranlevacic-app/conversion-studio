// Learning hub: the principle library (with ethics and limits) + hands-on self-experiments.
import { RuleAccuracy } from './accuracy/RuleAccuracy';
import { PredictionAccuracy } from './accuracy/PredictionAccuracy';
import { useState } from 'react';
import { PRINCIPLES } from '../paywall/principles';
import { PrincipleBody } from './paywall/PaywallInsights';
import { Learn } from './behavior/Learn';
import { useLearn } from '../lib/behaviorStore';
import { Segmented, cx, WIDTH } from './ui';

export type LearnTab = 'library' | 'exercises' | 'accuracy' | 'predictions';
export function LearnHub({ onOpenStudio, tab: tabProp, onTab }: { onOpenStudio: () => void; tab?: LearnTab; onTab?: (t: LearnTab) => void }) {
  const [localTab, setLocalTab] = useState<LearnTab>('library');
  const tab = tabProp ?? localTab;
  const setTab = (t: LearnTab) => (onTab ? onTab(t) : setLocalTab(t));
  const [open, setOpen] = useState<string>(PRINCIPLES[0].id);
  const [learn, setLearn] = useLearn();
  const pr = PRINCIPLES.find((x) => x.id === open)!;
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className={cx(WIDTH.working, 'px-5 py-8')}>
        <h2 className="text-3xl font-semibold leading-tight tracking-[-0.025em] text-foreground">How people decide to buy</h2>
        <p className="mt-2 max-w-2xl text-base leading-relaxed text-subtle-foreground">Twelve principles from psychology and UX research, each with how to use it ethically, the misuse to avoid, and the limits of the evidence. Then try short experiments with your own measurements. This is the one place for learning: Design’s Psychology tab applies the same principles to your design.</p>
        <div className="mt-5"><Segmented label="Learn section" value={tab} onChange={setTab} options={[{ value: 'library', label: 'Principle library' }, { value: 'exercises', label: 'Try it yourself' }, { value: 'accuracy', label: 'Rule accuracy' }, { value: 'predictions', label: 'Prediction accuracy' }]} /></div>
        {tab === 'accuracy' ? <RuleAccuracy /> : tab === 'predictions' ? <PredictionAccuracy /> : tab === 'library' ? (
          <div className="mt-5 grid items-start gap-4 md:grid-cols-[240px_minmax(0,1fr)]">
            <ul className="space-y-0.5" aria-label="Principles">
              {PRINCIPLES.map((x) => (
                <li key={x.id}><button type="button" aria-current={open === x.id ? 'true' : undefined} onClick={() => setOpen(x.id)} className={cx('w-full rounded-md px-3 py-2 text-left text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', open === x.id ? 'bg-accent-100 font-medium text-primary-text' : 'text-subtle-foreground hover:bg-hover')}>{x.name}</button></li>
              ))}
            </ul>
            <article className="rounded-xl border border-border bg-card">
              <h3 className="px-4 pt-4 text-xl font-semibold tracking-[-0.015em] text-foreground">{pr.name}</h3>
              <div className="px-1.5 pb-2 text-base"><PrincipleBody pr={pr} /></div>
              <div className="border-t border-border px-4 py-3 text-xs text-muted-foreground">See how your current design uses it: <button type="button" className="font-medium text-primary-text underline" onClick={onOpenStudio}>open Design → Psychology tab</button></div>
            </article>
          </div>
        ) : (
          <div className="mt-5 rounded-xl border border-border bg-card p-4"><Learn data={learn} set={setLearn} /></div>
        )}
      </div>
    </div>
  );
}
