// capture-start: starts a hosted capture for a signed-in user.
//
// 1. Records the request through cs_capture_request() with the caller's own token, so the database
//    checks who they are, the address (public websites only), the sizes and their limits.
// 2. Starts the "Hosted capture" GitHub workflow with only the job id: the address never reaches
//    GitHub's (public) run page or logs. The workflow reads it from the database.
//
// Settings (Supabase → Edge Functions → Secrets): GH_TOKEN, a fine-grained token with
// "Actions: read and write" on the repository only; GH_REPO, e.g. goranlevacic-app/conversion-studio.
// Optional: GH_WORKFLOW (default capture.yml), GH_REF (default main).
// SUPABASE_URL and SUPABASE_ANON_KEY are provided by Supabase.
// No imports, so it runs unchanged in Deno (index.ts) and in the unit tests.

export type Env = Record<string, string | undefined>;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

export async function handle(req: Request, env: Env, fetchFn: Fetch = fetch): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json(405, { error: 'Use POST.' });
  const auth = req.headers.get('authorization') ?? '';
  if (!/^Bearer\s+\S+/.test(auth)) return json(401, { error: 'Sign in to capture pages without the extension.' });
  const { SUPABASE_URL: sb, SUPABASE_ANON_KEY: anon, GH_TOKEN: gh, GH_REPO: repo } = env;
  if (!sb || !anon) return json(500, { error: 'The function is missing its Supabase settings.' });
  if (!gh || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return json(503, { error: 'Hosted capture isn’t set up on this server yet (GH_TOKEN and GH_REPO are missing).' });

  let body: { url?: unknown; sizes?: unknown; options?: unknown };
  try { body = await req.json(); } catch { return json(400, { error: 'The request wasn’t valid JSON.' }); }
  if (typeof body.url !== 'string' || !Array.isArray(body.sizes)) return json(400, { error: 'Send the page address and the sizes.' });
  const sizes = body.sizes.slice(0, 12).map((s) => {
    const o = (s ?? {}) as Record<string, unknown>;
    return { id: String(o.id ?? '').slice(0, 40), label: String(o.label ?? '').slice(0, 60), group: String(o.group ?? 'custom').slice(0, 12), width: Math.round(Number(o.width)), height: Math.round(Number(o.height)), dsf: Number(o.dsf) === 2 ? 2 : 1, mobile: o.mobile === true };
  });
  const options = body.options && typeof body.options === 'object' && !Array.isArray(body.options) ? body.options : {};

  const rpc = (fn: string, args: unknown) => fetchFn(`${sb}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: anon, authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(args) });
  const r = await rpc('cs_capture_request', { p_url: body.url, p_sizes: sizes, p_options: options });
  if (!r.ok) {
    const e = await r.json().catch(() => ({})) as { message?: string };
    if (r.status === 401 || /JWT|permission denied/i.test(e.message ?? '')) return json(401, { error: 'Your session has expired. Sign in again.' });
    return json(400, { error: (e.message ?? 'The capture couldn’t be recorded.').slice(0, 300) });
  }
  const id = await r.json() as string;

  const d = await fetchFn(`https://api.github.com/repos/${repo}/actions/workflows/${env.GH_WORKFLOW || 'capture.yml'}/dispatches`, {
    method: 'POST',
    headers: { authorization: `Bearer ${gh}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'conversion-studio-capture', 'content-type': 'application/json' },
    body: JSON.stringify({ ref: env.GH_REF || 'main', inputs: { job: id } }),
  });
  if (!d.ok) {
    const why = d.status === 401 || d.status === 403 ? 'the GitHub token was refused (check it has Actions: read and write on the repository and hasn’t expired)' : d.status === 404 ? 'GitHub couldn’t find the repository or the capture workflow' : `GitHub answered ${d.status}`;
    await rpc('cs_capture_fail', { p_id: id, p_error: `The capture couldn’t start: ${why}.` }).catch(() => undefined);
    return json(502, { error: `The capture couldn’t start: ${why}.`, id });
  }
  return json(200, { id });
}
