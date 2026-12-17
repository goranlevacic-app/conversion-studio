import { describe, it, expect } from 'vitest';
import { handle } from '../supabase/functions/monitor-alert/handler';

const env = { SUPABASE_URL: 'https://sb.test', SUPABASE_ANON_KEY: 'anon', BREVO_API_KEY: 'xkeysib-test', ALERT_FROM: 'alerts@example.test' };
const req = (body: unknown, auth = 'Bearer user-token') => new Request('https://fn.test', { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body) });
function fake(allowed = true) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) return new Response(JSON.stringify({ email: 'me@example.test' }));
    if (url.endsWith('/rpc/cs_alert_allowed')) return new Response(JSON.stringify(allowed));
    if (url.startsWith('https://api.brevo.com')) return new Response('{}', { status: 201 });
    return new Response('{}', { status: 404 });
  };
  return { f, calls };
}
const alert = { page: 'Pricing', url: 'https://shop.example/pricing', lines: ['Score 82 → 74', 'New critical: Main button below the fold'], app: 'https://goranlevacic-app.github.io/conversion-studio/', to: 'someone@else.test' };

describe('monitor-alert function', () => {
  it('says whether it is set up, without sending', async () => {
    const { f, calls } = fake();
    expect(await (await handle(req({ ping: true }), env, f)).json()).toEqual({ ready: true });
    expect(await (await handle(req({ ping: true }), { ...env, BREVO_API_KEY: '' }, f)).json()).toEqual({ ready: false });
    expect(calls).toHaveLength(0);
  });
  it('emails only the signed-in caller, as plain text', async () => {
    const { f, calls } = fake();
    const r = await handle(req(alert), env, f);
    expect(await r.json()).toEqual({ sent: true, to: 'me@example.test' });
    const mail = JSON.parse(String(calls.find((c) => c.url.startsWith('https://api.brevo.com'))!.init!.body));
    expect(mail.to).toEqual([{ email: 'me@example.test' }]);
    expect(mail.subject).toBe('Monitoring: Pricing got worse');
    expect(mail.textContent).toMatch(/- New critical: Main button below the fold/);
    expect(mail.htmlContent).toBeUndefined();
  });
  it('refuses without a session, over the daily limit, or when not set up', async () => {
    expect((await handle(req(alert, ''), env, fake().f)).status).toBe(401);
    expect((await handle(req(alert), env, fake(false).f)).status).toBe(429);
    expect((await handle(req(alert), { ...env, ALERT_FROM: '' }, fake().f)).status).toBe(503);
  });
});
