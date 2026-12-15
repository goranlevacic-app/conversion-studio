// Hosted capture client: follows the job, turns the stored result into a capture, then deletes it.
import { describe, it, expect } from 'vitest';
import { gzipSync, strToU8 } from 'fflate';
import { captureHosted, HOSTED_LIMITS, type HostedJob, type HostedService } from '../src/live/hosted';
import { DEVICE_SIZES, QUICK_SIZES } from '../src/live/capture';

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const sizes = DEVICE_SIZES.filter((d) => QUICK_SIZES.includes(d.id));
const facts = { v: 1, source: { kind: 'web', url: 'https://example.com/', title: 'Example' }, texts: [] };
const raw = { url: 'https://example.com/', title: 'Example', hosted: { extension: '2.8.0', browser: '140.0', at: '2026-12-15T06:00:00Z' }, shots: [
  ...sizes.slice(0, 2).map((s) => ({ device: s.id, width: s.width, height: s.height, dsf: s.dsf, mobile: s.mobile, image: PNG, imageW: 1, imageH: 1, page: { w: s.width, h: 1200 }, facts })),
  { device: sizes[2].id, width: sizes[2].width, height: sizes[2].height, error: 'The page didn’t load at this size.' },
] };
const job = (p: Partial<HostedJob>): HostedJob => ({ id: 'j1', status: 'queued', progress: null, error: null, result_path: null, run_url: null, created_at: new Date().toISOString(), started_at: null, finished_at: null, ...p });

function fake(states: Partial<HostedJob>[], result = gzipSync(strToU8(JSON.stringify(raw)))) {
  const log: string[] = [];
  let i = 0;
  const svc: HostedService = {
    async start(url, s, o) { log.push(`start ${url} ${s.map((x) => x.width).join(',')} ${JSON.stringify(o)}`); return 'j1'; },
    async job() { return job(states[Math.min(i++, states.length - 1)]); },
    async result(p) { log.push(`result ${p}`); return result; },
    async discard(p) { log.push(`discard ${p}`); },
  };
  return { svc, log };
}

describe('hosted capture', () => {
  it('follows the job and returns a normal capture, marked as hosted, then deletes the stored result', async () => {
    const { svc, log } = fake([{ status: 'queued' }, { status: 'running', started_at: new Date().toISOString() }, { status: 'done', result_path: 'u/j1.json.gz', run_url: 'https://github.com/x/y/actions/runs/1' }]);
    const progress: string[] = [];
    const cap = await captureHosted(svc, 'https://example.com/', sizes, (t) => progress.push(t), { pollMs: 1 });
    expect(log).toEqual(['start https://example.com/ 390,768,1440 {"snapshot":true}', 'result u/j1.json.gz', 'discard u/j1.json.gz']);
    expect(cap.shots.map((s) => s.width)).toEqual([390, 768]);
    expect(cap.failed).toEqual([{ device: sizes[2].id, width: 1440, height: 900, error: 'The page didn’t load at this size.' }]);
    expect(cap.hosted).toEqual({ extension: '2.8.0', browser: '140.0', at: '2026-12-15T06:00:00Z', run: 'https://github.com/x/y/actions/runs/1' });
    expect(cap.title).toBe('Example');
    expect(progress.some((p) => /Waiting for a GitHub runner/.test(p))).toBe(true);
    expect(progress.some((p) => /on a hosted browser, 3 sizes/.test(p))).toBe(true);
  });

  it('passes on the reason a job failed, and refuses too many sizes before asking', async () => {
    await expect(captureHosted(fake([{ status: 'failed', error: 'The site refused automated browsers (403).' }]).svc, 'https://example.com/', sizes, () => {}, { pollMs: 1 })).rejects.toThrow(/refused automated browsers/);
    const { svc, log } = fake([{ status: 'queued' }]);
    await expect(captureHosted(svc, 'https://example.com/', DEVICE_SIZES.slice(0, HOSTED_LIMITS.sizes + 1), () => {}, { pollMs: 1 })).rejects.toThrow(/at most 6 sizes/);
    expect(log).toEqual([]);
  });

  it('gives up after its time limit and says the capture may still finish', async () => {
    await expect(captureHosted(fake([{ status: 'running' }]).svc, 'https://example.com/', sizes, () => {}, { pollMs: 1, timeoutMs: 20 })).rejects.toThrow(/may still finish/);
  });

  it('rejects a damaged result without keeping anything', async () => {
    const { svc, log } = fake([{ status: 'done', result_path: 'u/j1.json.gz' }], new Uint8Array([1, 2, 3]));
    await expect(captureHosted(svc, 'https://example.com/', sizes, () => {}, { pollMs: 1 })).rejects.toThrow(/damaged/);
    expect(log.includes('discard u/j1.json.gz')).toBe(false);
  });
});
