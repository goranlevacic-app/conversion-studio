// Hosted capture runner, used by .github/workflows/capture.yml. Three steps, so the step that opens
// someone else's page never holds a secret:
//
//   node capture/hosted.mjs claim    (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JOB)
//       removes results older than 7 days, fails jobs stuck for 30 minutes, marks this job running
//       and writes its address and sizes to capture/work/job.json.
//   node capture/hosted.mjs render   (no secrets)
//       opens the page with the published Reader extension in Chromium at each size, exactly as the
//       extension does in a user's browser, and writes the answer to capture/work/result.json.gz.
//   node capture/hosted.mjs finish   (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, JOB)
//       uploads the result to the private bucket under <user id>/<job id>.json.gz and marks the job
//       done, or failed with the reason.
//
// The address is masked in the run's log (GitHub shows logs of public repositories to anyone).
// Options for testing: EXT_ZIP (a local extension zip instead of the published one), CS_SANDBOX=0.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
const WORK = process.env.CS_WORK || path.join(DIR, 'work');
const JOB_FILE = path.join(WORK, 'job.json'), RESULT = path.join(WORK, 'result.json.gz'), ERROR = path.join(WORK, 'error.txt');
const PUBLISHED_ZIP = 'https://goranlevacic-app.github.io/conversion-studio/conversion-studio-reader.zip';
const KEEP_DAYS = 7, STUCK_MIN = 30;
fs.mkdirSync(WORK, { recursive: true });

const mask = (s) => { if (process.env.GITHUB_ACTIONS && s) console.log(`::add-mask::${s}`); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function db() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, ''), key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (repository secrets).');
  // Legacy service_role keys are JWTs and go in both headers; new secret keys (sb_secret_…) only in apikey.
  const h = /^sb_secret_/.test(key) ? { apikey: key } : { apikey: key, authorization: `Bearer ${key}` };
  const call = async (p, init = {}) => {
    const r = await fetch(url + p, { ...init, headers: { ...h, ...(init.headers || {}) } });
    if (!r.ok) throw new Error(`${init.method || 'GET'} ${p.split('?')[0]} → ${r.status} ${(await r.text()).slice(0, 200)}`);
    const t = await r.text(); return t ? JSON.parse(t) : null;
  };
  const json = { 'content-type': 'application/json' };
  return {
    jobs: (q) => call(`/rest/v1/capture_jobs?${q}`),
    update: (q, patch) => call(`/rest/v1/capture_jobs?${q}`, { method: 'PATCH', headers: { ...json, prefer: 'return=minimal' }, body: JSON.stringify(patch) }),
    remove: (q) => call(`/rest/v1/capture_jobs?${q}`, { method: 'DELETE', headers: { prefer: 'return=minimal' } }),
    upload: (name, bytes) => call(`/storage/v1/object/captures/${name}`, { method: 'POST', headers: { 'content-type': 'application/gzip', 'x-upsert': 'true' }, body: bytes }),
    removeObjects: (names) => call('/storage/v1/object/captures', { method: 'DELETE', headers: json, body: JSON.stringify({ prefixes: names }) }),
  };
}
const jobId = () => { const id = process.env.JOB || ''; if (!UUID.test(id)) throw new Error('JOB must be a capture job id.'); return id; };

async function claim() {
  const id = jobId(), d = db();
  // Housekeeping first, so a failure below doesn't skip it.
  const cutoff = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
  const old = await d.jobs(`select=id,result_path&created_at=lt.${cutoff}`);
  const paths = old.map((j) => j.result_path).filter(Boolean);
  if (paths.length) await d.removeObjects(paths).catch((e) => console.log(`Couldn’t remove old results: ${e.message}`));
  if (old.length) await d.remove(`created_at=lt.${cutoff}`);
  const stuck = new Date(Date.now() - STUCK_MIN * 6e4).toISOString();
  await d.update(`status=in.(queued,running)&created_at=lt.${stuck}`, { status: 'failed', error: 'The capture didn’t finish in time.', finished_at: new Date().toISOString() });
  console.log(`Housekeeping: removed ${old.length} jobs older than ${KEEP_DAYS} days.`);

  const [job] = await d.jobs(`select=id,user_id,url,sizes,options,status&id=eq.${id}`);
  if (!job) throw new Error('No such capture job.');
  mask(job.url);
  if (job.status !== 'queued') throw new Error(`The job is ${job.status}, not queued.`);
  const run = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;
  await d.update(`id=eq.${id}&status=eq.queued`, { status: 'running', started_at: new Date().toISOString(), progress: 'Starting the browser', run_url: run });
  fs.writeFileSync(JOB_FILE, JSON.stringify({ id: job.id, user: job.user_id, url: job.url, sizes: job.sizes, options: job.options ?? {} }));
  console.log(`Claimed job ${id}: ${job.sizes.length} size(s).`);
}

