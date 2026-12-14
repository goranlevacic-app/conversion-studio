// "Make a decision" from any finding (audit issue, flow issue): records it in the project's ledger,
// or shows the decision already made about it.
import { useState } from 'react';
import { Btn, Modal, Text, Segmented } from '../ui';
import { addDecision, decidedKeys, useLedger, STATUS, type DecisionStatus } from '../../decisions/store';
import { navigate } from '../shell/Nav';
import type { Finding } from '../../evidence/finding';

let pendingOpen: string | null = null;
export const requestDecisionOpen = (id: string) => { pendingOpen = id; };
export const takeDecisionOpen = () => { const p = pendingOpen; pendingOpen = null; return p; };
export const openDecision = (id: string) => { requestDecisionOpen(id); navigate('decisions'); };

export function DecideButton({ finding, flash }: { finding: Finding; flash?: (m: string) => void }) {
  useLedger(); // re-render when the ledger changes
  const existing = decidedKeys().get(finding.key);
  const [open, setOpen] = useState(false);
  if (existing) return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className={`rounded px-1.5 py-px text-2xs font-medium ${STATUS[existing.status].tone}`}>{STATUS[existing.status].label}</span>
      <button type="button" onClick={() => openDecision(existing.id)} className="font-medium text-primary-text underline">Decision: {existing.title}</button>
    </p>
  );
  return (
    <>
      <Btn size="xs" onClick={() => setOpen(true)}>Make a decision…</Btn>
      {open && <DecisionForm findings={[finding]} onClose={() => setOpen(false)} onSaved={(id) => { setOpen(false); flash?.('Decision recorded in the project’s ledger'); void id; }} />}
    </>
  );
}

export function DecisionForm({ findings, onClose, onSaved }: { findings: Finding[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [title, setTitle] = useState(findings.length === 1 ? findings[0].recommendation.split(/(?<=\.)\s/)[0].slice(0, 160) : '');
  const [why, setWhy] = useState('');
  const [status, setStatus] = useState<DecisionStatus>('proposed');
  const save = () => { const d = addDecision({ title, rationale: why, findings, status }); onSaved(d.id); };
  return (
    <Modal title="Record a decision" onClose={onClose} footer={<><Btn onClick={onClose}>Cancel</Btn><Btn variant="primary" onClick={save} disabled={!title.trim()}>Save decision</Btn></>}>
      <div className="space-y-3">
        <p className="text-xs text-subtle-foreground">Based on {findings.length === 1 ? <>“{findings[0].title}”</> : `${findings.length} findings`}. The finding{findings.length === 1 ? ' is' : 's are'} saved with the decision, so the record stays readable after pages are re-audited.</p>
        <Text label="What will you do?" value={title} onChange={setTitle} placeholder="e.g. Raise the contrast of the main button" autoFocus />
        <Text label="Why (optional)" value={why} onChange={setWhy} multiline placeholder="Reasoning, constraints, who agreed" />
        <Segmented label="Status" value={status} onChange={setStatus} options={[{ value: 'proposed', label: 'Proposed' }, { value: 'accepted', label: 'Accepted' }]} />
        <p className="text-xs text-muted-foreground">A decision becomes “validated” or “refuted” only from an A/B test result recorded in Decisions → Experiments.</p>
      </div>
    </Modal>
  );
}
