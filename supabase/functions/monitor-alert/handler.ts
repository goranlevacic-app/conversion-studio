// monitor-alert: emails a signed-in user that a page they monitor got worse, or (kind: "digest") the
// weekly summary of a project they turned it on for.
//
// The address is the caller's own, read from their session (auth/v1/user): the request can't name
// a recipient. cs_alert_allowed() (migration 0003) records the alert and caps it at 20 a day per user.
// The email is plain text built from a short summary the app sends (lengths capped, no HTML).
//
// Settings (Supabase → Edge Functions → Secrets): BREVO_API_KEY (Brevo → SMTP & API → API keys) and
// ALERT_FROM, a sender address verified in Brevo, e.g. alerts@yourdomain.com. Optional ALERT_FROM_NAME.
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase.
// { "ping": true } answers whether alerts are set up, without sending anything.
// No imports, so it runs unchanged in Deno (index.ts) and in the unit tests.

export type Env = Record<string, string | undefined>;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const clean = (s: unknown, max: number) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').slice(0, max);

export async function handle(req: Request, env: Env, fetchFn: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: 'Sign in to get alerts by email.' });
  const { SUPABASE_URL: sb, SUPABASE_ANON_KEY: anon, BREVO_API_KEY: key, ALERT_FROM: from } = env;
  if (!sb || !anon) return json(500, { error: 'The function is missing its Supabase settings.' });
  const ready = !!key && !!from && /^\S+@\S+\.\S+$/.test(from);

  let body: { ping?: unknown; kind?: unknown; page?: unknown; url?: unknown; lines?: unknown; app?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'The request wasn’t valid JSON.' }); }
  if (body.ping) return json(200, { ready });
  if (!ready) return json(503, { error: 'Email alerts aren’t set up on this server yet (BREVO_API_KEY and ALERT_FROM are missing).' });

  // Who is asking: the recipient is always the caller.
  const u = await fetchFn(`${sb}/auth/v1/user`, { headers: { apikey: anon, authorization: auth } });
  if (!u.ok) return json(401, { error: 'Your session has expired. Sign in again.' });
  const me = await u.json() as { email?: string };
  if (!me.email) return json(400, { error: 'Your account has no email address.' });

  const page = clean(body.page, 120) || 'A monitored page';
  const url = clean(body.url, 500);
  const lines = (Array.isArray(body.lines) ? body.lines : []).slice(0, 12).map((x) => `- ${clean(x, 240)}`);
  if (!lines.length) return json(400, { error: 'Nothing to report.' });
  const app = /^https:\/\/[\w.-]+(\/[\w./-]*)?$/.test(String(body.app ?? '')) ? String(body.app) : '';

  const allowed = await fetchFn(`${sb}/rest/v1/rpc/cs_alert_allowed`, { method: 'POST', headers: { apikey: anon, authorization: auth, 'content-type': 'application/json' }, body: '{}' });
  if (!allowed.ok) return json(502, { error: 'The alert couldn’t be recorded (is migration 0003 applied?).' });
  if (await allowed.json() !== true) return json(429, { error: 'Daily limit reached: at most 20 alert emails in 24 hours.' });

  const digest = body.kind === 'digest';
  const text = (digest ? [
    `Your week in ${page}:`, '', ...lines, '',
    app ? `Open Conversion Studio for the details: ${app}` : 'Open Conversion Studio for the details.',
    '', 'You get this because you turned on the weekly summary for this project. Turn it off on its Overview.',
  ] : [
    `${page} got worse in its latest monitoring run.`, url, '', ...lines, '',
    'Differences are measured between two captures of the page; content that changes on its own (ads, rotating banners) can cause some.',
    app ? `Open Conversion Studio to see the details: ${app}` : 'Open Conversion Studio to see the details.',
    '', 'You get this because you turned on email alerts for this monitor. Turn them off in Page audits → Page → Manage pages and monitors.',
  ]).filter((x, i, a) => x !== '' || a[i - 1] !== '').join('\n');
  const r = await fetchFn('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: { 'api-key': key!, accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify({ sender: { email: from, name: env.ALERT_FROM_NAME || 'Conversion Studio' }, to: [{ email: me.email }], subject: digest ? `This week in ${page}` : `Monitoring: ${page} got worse`, textContent: text }),
  });
  if (!r.ok) return json(502, { error: r.status === 401 ? 'The email service refused the key (check BREVO_API_KEY).' : `The email service answered ${r.status}.` });
  return json(200, { sent: true, to: me.email });
}
