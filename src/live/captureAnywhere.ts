// One way in for captures started from inside a page (following a link on the canvas): the Reader
// extension when this browser has it, otherwise the hosted browser when the user is signed in.
import { capturePage, presetOf, customSize, type Capture, type DeviceSize, type Shot } from './capture';
import { extensionAtLeast, normaliseUrl } from './extension';
import { captureHosted, HOSTED_LIMITS } from './hosted';
import { cloudState } from '../cloud/session';

/** The sizes a capture was made at, to capture a linked page the same way. */
export const sizesOf = (shots: Pick<Shot, 'device' | 'width' | 'height'>[]): DeviceSize[] => shots.map((s) => (presetOf(s.device)?.width === s.width ? presetOf(s.device)! : customSize(s.width, s.height)));

export function captureRoute(): 'extension' | 'hosted' | null {
  if (extensionAtLeast(2, 7)) return 'extension';
  const s = cloudState();
  return s.status === 'signed-in' && s.remote?.hosted ? 'hosted' : null;
}

export async function captureAnywhere(url: string, sizes: DeviceSize[], onProgress: (t: string) => void): Promise<Capture> {
  const route = captureRoute();
  if (route === 'extension') return capturePage({ url }, sizes, onProgress, { snapshot: true });
  const svc = cloudState().remote?.hosted;
  if (route === 'hosted' && svc) return captureHosted(svc, normaliseUrl(url), sizes.slice(-HOSTED_LIMITS.sizes), onProgress);
  throw new Error('To capture the linked page, install the Reader extension in this browser, or sign in to capture on a hosted browser.');
}
