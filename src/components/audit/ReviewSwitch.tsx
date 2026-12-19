// One review per page: Issues (the audit) and Design analysis are two tabs of the same review, and the
// switch keeps the page you're on.
import { requestAuditOpen, requestIntelOpen } from '../../audit/pages';
import { writeRoute } from '../../lib/route';
import { navigate } from '../shell/Nav';
import { PageTabs } from '../ui';

export type ReviewTab = 'issues' | 'design';
export function ReviewSwitch({ value, captureId }: { value: ReviewTab; captureId: string | null }) {
  const go = (t: ReviewTab) => {
    if (t === value) return;
    if (t === 'design') { if (captureId) { requestIntelOpen(captureId); writeRoute({ mode: 'intel', id: captureId, params: {} }, true); } navigate('intel'); }
    else { if (captureId) { requestAuditOpen(captureId); writeRoute({ mode: 'audit', id: captureId, params: {} }, true); } navigate('audit'); }
  };
  return <PageTabs label="Review" value={value} onChange={go} options={[{ value: 'issues', label: 'Issues' }, { value: 'design', label: 'Design analysis' }]} />;
}
