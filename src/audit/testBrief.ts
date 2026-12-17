// A test brief for unmoderated testing tools such as Maze or Lyssna, from a page's judged findings.
// Measured findings don't need people: the brief lists them as checks to re-run. Judged findings become
// test blocks (five-second, first-click, preference) with the question, the screen and what would
// support or contradict the finding. Nothing is sent anywhere: it's a Markdown brief to set the test up by hand.
import type { AuditCategory, Issue, PageAudit } from './engine';
import type { Capture } from '../live/capture';

export type Method = 'five-second' | 'first-click' | 'preference' | 'usability';
export const METHOD_LABEL: Record<Method, string> = { 'five-second': 'Five-second test', 'first-click': 'First-click test', preference: 'Preference test', usability: 'Usability task' };
const METHOD_OF: Partial<Record<AuditCategory, Method>> = { content: 'five-second', navigation: 'first-click', conversion: 'first-click', ux: 'usability', visual: 'preference', layout: 'first-click' };

export interface Block { method: Method; issues: Issue[]; prompt: string; questions: string[]; supports: string; contradicts: string; participants: string }

const mainAction = (a: PageAudit) => a.issues.map((i) => /“([^”]{2,40})”/.exec(i.title)?.[1]).find(Boolean);

export function testBlocks(a: PageAudit): Block[] {
  const judged = a.issues.filter((i) => !i.measured && i.severity !== 'info');
  const by = new Map<Method, Issue[]>();
  for (const i of judged) { const m = METHOD_OF[i.category]; if (!m) continue; by.set(m, [...(by.get(m) ?? []), i]); }
  const cta = mainAction(a);
  const out: Block[] = [];
  for (const [m, issues] of by) {
    const list = issues.map((i) => i.title).join('; ');
    if (m === 'five-second') out.push({ method: m, issues, prompt: 'Show the first screen of the page for five seconds, then hide it.', questions: ['What does this company offer?', 'Who is it for?', 'What would you do next on this page?'], supports: `Many answers miss the offer or the next step (the findings: ${list}).`, contradicts: 'Most people name the offer and the next step correctly.', participants: 'At least 20, so the share of correct answers means something' });
    if (m === 'first-click') out.push({ method: m, issues, prompt: `Show the full page.${cta ? ` Task: “You want to ${/trial|start/i.test(cta) ? 'try the product' : 'get started'}. Where would you click first?”` : ' Task: “You want to get started. Where would you click first?”'}`, questions: ['How confident are you in that click? (1–7)'], supports: `Clicks spread across several elements, or land away from ${cta ? `“${cta}”` : 'the main action'} (the findings: ${list}).`, contradicts: `Most first clicks land on ${cta ? `“${cta}”` : 'the main action'} quickly.`, participants: 'At least 20 for click shares; note the time to first click' });
    if (m === 'preference') out.push({ method: m, issues, prompt: 'Show the current page and the changed version side by side (make the changed version first, for example on the design canvas).', questions: ['Which version looks more trustworthy?', 'Which version makes it clearer what to do?', 'Why? (open answer)'], supports: `A clear preference for the changed version, with reasons that match the findings (${list}).`, contradicts: 'No preference, or a preference for the current page.', participants: 'At least 20; a preference test shows opinion, not behaviour' });
    if (m === 'usability') out.push({ method: m, issues, prompt: 'Give the live page and a realistic goal (for example: “Find the plan for a team of 5 and start it”). Don’t name buttons or labels.', questions: ['Did you complete the task? (observed)', 'How easy was it? (1–7, Single Ease Question)'], supports: `People hesitate, take wrong turns or fail at the points the findings name (${list}).`, contradicts: 'People complete the task without trouble at those points.', participants: '5 people find most problems; more for numbers' });
  }
  return out;
}

export function testBriefMarkdown(cap: Capture, a: PageAudit, image?: string): string {
  const blocks = testBlocks(a);
  const measured = a.issues.filter((i) => i.measured && i.severity !== 'info');
  const notPeople = a.issues.filter((i) => !i.measured && i.severity !== 'info' && !METHOD_OF[i.category]);
  const L: string[] = [];
  L.push(`# Test brief: ${a.title}`, '', `Page: ${cap.url}`, `From the Conversion Studio audit of ${new Date(cap.capturedAt).toLocaleDateString()}. For an unmoderated testing tool such as Maze or Lyssna: create the blocks below by hand; nothing has been sent to either.`, '');
  if (image) L.push(`Screen to upload: ${image} (downloaded with this brief).`, '');
  L.push('## Why test', '', `The audit judged ${blocks.reduce((n, b) => n + b.issues.length, 0)} finding${blocks.reduce((n, b) => n + b.issues.length, 0) === 1 ? '' : 's'} that a measurement can’t settle. People can: each block says what would support the finding and what would contradict it. Write down what you expect before you run it.`, '');
  if (!blocks.length) L.push('No judged findings on this page need a test with people. Re-run the audit after changes to confirm the measured ones.', '');
  blocks.forEach((b, n) => {
    L.push(`## Block ${n + 1}: ${METHOD_LABEL[b.method]}`, '', `**Set up:** ${b.prompt}`, '', '**Questions:**', ...b.questions.map((q) => `- ${q}`), '', `**Supports the findings if:** ${b.supports}`, `**Contradicts them if:** ${b.contradicts}`, `**Participants (suggested):** ${b.participants}.`, '', '**Findings it checks:**', ...b.issues.map((i) => `- ${i.title} (judged, ${i.severity}): ${i.recommendation}`), '');
  });
  if (notPeople.length) L.push('## Check without participants', '', ...notPeople.map((i) => `- ${i.title}: ${i.recommendation}`), '');
  if (measured.length) L.push('## Measured findings: re-run the audit instead', '', `${measured.length} finding${measured.length === 1 ? ' is' : 's are'} measured against fixed thresholds; a test with people adds nothing. Fix them and use Re-check in Page audits.`, '');
  L.push('---', 'Suggested participant numbers are common rules of thumb, not requirements. Five-second and first-click results show first impressions and first choices, not whether people would buy.');
  return L.join('\n');
}