async function extensionDir() {
  const { unzipSync } = await import('fflate');
  const local = process.env.EXT_ZIP;
  let bytes;
  if (local) bytes = fs.readFileSync(local);
  else { const r = await fetch(PUBLISHED_ZIP); if (!r.ok) throw new Error(`Couldn’t download the Reader extension (${r.status}).`); bytes = new Uint8Array(await r.arrayBuffer()); }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-ext-'));
  for (const [name, data] of Object.entries(unzipSync(bytes))) { const p = path.join(dir, name); fs.mkdirSync(path.dirname(p), { recursive: true }); if (!name.endsWith('/')) fs.writeFileSync(p, data); }
  const sub = path.join(dir, 'conversion-studio-reader');
  return fs.existsSync(path.join(sub, 'manifest.json')) ? sub : dir;
}

async function render() {
  fs.rmSync(RESULT, { force: true }); fs.rmSync(ERROR, { force: true });
  try {
    const job = JSON.parse(fs.readFileSync(JOB_FILE, 'utf8'));
    mask(job.url);
    const { chromium } = await import('playwright-core');
    const ext = await extensionDir();
    // The extension's bridge runs on localhost pages: a blank one is all it needs.
    const server = http.createServer((_, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>Hosted capture</title>'); }).listen(0, '127.0.0.1');
    await new Promise((ok) => server.once('listening', ok));
    const sandbox = process.env.CS_SANDBOX !== '0' && process.getuid?.() !== 0;
    const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'cs-profile-')), {
      channel: 'chromium', headless: true, env: { PATH: process.env.PATH, HOME: os.tmpdir() },
      args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, ...(sandbox ? [] : ['--no-sandbox'])],
    });
    try {
      const page = await ctx.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.locator('html[data-cs-reader]').waitFor({ state: 'attached', timeout: 20000 });
      console.log(`Reader extension ${await page.getAttribute('html', 'data-cs-reader')}, sandbox ${sandbox ? 'on' : 'off'}.`);
      await page.exposeFunction('csProgress', (t) => console.log(`  ${String(t).replace(job.url, '<page>')}`));
      const timeout = 60000 + job.sizes.length * 45000;
      const raw = await page.evaluate(({ url, sizes, options, timeout }) => new Promise((resolve, reject) => {
        const id = `hosted-${Date.now()}`;
        const t = setTimeout(() => reject(new Error('The page took too long to capture.')), timeout);
        addEventListener('message', (e) => {
          const m = e.data; if (!m || m.id !== id) return;
          if (m.type === 'cs-reader-progress') { window.csProgress(m.text); return; }
          if (m.type === 'cs-reader-response') { clearTimeout(t); resolve(m); }
        });
        postMessage({ type: 'cs-reader-capture', id, url, devices: sizes, ...(options.snapshot === false ? {} : { snapshot: true }) }, location.origin);
      }), { url: job.url, sizes: job.sizes, options: job.options, timeout });
      if (raw.error && !raw.shots?.length) throw new Error(String(raw.error));
      delete raw.type; delete raw.id;
      raw.hosted = { extension: await page.getAttribute('html', 'data-cs-reader'), at: new Date().toISOString(), browser: ctx.browser()?.version() ?? 'chromium' };
      fs.writeFileSync(RESULT, zlib.gzipSync(JSON.stringify(raw), { level: 6 }));
      const ok = (raw.shots ?? []).filter((s) => !s.error).length;
      console.log(`Captured ${ok} of ${job.sizes.length} size(s), ${(fs.statSync(RESULT).size / 1e6).toFixed(1)} MB compressed.`);
      if (!ok) throw new Error(raw.shots?.find((s) => s.error)?.error || 'Nothing could be captured.');
    } finally { await ctx.close(); server.close(); }
  } catch (e) {
    fs.rmSync(RESULT, { force: true });
    fs.writeFileSync(ERROR, String(e.message || e).split('\n')[0].slice(0, 400));
    console.log(`Capture failed: ${fs.readFileSync(ERROR, 'utf8')}`);
  }
}

async function finish() {
  const id = jobId(), d = db();
  let job = null; try { job = JSON.parse(fs.readFileSync(JOB_FILE, 'utf8')); } catch { /* claim failed */ }
  if (!job || job.id !== id) { await d.update(`id=eq.${id}&status=in.(queued,running)`, { status: 'failed', error: 'The capture couldn’t start.', finished_at: new Date().toISOString() }); return; }
  mask(job.url);
  const done = (patch) => d.update(`id=eq.${id}`, { ...patch, progress: null, finished_at: new Date().toISOString() });
  if (!fs.existsSync(RESULT)) {
    const why = fs.existsSync(ERROR) ? fs.readFileSync(ERROR, 'utf8') : 'The capture stopped unexpectedly.';
    await done({ status: 'failed', error: why.replaceAll(job.url, 'the page') }); return;
  }
  const name = `${job.user}/${id}.json.gz`;
  try { await d.upload(name, fs.readFileSync(RESULT)); }
  catch (e) { await done({ status: 'failed', error: /413|too large|exceeded/i.test(e.message) ? 'The capture was too large to store. Try fewer sizes.' : 'The result couldn’t be stored.' }); throw e; }
  await done({ status: 'done', result_path: name });
  console.log(`Job ${id} done.`);
}

const step = process.argv[2];
const steps = { claim, render, finish };
if (!steps[step]) { console.error('Usage: node capture/hosted.mjs claim|render|finish'); process.exit(2); }
steps[step]().catch((e) => { console.error(`${step}: ${String(e.message || e).split('\n')[0]}`); process.exit(1); });
