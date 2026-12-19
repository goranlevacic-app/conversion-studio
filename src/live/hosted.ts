// Hosted capture: the same capture the Reader extension makes, run by the published extension in a
// browser on a GitHub runner, for people without the extension (phones, Safari, Firefox, teammates).
// The app asks the capture-start function for a job, follows it, downloads the result once, turns it
// into a normal capture and deletes it from the cloud. See capture/hosted.mjs and supabase/README.md.
import { gunzipSync, strFromU8 } from 'fflate';
import { toCapture, type Capture, type DeviceSize } from './capture';

export type HostedStatus = 'queued' | 'running' | 'done' | 'failed';
export interface HostedJob { id: string; status: HostedStatus; progress: string | null; error: string | null; result_path: string | null; run_url: string | null; created_at: string; started_at: string | null; finished_at: string | null }
/** What the cloud provides (Supabase in the app, a fake in tests). */
export interface HostedService {
  start(url: string, sizes: DeviceSize[], options: { snapshot?: boolean }): Promise<string>;
  job(id: string): Promise<HostedJob | null>;
  result(path: string): Promise<Uint8Array>;
  discard(path: string): Promise<void>;
}
/** Limits enforced by the database (cs_capture_limits); repeated here only to explain them up front. */
export const HOSTED_LIMITS = { sizes: 6, perDay: 20, active: 2 };
/** Without an account (a guest session, for an instant review): migration 0005. */
export const GUEST_LIMITS = { sizes: 2, perDay: 2, guestsPerDay: 150 };
export const GUEST_SIZES = ['d1440', 'm390'];
/** Where the capture ran, shown with the capture so it isn't mistaken for the user's own browser. */
export interface HostedInfo { extension: string; browser: string; at: string; run?: string }

const secs = (from: string) => Math.max(0, Math.round((Date.now() - Date.parse(from)) / 1000));
const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(new DOMException('Stopped', 'AbortError')); }, { once: true }); });

/** Turns the stored result (gzipped JSON of the extension's answer) into a capture. */
export async function hostedResultToCapture(bytes: Uint8Array, sizes: DeviceSize[], run?: string | null): Promise<Capture> {
  let raw: { shots?: unknown[]; hosted?: Partial<HostedInfo>; [k: string]: unknown };
  try { raw = JSON.parse(strFromU8(gunzipSync(bytes))); } catch { throw new Error('The hosted capture came back damaged. Try again.'); }
  const cap = await toCapture(raw as Parameters<typeof toCapture>[0], sizes);
  const h = raw.hosted ?? {};
  return { ...cap, hosted: { extension: String(h.extension ?? ''), browser: String(h.browser ?? 'Chromium'), at: String(h.at ?? new Date().toISOString()), ...(run ? { run } : {}) } };
}

export async function captureHosted(svc: HostedService, url: string, sizes: DeviceSize[], onProgress: (t: string) => void, opts: { snapshot?: boolean; signal?: AbortSignal; pollMs?: number; timeoutMs?: number } = {}): Promise<Capture> {
  if (sizes.length > HOSTED_LIMITS.sizes) throw new Error(`Choose at most ${HOSTED_LIMITS.sizes} sizes for a hosted capture.`);
  onProgress('Asking for a hosted browser…');
  const id = await svc.start(url, sizes, { snapshot: opts.snapshot !== false });
  const poll = opts.pollMs ?? 4000, until = Date.now() + (opts.timeoutMs ?? 12 * 60_000);
  for (;;) {
    await sleep(poll, opts.signal);
    const j = await svc.job(id).catch(() => null);
    if (!j) { if (Date.now() > until) throw new Error('The hosted capture didn’t answer.'); continue; }
    if (j.status === 'failed') throw new Error(j.error || 'The hosted capture failed.');
    if (j.status === 'done' && j.result_path) {
      onProgress('Downloading the capture…');
      const cap = await hostedResultToCapture(await svc.result(j.result_path), sizes, j.run_url);
      await svc.discard(j.result_path).catch(() => undefined);
      return cap;
    }
    if (Date.now() > until) throw new Error('The hosted capture is taking too long. It may still finish: try again in a few minutes.');
    onProgress(j.status === 'queued'
      ? `Waiting for a GitHub runner (${secs(j.created_at)} s; usually under a minute)…`
      : `${j.progress || 'Rendering the page'} on a hosted browser, ${sizes.length} size${sizes.length === 1 ? '' : 's'} (${secs(j.started_at ?? j.created_at)} s; usually 1–2 minutes)…`);
  }
}
