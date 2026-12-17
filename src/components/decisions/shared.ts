// Small helpers shared by the Decisions views.
import { navigate } from '../shell/Nav';
import { requestAuditOpen } from '../../audit/pages';
import { writeRoute } from '../../lib/route';
import type { Finding } from '../../evidence/finding';

export const SEV_DOT: Record<Finding['severity'], string> = { critical: 'bg-red-600', major: 'bg-orange-500', minor: 'bg-amber-400', info: 'bg-sky-500' };

/** Opens the object a finding came from in its own workspace. */
export function openSource(f: Finding) {
  if (f.source.kind === 'audit') { requestAuditOpen(f.source.refId); navigate('audit'); }
  else if (f.source.kind === 'flow') { writeRoute({ mode: 'flows', id: f.source.refId, params: {} }, true); navigate('flows'); }
  else navigate('design');
}

/** Opens a Decisions tab from another workspace (the address carries the tab). */
export function openDecisionsTab(tab: 'backlog' | 'decisions' | 'tests' | 'scenarios' | 'data') { writeRoute({ mode: 'decisions', params: tab === 'backlog' ? {} : { tab } }, true); navigate('decisions'); }
