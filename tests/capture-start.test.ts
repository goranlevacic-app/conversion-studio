// The capture-start function, with Supabase and GitHub replaced by recorded fakes.
import { describe, it, expect } from 'vitest';
import { handle } from '../supabase/functions/capture-start/handler';

const ENV = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'anon', GH_TOKEN: 'ghtok', GH_REPO: 'me/conversion-studio' };
const post = (body: unknown, auth = 'Bearer user-jwt') => new Request('https://p.supabase.co/functions/v1/capture-start', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
function fake(answers: Record<string, () => Response>) {
  const calls: { url: string; init: RequestInit; body: any }[] = [];
  const f = async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(String(init.body)) : null });
    const k = Object.keys(answers).find((p) => url.includes(p));
    return k ? answers[k]() : new Response('{}', { status: 404 });
  };
  return { f, calls };
}
const SIZES = [{ id: 'd1440', label: 'Desktop 1440', group: 'desktop', width: 1440, height: 900, dsf: 1, mobile: false }];

describe('capture-start function', () => {
  it('records the job as the caller and starts the workflow with only the job id', async () => {
    const { f, calls } = fake({ 'rpc/cs_capture_request': () => ok('11111111-2222-3333-4444-555555555555'), '/dispatches': () => new Response(null, { status: 204 }) });
    const r = await handle(post({ url: 'https://example.com/pricing', sizes: SIZES, options: { snapshot: true } }), ENV, f);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ id: '11111111-2222-3333-4444-555555555555' });
    expect(calls[0].url).toBe('https://p.supabase.co/rest/v1/rpc/cs_capture_request');
    expect((calls[0].init.headers as Record<string, string>).authorization).toBe('Bearer user-jwt');
    expect(calls[0].body).toEqual({ p_url: 'https://example.com/pricing', p_sizes: SIZES, p_options: { snapshot: true } });
    expect(calls[1].url).toBe('https://api.github.com/repos/me/conversion-studio/actions/workflows/capture.yml/dispatches');
    expect((calls[1].init.headers as Record<string, string>).authorization).toBe('Bearer ghtok');
    expect(calls[1].body).toEqual({ ref: 'main', inputs: { job: '11111111-2222-3333-4444-555555555555' } });
    // The address never goes to GitHub.
    expect(JSON.stringify(calls[1])).not.toContain('example.com');
  });

  it('asks for a sign-in, passes on the database’s refusal, and says when it isn’t set up', async () => {
    const { f, calls } = fake({ 'rpc/cs_capture_request': () => ok({ message: 'That address is on a private network. Hosted capture can only open public websites.' }, 400) });
    expect((await handle(post({ url: 'x', sizes: [] }, ''), ENV, f)).status).toBe(401);
    const r = await handle(post({ url: 'http://10.0.0.1', sizes: SIZES }), ENV, f);
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/private network/);
    expect(calls.some((c) => c.url.includes('github'))).toBe(false);
    const n = await handle(post({ url: 'https://example.com', sizes: SIZES }), { ...ENV, GH_TOKEN: undefined }, f);
    expect(n.status).toBe(503);
    expect((await handle(new Request('https://x', { method: 'OPTIONS' }), ENV, f)).headers.get('access-control-allow-origin')).toBe('*');
  });

  it('marks the job failed when GitHub refuses, with a reason a person can act on', async () => {
    const { f, calls } = fake({ 'rpc/cs_capture_request': () => ok('job-1'), '/dispatches': () => new Response('{"message":"Bad credentials"}', { status: 401 }), 'rpc/cs_capture_fail': () => ok(null) });
    const r = await handle(post({ url: 'https://example.com', sizes: SIZES }), ENV, f);
    expect(r.status).toBe(502);
    expect((await r.json()).error).toMatch(/token was refused/);
    const fail = calls.find((c) => c.url.endsWith('cs_capture_fail'))!;
    expect(fail.body.p_id).toBe('job-1');
    expect((fail.init.headers as Record<string, string>).authorization).toBe('Bearer user-jwt');
  });

  it('cleans the sizes it passes on', async () => {
    const { f, calls } = fake({ 'rpc/cs_capture_request': () => ok('j'), '/dispatches': () => new Response(null, { status: 204 }) });
    await handle(post({ url: 'https://example.com', sizes: [{ id: 'x'.repeat(99), width: '390', height: 844.4, dsf: 3, mobile: 'yes', evil: '<script>' }] }), ENV, f);
    expect(calls[0].body.p_sizes).toEqual([{ id: 'x'.repeat(40), label: '', group: 'custom', width: 390, height: 844, dsf: 1, mobile: false }]);
  });
});
