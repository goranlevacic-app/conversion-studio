// What a project is for, and who it is for. Set once per project; it re-ranks findings (Fix these
// first, the backlog's order) and suggests score weights. It never hides a finding or changes a
// measurement: a contrast failure is a contrast failure whatever the goal.
import type { AuditCategory } from '../audit/engine';

export type Outcome = 'signups' | 'purchases' | 'subscriptions' | 'leads' | 'activation' | 'engagement';
export type DeviceFocus = 'phone' | 'desktop' | 'both';

export interface OutcomeInfo {
  id: Outcome;
  label: string;
  hint: string;
  /** Score weights preset that fits this outcome (src/scoring/weights.ts). */
  preset: string;
  /** How much more a finding in these areas matters for this outcome. Areas not listed count 1×. */
  boost: Partial<Record<AuditCategory, number>>;
}

export const OUTCOMES: OutcomeInfo[] = [
  { id: 'signups', label: 'Sign-ups or trials', hint: 'People create an account or start a trial', preset: 'saas', boost: { conversion: 1.5, content: 1.3, ux: 1.2, responsive: 1.1 } },
  { id: 'purchases', label: 'Purchases', hint: 'People buy: product pages, cart and checkout', preset: 'ecommerce', boost: { conversion: 1.5, ux: 1.3, performance: 1.3, responsive: 1.2 } },
  { id: 'subscriptions', label: 'Paid subscriptions', hint: 'People pick a plan and pay: pricing pages and paywalls', preset: 'saas', boost: { conversion: 1.5, content: 1.3, ux: 1.2 } },
  { id: 'leads', label: 'Leads or demo requests', hint: 'People fill in a contact or demo form', preset: 'saas', boost: { conversion: 1.5, ux: 1.3, content: 1.2, accessibility: 1.1 } },
  { id: 'activation', label: 'Product use', hint: 'People get set up and use the product', preset: 'app', boost: { ux: 1.5, navigation: 1.3, components: 1.2, accessibility: 1.2 } },
  { id: 'engagement', label: 'Reading and returning', hint: 'People read, find more and come back', preset: 'content', boost: { typography: 1.4, content: 1.3, navigation: 1.3, performance: 1.2 } },
];
export const outcomeInfo = (o: Outcome | undefined) => OUTCOMES.find((x) => x.id === o);

export const DEVICE_LABEL: Record<DeviceFocus, string> = { phone: 'Mostly phones', desktop: 'Mostly computers', both: 'Both' };

export interface ProjectContext { outcome?: Outcome; device?: DeviceFocus; audience?: string }

const isPhone = (device: string) => /^m/.test(device);

/**
 * How much more (or less) a finding matters for this project: its area against the outcome, and where it
 * was found against the device focus. 1 means no change. Returns the factor and the reasons it applied.
 */
export function relevance(ctx: ProjectContext, f: { category: string; devices?: string[] }): { factor: number; reasons: string[] } {
  let factor = 1; const reasons: string[] = [];
  const o = outcomeInfo(ctx.outcome);
  const b = o?.boost[f.category as AuditCategory];
  if (o && b && b > 1) { factor *= b; reasons.push(`matters for ${o.label.toLowerCase()}`); }
  const devs = f.devices ?? [];
  if (ctx.device === 'phone') {
    if (devs.some(isPhone) || f.category === 'responsive') { factor *= 1.3; reasons.push('seen on phones, where most visitors are'); }
  } else if (ctx.device === 'desktop') {
    if (devs.length && devs.every(isPhone)) { factor *= 0.8; reasons.push('only on phones, which are fewer here'); }
  }
  return { factor: Math.round(factor * 100) / 100, reasons };
}
