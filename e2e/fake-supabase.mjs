// A stand-in for the parts of Supabase that hosted capture uses (auth user, the capture-start function,
// the capture_jobs table over REST, and the captures bucket), on :8128. capture-start runs the real
// runner (capture/hosted.mjs claim → render → finish) against this server, as the GitHub workflow
// would; only GitHub starting the run is skipped. The database's own checks are tested in
// supabase/test/rls.test.ts.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims) => `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.sig`;
export const FAKE_SB = 'http://127.0.0.1:8128';
export const USER = { id: '6f1c2d34-1111-4222-8333-944455556666', email: 'tester@example.test' };
export const ANON_KEY = jwt({ role: 'anon', iss: 'supabase' });
const SERVICE_KEY = jwt({ role: 'service_role' });
const ACCESS = jwt({ sub: USER.id, email: USER.email, role: 'authenticated', exp: 4102444800 });
/** What supabase-js keeps in localStorage after a sign-in (storageKey from src/cloud/remote.ts). */
export const SESSION = { access_token: ACCESS, refresh_token: 'refresh', token_type: 'bearer', expires_in: 3600 * 24 * 365, expires_at: 4102444800, user: { id: USER.id, email: USER.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } };

export const jobs = new Map(), objects = new Map(), logs = [];
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

function runner(id) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'cs-hosted-'));
  const env = { ...process.env, SUPABASE_URL: FAKE_SB, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, JOB: id, CS_WORK: work, EXT_ZIP: path.join(ROOT, 'dist', 'conversion-studio-reader.zip'), CS_SANDBOX: '0' };
  const step = (name, e) => new Promise((ok) => { const p = spawn(process.execPath, [path.join(ROOT, 'capture', 'hosted.mjs'), name], { env: e }); p.stdout.on('data', (d) => logs.push(String(d))); p.stderr.on('data', (d) => logs.push(String(d))); p.on('close', ok); });
  // As in the workflow: the render step gets no Supabase settings.
  const bare = { ...env }; delete bare.SUPABASE_URL; delete bare.SUPABASE_SERVICE_ROLE_KEY; delete bare.JOB;
  void (async () => { await new Promise((r) => setTimeout(r, 1500)); await step('claim', env); await step('render', bare); await step('finish', env); })();
}

const filter = (q) => {
  const fs_ = [];
  for (const [k, v] of q) {
    if (k === 'select') continue;
    const [op, ...rest] = v.split('.'); const val = rest.join('.');
    if (op === 'eq') fs_.push((j) => String(j[k]) === val);
    else if (op === 'lt') fs_.push((j) => String(j[k]) < val);
    else if (op === 'in') { const set = val.replace(/^\(|\)$/g, '').split(','); fs_.push((j) => set.includes(String(j[k]))); }
  }
  return (j) => fs_.every((f) => f(j));
};
const bodyOf = (q) => new Promise((ok) => { const c = []; q.on('data', (d) => c.push(d)); q.on('end', () => ok(Buffer.concat(c))); });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS', 'access-control-expose-headers': '*' };

export const fakeSupabase = http.createServer(async (q, r) => {
  const send = (status, body, type = 'application/json') => { r.writeHead(status, { ...CORS, 'content-type': type }); r.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  if (q.method === 'OPTIONS') { r.writeHead(204, CORS); r.end(); return; }
  const u = new URL(q.url, FAKE_SB), auth = q.headers.authorization ?? '';
  const service = auth === `Bearer ${SERVICE_KEY}`, user = auth === `Bearer ${ACCESS}`;
  const body = await bodyOf(q);
  if (u.pathname === '/auth/v1/user') return user ? send(200, SESSION.user) : send(401, { msg: 'not signed in' });
  if (u.pathname === '/functions/v1/capture-start') {
    if (!user) return send(401, { error: 'Sign in to capture pages without the extension.' });
    const b = JSON.parse(String(body)); const id = randomUUID();
    jobs.set(id, { id, user_id: USER.id, url: b.url, sizes: b.sizes, options: b.options ?? {}, status: 'queued', progress: null, error: null, result_path: null, run_url: null, created_at: new Date().toISOString(), started_at: null, finished_at: null });
    runner(id);
    return send(200, { id });
  }
  if (u.pathname === '/rest/v1/capture_jobs') {
    const match = filter(u.searchParams);
    if (q.method === 'GET') {
      const rows = [...jobs.values()].filter(match).filter((j) => service || (user && j.user_id === USER.id));
      return /vnd\.pgrst\.object/.test(q.headers.accept ?? '') ? (rows.length === 1 ? send(200, rows[0]) : send(406, { message: 'not one row' })) : send(200, rows);
    }
    if (!service) return send(403, { message: 'permission denied for table capture_jobs' });
    if (q.method === 'PATCH') { const patch = JSON.parse(String(body)); for (const j of jobs.values()) if (match(j)) Object.assign(j, patch); return send(204, ''); }
    if (q.method === 'DELETE') { for (const j of [...jobs.values()]) if (match(j)) jobs.delete(j.id); return send(204, ''); }
  }
  if (u.pathname.startsWith('/rest/v1/rpc/')) return send(200, []);
  if (u.pathname.startsWith('/storage/v1/object/captures')) {
    const name = decodeURIComponent(u.pathname.replace('/storage/v1/object/captures/', ''));
    if (q.method === 'POST' && service) { objects.set(name, body); return send(200, { Key: `captures/${name}` }); }
    if (q.method === 'GET' && (service || (user && name.startsWith(USER.id + '/')))) return objects.has(name) ? send(200, objects.get(name), 'application/gzip') : send(404, { message: 'not found' });
    if (q.method === 'DELETE') { const { prefixes = [] } = JSON.parse(String(body) || '{}'); const gone = prefixes.filter((p) => (service || p.startsWith(USER.id + '/')) && objects.delete(p)); return send(200, gone.map((name) => ({ name }))); }
  }
  if (u.pathname.startsWith('/rest/v1/')) return send(200, []);
  send(404, { message: 'not in the stand-in' });
});
