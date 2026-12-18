// Hand a finding to the team's tracker. GitHub and Linear open their own "new issue" page with the
// title and description filled in (no token, nothing sent from here; you press Create there). Jira
// Cloud doesn't fill fields from a link, so for Jira the ticket is copied to paste in.
// Status doesn't come back: the app records that a ticket was drafted, and when.
import { persist } from '../lib/persist';
import { trustOf } from '../accuracy/trust';
import { CONFIDENCE, SEVERITY_LABEL, type Finding } from '../evidence/finding';

export type TicketTarget = 'github' | 'linear' | 'jira' | 'markdown';
export const TARGET_LABEL: Record<TicketTarget, string> = { github: 'GitHub', linear: 'Linear', jira: 'Jira', markdown: 'Markdown' };

export interface Ticket { title: string; body: string }

const MAX_BODY = 3500; // keeps prefilled links well under browsers' and trackers' URL limits

/** Title and Markdown body for a finding. `link` points back to it in this app (it opens in this browser). */
export function ticketOf(f: Finding, link?: string): Ticket {
  const t = trustOf(f.rule);
  const lines = [
    `**Problem.** ${f.problem}`,
    '',
    `**Do.** ${f.recommendation}`,
    '',
    `**Where.** ${f.source.label}${f.where ? `: ${f.where}` : ''}${f.urls?.[0] ? ` (${f.urls[0]})` : ''}${f.devices?.length ? `. Sizes: ${f.devices.join(', ')}` : ''}`,
    `**Severity.** ${SEVERITY_LABEL[f.severity]}${f.effort ? `. Effort: ${f.effort}` : ''}`,
    `**Evidence.** ${CONFIDENCE[f.evidence].label}: ${CONFIDENCE[f.evidence].meaning}${f.reference ? ` Source: ${f.reference}.` : ''}`,
    `**Check accuracy.** ${t.label}. ${t.detail}`,
    '',
    `**Done when.** ${f.evidence === 'measured' ? 'A re-check in Conversion Studio no longer finds it.' : 'The change is reviewed against the recommendation; consider testing it.'}`,
    ...(link ? ['', `From Conversion Studio: ${link}`] : []),
  ];
  let body = lines.join('\n');
  if (body.length > MAX_BODY) body = `${body.slice(0, MAX_BODY - 1)}…`;
  return { title: `${f.title} (${f.source.label})`.slice(0, 200), body };
}

/** owner/repo, as typed or pasted from a GitHub address. */
export function parseRepo(v: string): string | null {
  const m = /^(?:https?:\/\/github\.com\/)?([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(v.trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

export const githubUrl = (repo: string, t: Ticket) => `https://github.com/${repo}/issues/new?${new URLSearchParams({ title: t.title, body: t.body })}`;
export const linearUrl = (t: Ticket) => `https://linear.new?${new URLSearchParams({ title: t.title, description: t.body })}`;
/** Jira's description field takes plain text well; Markdown headings and bold are dropped to keep it clean. */
export const jiraText = (t: Ticket) => `${t.title}\n\n${t.body.replace(/\*\*(.+?)\*\*/g, '$1')}`;
export const markdownText = (t: Ticket) => `## ${t.title}\n\n${t.body}`;

// ---------------------------------------------------------------- where it went

const SENT_KEY = 'conversion-studio/tickets/v1';
const REPO_KEY = 'conversion-studio/tickets/repo/v1';
export const TICKETS_EVENT = 'cs:tickets';
export interface Sent { target: TicketTarget; at: string }

const readJson = <T,>(k: string, d: T): T => { try { const v = JSON.parse(localStorage.getItem(k) ?? 'null'); return v && typeof v === 'object' ? v as T : d; } catch { return d; } };
export const readSentAll = (): Record<string, Sent> => readJson<Record<string, Sent>>(SENT_KEY, {});
export const sentOf = (findingKey: string): Sent | null => readJson<Record<string, Sent>>(SENT_KEY, {})[findingKey] ?? null;
export function recordSent(findingKey: string, target: TicketTarget, at = new Date().toISOString()) {
  const all = readJson<Record<string, Sent>>(SENT_KEY, {});
  all[findingKey] = { target, at };
  persist(SENT_KEY, JSON.stringify(all));
  window.dispatchEvent(new Event(TICKETS_EVENT));
}
export const repoFor = (projectId: string): string | null => readJson<Record<string, string>>(REPO_KEY, {})[projectId] ?? null;
export function setRepo(projectId: string, repo: string) { const all = readJson<Record<string, string>>(REPO_KEY, {}); all[projectId] = repo; persist(REPO_KEY, JSON.stringify(all)); }
