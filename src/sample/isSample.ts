// Is this capture part of a sample project? Sample pages are fictional: they never feed rule accuracy,
// prediction accuracy or onboarding progress on your own work.
import { readIndex } from '../audit/pages';
import { listProjects, projectOf } from '../project/store';

export function isSampleCapture(captureId: string): boolean {
  const ref = readIndex().find((p) => p.captureId === captureId);
  if (!ref) return captureId.startsWith('sample-');
  return !!listProjects().find((p) => p.id === projectOf(ref))?.sample;
}
