// "Create ticket" on a finding: opens GitHub or Linear with the issue filled in, or copies it for Jira.
import { useEffect, useState } from 'react';
import type { Finding } from '../../evidence/finding';
import { ticketOf, githubUrl, linearUrl, jiraText, markdownText, parseRepo, repoFor, setRepo, recordSent, sentOf, TARGET_LABEL, TICKETS_EVENT, type TicketTarget } from '../../decisions/tickets';
import { routeUrl } from '../../lib/route';
import { activeProjectId } from '../../project/store';
import { isSampleCapture } from '../../sample/isSample';
import { track } from '../../lib/usage';
import { Menu, PromptDialog, notify, buttonCls } from '../ui';

const linkOf = (f: Finding) => {
  try { return f.source.kind === 'audit' ? routeUrl({ mode: 'audit', id: f.source.refId, params: { issue: f.rule } }) : f.source.kind === 'flow' ? routeUrl({ mode: 'flows', id: f.source.refId, params: {} }) : undefined; } catch { return undefined; }
};

function useSent(key: string) {
  const [s, setS] = useState(() => sentOf(key));
  useEffect(() => { setS(sentOf(key)); const on = () => setS(sentOf(key)); window.addEventListener(TICKETS_EVENT, on); return () => window.removeEventListener(TICKETS_EVENT, on); }, [key]);
  return s;
}

export function TicketMenu({ finding, size = 'xs' }: { finding: Finding; size?: 'xs' | 'sm' }) {
  const sent = useSent(finding.key);
  const [askRepo, setAskRepo] = useState(false);
  const sample = finding.source.kind === 'audit' && isSampleCapture(finding.source.refId);
  const done = (target: TicketTarget, how: string) => {
    recordSent(finding.key, target);
    track('ticket_created', { target }); track('finding_action', { action: 'ticket', sample });
    notify(how, { tone: 'success' });
  };
  const open = (url: string, target: TicketTarget) => { window.open(url, '_blank', 'noopener'); done(target, `Opened a new ${TARGET_LABEL[target]} issue with this finding filled in. Press Create there.`); };
  const copy = async (text: string, target: TicketTarget) => {
    try { await navigator.clipboard.writeText(text); done(target, target === 'jira' ? 'Copied for Jira: paste it into a new issue (Jira Cloud can’t fill fields from a link).' : 'Copied as Markdown'); }
    catch { notify('The browser blocked copying. Use Markdown in the report export instead.', { tone: 'error' }); }
  };
  const t = () => ticketOf(finding, linkOf(finding));
  const github = () => { const repo = repoFor(activeProjectId()); if (!repo) { setAskRepo(true); return; } open(githubUrl(repo, t()), 'github'); };
  return (
    <div className="inline-flex flex-wrap items-center gap-2">
      <Menu label="Create ticket" ariaLabel={`Create ticket for “${finding.title}”`} buttonClass={buttonCls('outline', size, 'gap-1')}
        items={[
          { label: 'GitHub issue', hint: repoFor(activeProjectId()) ? `In ${repoFor(activeProjectId())}` : 'Asks for the repository once', onSelect: github },
          { label: 'Linear issue', hint: 'Opens Linear with it filled in', onSelect: () => open(linearUrl(t()), 'linear') },
          { label: 'Copy for Jira', hint: 'Plain text to paste in', onSelect: () => void copy(jiraText(t()), 'jira') },
          { label: 'Copy as Markdown', onSelect: () => void copy(markdownText(t()), 'markdown') },
          ...(repoFor(activeProjectId()) ? ['sep' as const, { label: 'Change GitHub repository…', onSelect: () => setAskRepo(true) }] : []),
        ]} />
      {sent && <span className="text-2xs text-muted-foreground">Ticket drafted in {TARGET_LABEL[sent.target]} · {new Date(sent.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</span>}
      {askRepo && <PromptDialog title="GitHub repository" label="Repository (owner/name)" initial={repoFor(activeProjectId()) ?? ''} save="Save and open"
        hint="For example acme/website, or paste its GitHub address. Saved for this project."
        onClose={() => setAskRepo(false)} onSave={(v) => { const r = parseRepo(v); if (!r) { notify('That doesn’t look like owner/name.', { tone: 'error' }); return; } setRepo(activeProjectId(), r); open(githubUrl(r, t()), 'github'); }} />}
    </div>
  );
}
