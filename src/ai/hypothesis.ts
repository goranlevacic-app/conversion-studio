// Hypothesis drafting: turns findings into a testable hypothesis (change, audience, metric, expected
// direction) and a suggested smallest change worth detecting from the page's traffic. Drafted by rules
// from the findings themselves; the model can only reword it, and its wording is checked the same way
// as an answer (no numbers or ids that aren't in the findings). A person approves it in the planner.
import { reachOfUrls } from '../decisions/data';
import { detectableLift } from '../decisions/experiments';
import { numbersIn } from './check';
import type { Finding } from '../evidence/finding';
import type { Dataset } from '../decisions/store';
import type { Engine } from './engines';

export interface Hypothesis { change: string; audience: string; metric: string; expected: string }
export interface Draft extends Hypothesis {
  baseline?: number; dailyTraffic?: number;
  /** Suggested smallest relative change worth detecting (what 4 weeks of this traffic can detect). */
  mde?: number;
  notes: string[];
}

const first = (s: string) => (s.match(/^[^.!?]+[.!?]?/)?.[0] ?? s).trim().replace(/[.!?]$/, '');
const lc = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

export function metricFor(fs: Finding[]): string {
  const text = fs.map((f) => `${f.category} ${f.title} ${f.where ?? ''} ${f.source.label} ${f.urls?.join(' ') ?? ''}`).join(' ').toLowerCase();
  if (/checkout|payment|pay\b|cart|order|billing/.test(text)) return 'completed purchases per visitor';
  if (/pricing|price|plan|paywall|trial|subscription/.test(text)) return 'trial or plan starts per visitor';
  if (/sign ?up|register|account|form|field/.test(text)) return 'completed sign-ups per visitor';
  if (/cta|button|call to action/.test(text)) return 'clicks on the main button per visitor';
  return 'conversions per visitor (the page’s main goal)';
}

export function audienceFor(fs: Finding[]): string {
  const text = fs.map((f) => `${f.title} ${f.where ?? ''} ${f.problem}`).join(' ').toLowerCase();
  const device = /mobile|phone|\b3[79]\d\b|touch/.test(text) && !/desktop|1440|1920/.test(text) ? 'Visitors on phones' : /desktop|1440|1920/.test(text) && !/mobile|phone/.test(text) ? 'Visitors on desktop' : 'All visitors';
  const paths = [...new Set(fs.flatMap((f) => f.urls ?? []).map((u) => { try { return new URL(u).pathname; } catch { return ''; } }).filter(Boolean))];
  return paths.length ? `${device} to ${paths.slice(0, 2).join(' and ')}` : device;
}

export function draftHypothesis(fs: Finding[], sets: Dataset[] = []): Draft {
  if (!fs.length) return { change: '', audience: 'All visitors', metric: 'conversions per visitor', expected: '', notes: ['No findings to draft from.'] };
  const lead = fs[0];
  const metric = metricFor(fs);
  const d: Draft = {
    change: first(lead.recommendation),
    audience: audienceFor(fs),
    metric,
    expected: `${metric.charAt(0).toUpperCase() + metric.slice(1)} rises, because ${lc(first(lead.problem))}${fs.length > 1 ? ` (and ${fs.length - 1} related finding${fs.length > 2 ? 's' : ''})` : ''}`,
    notes: [],
  };
  const reach = reachOfUrls(fs.flatMap((f) => f.urls ?? []), sets);
  if (reach) {
    const set = sets.find((s) => s.name === reach.dataset);
    if (reach.rate !== undefined && reach.rate > 0) { d.baseline = Math.round(reach.rate * 10000) / 10000; d.notes.push(`Current rate ${(reach.rate * 100).toFixed(2)}% from ${reach.dataset} (${reach.path}).`); }
    if (set?.days) { d.dailyTraffic = Math.round(reach.sessions / set.days); d.notes.push(`About ${d.dailyTraffic.toLocaleString('en')} visitors a day on ${reach.path}.`); }
    if (d.baseline && d.dailyTraffic) {
      const lift = detectableLift({ baseline: d.baseline, mde: 0.1, alpha: 0.05, power: 0.8, variants: 2, dailyTraffic: d.dailyTraffic, allocation: 1 }, 28);
      if (lift !== null) { d.mde = Math.max(0.02, Math.ceil(lift * 100) / 100); d.notes.push(`In 4 weeks this traffic can detect a relative change of about ${Math.round(d.mde * 100)}% or more.`); }
      else d.notes.push('This page’s traffic is too low to detect even a large change in 4 weeks; consider testing with people first.');
    }
  } else d.notes.push('No traffic data for these pages: enter the current rate and visitors per day yourself, or import data.');
  return d;
}

/** Asks the model to reword the draft more clearly. Only accepted if it adds no facts. */
export async function rewordDraft(engine: Engine, fs: Finding[], d: Hypothesis): Promise<Hypothesis> {
  const facts = fs.map((f, i) => `${i + 1}. ${f.title}. ${f.problem} Recommendation: ${f.recommendation}`).join('\n');
  const prompt = `Findings:\n${facts}\n\nDraft hypothesis:\n${JSON.stringify(d)}\n\nRewrite the four fields as a clear, specific, testable hypothesis in plain language. Keep each field under 160 characters. Use only facts from the findings; add no numbers. Answer with JSON only: {"change": "...", "audience": "...", "metric": "...", "expected": "..."}`;
  const raw = await engine.chat([{ role: 'system', content: 'You rewrite experiment hypotheses. You never add facts or numbers that are not in the findings. You answer with JSON only.' }, { role: 'user', content: prompt }], { maxTokens: 400 });
  const m = raw.match(/\{[\s\S]*\}/);
  let j: Partial<Hypothesis>;
  try { j = JSON.parse(m?.[0] ?? ''); } catch { throw new Error('The model didn’t return the hypothesis in the expected format.'); }
  const out = { change: String(j.change ?? '').trim(), audience: String(j.audience ?? '').trim(), metric: String(j.metric ?? '').trim(), expected: String(j.expected ?? '').trim() };
  if (Object.values(out).some((v) => !v || v.length > 240)) throw new Error('The model’s rewording was incomplete or too long, so the draft was kept.');
  const allowed = facts + ' ' + JSON.stringify(d);
  const added = numbersIn(Object.values(out).join(' ')).filter((n) => !allowed.replace(/(\d),(\d)/g, '$1$2').includes(n));
  if (added.length) throw new Error(`The model added numbers that aren’t in the findings (${added.join(', ')}), so the draft was kept.`);
  return out;
}
