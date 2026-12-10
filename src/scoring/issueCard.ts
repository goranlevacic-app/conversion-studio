// Every finding in the same nine fields: issue, location, evidence, impact, recommendation,
// implementation, priority, confidence, validation. The first five come from the check itself; the
// last four are derived from what kind of check it is and how it was made, and the rules for deriving
// them are written out below so the result can be traced.
import type { AuditCategory, Issue, Severity } from '../audit/engine';
import { ruleId } from '../audit/engine';
import { dimsOf, DIM_LABEL } from './dimensions';

export type Priority = 'Critical' | 'High' | 'Medium' | 'Low';
export const PRIORITY: Record<Severity, Priority> = { critical: 'Critical', major: 'High', minor: 'Medium', info: 'Low' };

export interface IssueCard {
  rule: string;
  issue: string; location: string; evidence: string[]; impact: string; recommendation: string;
  implementation: { effort: 'Low' | 'Medium' | 'High'; who: string; how: string };
  priority: Priority;
  confidence: { level: 'High' | 'Medium' | 'Low'; why: string };
  validation: string;
  dimensions: string[];
}

const WHO: Record<AuditCategory, [string, string]> = {
  accessibility: ['Developer', 'Markup or CSS change: names, labels, roles, focus styles or contrast values.'],
  colour: ['Designer, then developer', 'Change the colour token or style, then update it in the CSS.'],
  typography: ['Designer, then developer', 'Adjust the type scale or text style, then the CSS.'],
  layout: ['Designer, then developer', 'Adjust spacing or alignment in the layout and the CSS grid or flex settings.'],
  visual: ['Designer', 'Bring the style back to the existing palette, fonts and spacing.'],
  components: ['Designer and developer', 'Merge the variants into one component and use it everywhere.'],
  ux: ['Designer', 'Change the layout or flow so the main task is clearer, then test it.'],
  navigation: ['Designer and developer', 'Change the navigation structure or its markup.'],
  responsive: ['Developer', 'Change the layout for that width (media queries or container rules).'],
  content: ['Content designer or copywriter', 'Rewrite the text; no layout change needed.'],
  conversion: ['Designer and product owner', 'Change the design of the main action or the offer, then test it.'],
  performance: ['Developer', 'Change how assets and scripts load (sizes, formats, deferring, caching).'],
};
const VALIDATE_JUDGED: Record<AuditCategory, string> = {
  conversion: 'A/B test with the main action’s completion rate as the metric (plan it in Decisions → Experiments).',
  ux: 'Usability test with 5 people on the page’s main task: task success, time and errors before and after.',
  content: 'Five-second test or usability test: can people say what the page offers and what to do next?',
  navigation: 'Tree test or first-click test on the navigation, before and after.',
  visual: 'Design review against the design system, and a preference or first-impression test if the change is large.',
  components: 'Design review: count the remaining variants on the Design System page.',
  layout: 'Re-audit after the change; for larger layout changes, a first-click test.',
  typography: 'Re-audit after the change and read it on a phone.',
  colour: 'Re-audit after the change; check it in light and dark settings.',
  accessibility: 'Walk through with a keyboard and a screen reader (VoiceOver or NVDA), then re-audit.',
  responsive: 'Re-capture at every size and compare.',
  performance: 'Measure again on the live page; confirm with field data (Chrome UX Report) over 28 days.',
};

export function issueCard(i: Issue, opts: { sizeLabel?: (device: string) => string; precision?: number | null } = {}): IssueCard {
  const rule = ruleId(i.id);
  const sizes = i.scope === 'page' ? 'the whole page (the same at every size)' : i.devices.map(opts.sizeLabel ?? ((d) => d)).join(', ');
  const marked = Object.values(i.boxes ?? {}).reduce((n, b) => n + b.length, 0);
  const evidence = [
    ...i.evidence.filter(Boolean),
    `${i.measured ? 'Measured on the rendered page against a fixed threshold' : 'Judged from the page’s structure and content'}; basis: ${({ standard: 'a standard', research: 'published research', convention: 'common practice', heuristic: 'a judgement of this tool' } as const)[i.basis]}${i.source ? ` (${i.source})` : ''}.`,
  ];
  let level: IssueCard['confidence']['level'], why: string;
  if (i.experimental) { level = 'Low'; why = 'This check’s labelled precision is below 90%, so it is experimental and not counted in scores.'; }
  else if (i.measured) { level = 'High'; why = 'A measurement of the rendered page against a fixed threshold.'; }
  else if (i.basis === 'standard' || i.basis === 'research') { level = 'Medium'; why = 'A judgement backed by a standard or published research; the page may have reasons this check can’t see.'; }
  else { level = 'Low'; why = 'A judgement based on common practice; treat it as a hypothesis to test.'; }
  if (opts.precision != null) why += ` Labelled precision of this check: ${Math.round(opts.precision * 100)}%.`;
  const [who, how] = WHO[i.category];
  return {
    rule,
    issue: `${i.title}. ${i.problem}`,
    location: `${i.where}${marked ? ` (marked ${marked === 1 ? 'once' : `${marked} times`} on the screenshots)` : ''}; ${sizes}.`,
    evidence,
    impact: `${i.why} ${{ high: 'Likely to affect many visitors or the main task.', medium: 'Affects some visitors or a secondary task.', low: 'A small effect on its own.' }[i.impact]}`,
    recommendation: i.recommendation,
    implementation: { effort: ({ low: 'Low', medium: 'Medium', high: 'High' } as const)[i.effort], who, how },
    priority: PRIORITY[i.severity],
    confidence: { level, why },
    validation: i.measured ? 'Re-run the audit, or use “Measure on the live page” on the design canvas: the check passes when the threshold is met.' : VALIDATE_JUDGED[i.category],
    dimensions: dimsOf(rule, i.category).map((d) => DIM_LABEL[d]),
  };
}

/** The nine fields as Markdown, for reports and the issue list export. */
export function issueCardMarkdown(c: IssueCard): string {
  return [
    `- **Issue:** ${c.issue}`,
    `- **Location:** ${c.location}`,
    `- **Evidence:** ${c.evidence.join(' ')}`,
    `- **Impact:** ${c.impact}`,
    `- **Recommendation:** ${c.recommendation}`,
    `- **Implementation:** ${c.implementation.how} Effort ${c.implementation.effort.toLowerCase()}; ${c.implementation.who.toLowerCase()}.`,
    `- **Priority:** ${c.priority}`,
    `- **Confidence:** ${c.confidence.level}. ${c.confidence.why}`,
    `- **Validation:** ${c.validation}`,
  ].join('\n');
}
