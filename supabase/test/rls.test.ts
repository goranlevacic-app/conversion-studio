// Tests the cloud schema and its row-level security against a real Postgres.
// Run: CS_PG=postgres://postgres@localhost/postgres npm run test:db   (skipped without CS_PG)
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import pg from 'pg';

const URL = process.env.CS_PG;
const DB = 'cs_rls_test';
const sql = (f: string) => readFileSync(new globalThis.URL(f, import.meta.url), 'utf8');

describe.skipIf(!URL)('cloud schema and row-level security', () => {
  let admin: pg.Client, db: pg.Client;
  const users = { ana: randomUUID(), ben: randomUUID(), cid: randomUUID(), eve: randomUUID() };
  const email = (u: keyof typeof users) => `${u}@example.test`;

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: URL }); await admin.connect();
    await admin.query(`drop database if exists ${DB}`); await admin.query(`create database ${DB}`);
    const u = new globalThis.URL(URL!); u.pathname = '/' + DB;
    db = new pg.Client({ connectionString: u.toString() }); await db.connect();
    await db.query(sql('./auth-shim.sql'));
    await db.query(sql('../migrations/0001_init.sql'));
    await db.query(sql('../migrations/0001_init.sql')); // re-runnable
    await db.query(sql('../migrations/0002_capture_jobs.sql'));
    await db.query(sql('../migrations/0002_capture_jobs.sql'));
    await db.query(sql('../migrations/0003_monitor_alerts.sql'));
    await db.query(sql('../migrations/0003_monitor_alerts.sql'));
    await db.query(sql('../migrations/0004_usage_events.sql'));
    await db.query(sql('../migrations/0004_usage_events.sql'));
    await db.query(sql('../migrations/0005_guest_capture.sql'));
    await db.query(sql('../migrations/0005_guest_capture.sql'));
    for (const k of Object.keys(users) as (keyof typeof users)[]) await db.query('insert into auth.users (id, email) values ($1, $2)', [users[k], email(k).toUpperCase()]);
  });
  afterAll(async () => { await db?.end(); await admin?.query(`drop database if exists ${DB}`); await admin?.end(); });

  /** Runs one statement as a signed-in user (or anonymously), the way PostgREST does. */
  async function as(who: keyof typeof users | 'anon', text: string, params: unknown[] = [], guestId?: string) {
    await db.query('begin');
    try {
      await db.query(`set local role ${who === 'anon' && !guestId ? 'anon' : 'authenticated'}`);
      if (guestId) await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: guestId, role: 'authenticated', is_anonymous: true })]);
      else if (who !== 'anon') await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: users[who], email: email(who), role: 'authenticated' })]);
      const r = await db.query(text, params);
      await db.query('commit');
      return r.rows;
    } catch (e) { await db.query('rollback'); throw e; }
  }
  const fails = async (p: Promise<unknown>, re?: RegExp) => { let err: Error | null = null; try { await p; } catch (e) { err = e as Error; } expect(err, 'expected an error').not.toBeNull(); if (re) expect(err!.message).toMatch(re); };

  let project: string;

  it('creates a profile per account and makes the creator the owner', async () => {
    const p = await as('ana', 'select email from public.profiles');
    expect(p).toEqual([{ email: 'ana@example.test' }]);
    [{ id: project }] = await as('ana', `insert into public.projects (name) values ('Acme') returning id`);
    expect(await as('ana', 'select role from public.project_members where project_id = $1', [project])).toEqual([{ role: 'owner' }]);
    await fails(as('ana', `insert into public.projects (name, owner) values ('X', $1)`, [users.ben]), /row-level security/);
  });

  it('keeps projects, items and comments private to members', async () => {
    await as('ana', `insert into public.items (project_id, kind, id, data) values ($1, 'decision', 'd1', '{"title":"Raise contrast"}')`, [project]);
    expect(await as('ben', 'select * from public.projects')).toEqual([]);
    expect(await as('ben', 'select * from public.items')).toEqual([]);
    await fails(as('ben', `insert into public.items (project_id, kind, id, data) values ($1, 'decision', 'x', '{}')`, [project]), /row-level security/);
    expect(await as('ben', 'select * from public.project_members')).toEqual([]);
    await fails(as('anon', 'select * from public.projects'), /permission denied/);
    await fails(as('anon', 'select * from public.items'), /permission denied/);
  });

  it('adds invited people when they sign in, with the invited role', async () => {
    await fails(as('ben', `insert into public.invites (project_id, email, role) values ($1, 'eve@example.test', 'editor')`, [project]), /row-level security/);
    await as('ana', `insert into public.invites (project_id, email, role) values ($1, 'ben@example.test', 'editor'), ($1, 'cid@example.test', 'viewer')`, [project]);
    expect(await as('ben', 'select role from public.invites')).toEqual([{ role: 'editor' }]);
    expect(await as('ben', 'select public.cs_accept_invites() as id')).toEqual([{ id: project }]);
    expect(await as('cid', 'select public.cs_accept_invites() as id')).toEqual([{ id: project }]);
    expect(await as('eve', 'select public.cs_accept_invites() as id')).toEqual([]);
    expect((await as('ben', 'select name from public.projects')).map((r) => r.name)).toEqual(['Acme']);
    const emails = (await as('ben', 'select email from public.profiles order by email')).map((r) => r.email);
    expect(emails).toEqual(['ana@example.test', 'ben@example.test', 'cid@example.test']);
    expect(await as('eve', 'select email from public.profiles')).toEqual([{ email: 'eve@example.test' }]);
    // Nobody can add themselves.
    await fails(as('eve', `insert into public.project_members (project_id, user_id, role) values ($1, $2, 'owner')`, [project, users.eve]), /row-level security/);
  });

  it('lets editors write and viewers only read and comment', async () => {
    await as('ben', `insert into public.items (project_id, kind, id, data) values ($1, 'flow', 'f1', '{"name":"Signup"}')`, [project]);
    const [row] = await as('ben', `select updated_by from public.items where id = 'f1'`);
    expect(row.updated_by).toBe(users.ben);
    await fails(as('cid', `update public.items set data = '{}' where project_id = $1 and id = 'f1'`, [project]).then((r) => { if ((r as unknown[]).length === 0) throw new Error('row-level security: no rows'); }));
    expect((await as('cid', `select data from public.items where id = 'f1'`))[0].data).toEqual({ name: 'Signup' });
    await fails(as('cid', `insert into public.items (project_id, kind, id, data) values ($1, 'flow', 'f2', '{}')`, [project]), /row-level security/);
    const [c] = await as('cid', `insert into public.comments (project_id, target_kind, target_id, body) values ($1, 'decision', 'd1', 'Do we have data for this?') returning id, author`, [project]);
    expect(c.author).toBe(users.cid);
    await fails(as('eve', `insert into public.comments (project_id, target_kind, target_id, body) values ($1, 'decision', 'd1', 'hi')`, [project]), /row-level security/);
    // Only the author edits the body; an editor can resolve.
    await fails(as('ben', `update public.comments set body = 'changed' where id = $1`, [c.id]), /Only the author/);
    await as('ben', `update public.comments set resolved_at = now() where id = $1`, [c.id]);
    const [after] = await as('ana', 'select body, resolved_by, author from public.comments where id = $1', [c.id]);
    expect(after).toEqual({ body: 'Do we have data for this?', resolved_by: users.ben, author: users.cid });
    // A viewer can't promote themselves; only owners change roles.
    expect(await as('cid', `update public.project_members set role = 'owner' where user_id = $1 returning role`, [users.cid])).toEqual([]);
  });

  it('enforces size limits and keeps at least one owner', async () => {
    const big = JSON.stringify({ s: 'x'.repeat(400000) });
    await fails(as('ana', `insert into public.items (project_id, kind, id, data) values ($1, 'page', 'big', $2::jsonb)`, [project, big]), /Item too large/);
    await fails(as('ana', `insert into public.items (project_id, kind, id, data) values ($1, 'nonsense', 'x', '{}')`, [project]), /check constraint/);
    await fails(as('ana', 'delete from public.project_members where user_id = $1', [users.ana]), /at least one owner/);
    await as('ana', `update public.project_members set role = 'owner' where user_id = $1`, [users.ben]);
    await as('ana', 'delete from public.project_members where user_id = $1', [users.ana]); // can leave now
    expect((await as('ben', 'select user_id from public.project_members where role = $1', ['owner'])).map((r) => r.user_id)).toEqual([users.ben]);
    // The recorded owner of the project row can't be rewritten.
    await as('ben', `update public.projects set owner = $2, name = 'Acme 2' where id = $1`, [project, users.ben]);
    expect(await as('ben', 'select owner, name from public.projects')).toEqual([{ owner: users.ana, name: 'Acme 2' }]);
  });

  it('opens a published report by its link only, counting views', async () => {
    const [r] = await as('ben', `insert into public.reports (project_id, title, html) values ($1, 'Audit', '<p>hi</p>') returning id, token`, [project]);
    expect(r.token).toMatch(/^[0-9a-f]{64}$/);
    expect(await as('anon', 'select title, html from public.cs_open_report($1)', [r.token])).toEqual([{ title: 'Audit', html: '<p>hi</p>' }]);
    await as('anon', 'select * from public.cs_open_report($1)', [r.token]);
    expect(await as('anon', 'select * from public.cs_open_report($1)', ['nope'])).toEqual([]);
    await fails(as('anon', 'select * from public.reports'), /permission denied/);
    expect(await as('ben', 'select views from public.report_stats')).toEqual([{ views: 2 }]);
    expect(await as('eve', 'select * from public.report_stats')).toEqual([]);
    await fails(as('anon', `insert into public.report_stats (report_id, views) values ($1, 999)`, [r.id]), /permission denied/);
    await as('ben', 'update public.reports set revoked = true, token = $2 where id = $1', [r.id, 'hijack']);
    expect(await as('anon', 'select * from public.cs_open_report($1)', [r.token])).toEqual([]);
    expect(await as('anon', 'select * from public.cs_open_report($1)', ['hijack'])).toEqual([]);
    await fails(as('anon', 'select public.cs_accept_invites()'), /permission denied/);
  });

  it('removes everything with the project, and only the owner can delete it', async () => {
    expect(await as('cid', 'delete from public.projects where id = $1 returning id', [project])).toEqual([]);
    expect(await as('ben', 'delete from public.projects where id = $1 returning id', [project])).toEqual([{ id: project }]);
    const [{ n }] = await db.query('select (select count(*) from public.items) + (select count(*) from public.comments) + (select count(*) from public.project_members) + (select count(*) from public.reports) as n').then((r) => r.rows);
    expect(Number(n)).toBe(0);
  });

  describe('hosted capture jobs', () => {
    const sizes = JSON.stringify([{ id: 'd1440', width: 1440, height: 900 }]);
    const request = (who: keyof typeof users | 'anon', url: string, sz = sizes) => as(who, 'select public.cs_capture_request($1, $2::jsonb) as id', [url, sz]).then((r) => r[0].id as string);

    it('records a request for the signed-in user only, who alone can read it', async () => {
      const id = await request('ana', 'https://example.com/pricing');
      expect(await as('ana', 'select url, status, user_id from public.capture_jobs')).toEqual([{ url: 'https://example.com/pricing', status: 'queued', user_id: users.ana }]);
      expect(await as('ben', 'select * from public.capture_jobs')).toEqual([]);
      await fails(request('anon', 'https://example.com'), /permission denied/);
      await fails(as('anon', 'select * from public.capture_jobs'), /permission denied/);
      // No direct writes: not even to one's own job.
      await fails(as('ana', `insert into public.capture_jobs (user_id, url, sizes) values ($1, 'https://x.com', '[]')`, [users.ana]), /permission denied/);
      await fails(as('ana', `update public.capture_jobs set status = 'done' where id = $1`, [id]), /permission denied/);
      await as('ben', 'select public.cs_capture_fail($1, $2)', [id, 'not mine']);
      expect((await as('ana', 'select status from public.capture_jobs where id = $1', [id]))[0].status).toBe('queued');
      await as('ana', 'select public.cs_capture_fail($1, $2)', [id, 'GitHub refused']);
      expect((await as('ana', 'select status, error from public.capture_jobs where id = $1', [id]))[0]).toEqual({ status: 'failed', error: 'GitHub refused' });
    });

    it('refuses private addresses, bad sizes and malformed addresses', async () => {
      for (const url of ['http://localhost:3000/', 'http://127.0.0.1/', 'http://10.1.2.3/x', 'http://192.168.0.1', 'http://172.20.1.1', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'http://2130706433/', 'http://intranet/', 'http://printer.local/', 'https://user@localhost/'])
        await fails(request('ben', url), /private network/);
      for (const url of ['ftp://example.com', 'javascript:alert(1)', 'example.com', ''])
        await fails(request('ben', url), /web address/);
      await fails(request('ben', 'https://example.com', '[]'), /at least one size/);
      await fails(request('ben', 'https://example.com', JSON.stringify([{ width: 100, height: 800 }])), /between 280 and 2560/);
      await fails(request('ben', 'https://example.com', JSON.stringify(Array.from({ length: 7 }, () => ({ width: 390, height: 844 })))), /at most 6/);
      expect(await as('ben', 'select * from public.capture_jobs')).toEqual([]);
    });

    it('limits captures in progress and per day', async () => {
      await request('cid', 'https://example.com/a');
      await request('cid', 'https://example.com/b');
      await fails(request('cid', 'https://example.com/c'), /2 captures in progress/);
      await db.query(`update public.capture_jobs set status = 'done' where user_id = $1`, [users.cid]);
      await db.query(`insert into public.capture_jobs (user_id, url, sizes, status) select $1, 'https://example.com', '[]', 'done' from generate_series(1, 18)`, [users.cid]);
      await fails(request('cid', 'https://example.com/d'), /limit of 20/);
      await db.query(`update public.capture_jobs set created_at = now() - interval '25 hours' where user_id = $1`, [users.cid]);
      expect(await request('cid', 'https://example.com/e')).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('keeps results private to their owner', async () => {
      await db.query(`insert into storage.objects (bucket_id, name) values ('captures', $1), ('captures', $2)`, [`${users.ana}/j1.json.gz`, `${users.ben}/j2.json.gz`]);
      expect((await as('ana', `select name from storage.objects where bucket_id = 'captures'`)).map((r) => r.name)).toEqual([`${users.ana}/j1.json.gz`]);
      expect(await as('ana', `delete from storage.objects where name = $1 returning name`, [`${users.ben}/j2.json.gz`])).toEqual([]);
      expect(await as('ana', `delete from storage.objects where name = $1 returning name`, [`${users.ana}/j1.json.gz`])).toHaveLength(1);
      expect((await db.query(`select public from storage.buckets where id = 'captures'`)).rows).toEqual([{ public: false }]);
    });
    describe('monitor alerts', () => {
    it('caps alerts at 20 a day per user, and nobody reads the log', async () => {
      for (let i = 0; i < 20; i++) expect((await as('eve', 'select public.cs_alert_allowed() as ok'))[0].ok).toBe(true);
      expect((await as('eve', 'select public.cs_alert_allowed() as ok'))[0].ok).toBe(false);
      expect((await as('ana', 'select public.cs_alert_allowed() as ok'))[0].ok).toBe(true);
      await expect(as('anon', 'select public.cs_alert_allowed()')).rejects.toThrow(/permission denied/);
      await expect(as('eve', 'select * from public.alert_log')).rejects.toThrow(/permission denied/);
      await db.query(`update public.alert_log set sent_at = now() - interval '25 hours' where user_id = $1`, [users.eve]);
      expect((await as('eve', 'select public.cs_alert_allowed() as ok'))[0].ok).toBe(true);
    });
  });
});

  it('usage counts: anyone may add a well-formed event, nobody can read them back through the API', async () => {
    const id = randomUUID(), at = new Date().toISOString();
    const row = (name: string, props = '{}') => as('anon', `insert into public.usage_events (install_id, session_id, name, props, at, app_version) values ($1, 's1', $2, $3::jsonb, $4, '2026.12')`, [id, name, props, at]);
    await row('first_visit');
    await row('finding_opened', '{"from":"list","sample":false}');
    await expect(row('page_url_was')).rejects.toThrow();
    await expect(row('app_open', JSON.stringify({ note: 'x'.repeat(2000) }))).rejects.toThrow();
    await expect(as('anon', 'select * from public.usage_events')).rejects.toThrow();
    await expect(as('ben', 'select * from public.usage_events')).rejects.toThrow();
    await expect(as('anon', 'select * from public.usage_summary')).rejects.toThrow();
    const r = await db.query('select minutes from public.usage_first_finding where install_id = $1', [id]);
    expect(r.rows[0].minutes).not.toBeNull();
  });

  it('guests (instant review) get two sizes, two a day, and a shared daily cap', async () => {
    const g = randomUUID();
    await db.query('insert into auth.users (id, email) values ($1, null)', [g]).catch(async () => db.query('insert into auth.users (id) values ($1)', [g]));
    const one = [{ id: 'd1440', label: 'Desktop', group: 'desktop', width: 1440, height: 900 }];
    const three = [...one, { id: 'm390', label: 'Phone', group: 'mobile', width: 390, height: 844 }, { id: 't768', label: 'Tablet', group: 'tablet', width: 768, height: 1024 }];
    const req = (sz: unknown[]) => as('anon', 'select public.cs_capture_request($1, $2::jsonb) as id', ['https://example.com', JSON.stringify(sz)], g);
    await fails(req(three), /at most 2 sizes/);
    const first = (await req(one))[0].id as string;
    await fails(req(one), /1 captures in progress/);
    await db.query(`update public.capture_jobs set status = 'done' where id = $1`, [first]);
    await req(one);
    await db.query(`update public.capture_jobs set status = 'done' where user_id = $1`, [g]);
    await fails(req(one), /today's 2 reviews without an account/);
    const rows = await db.query('select count(*)::int as n from public.capture_jobs where user_id = $1 and guest', [g]);
    expect(rows.rows[0].n).toBe(2);
    await fails(as('anon', 'select public.cs_guest_daily_cap()', [], g));
    // A guest session can't reach anything shared.
    expect(await as('anon', 'select * from public.projects', [], g)).toEqual([]);
    await fails(as('anon', "insert into public.projects (name) values ('guest project')", [], g), /row-level security/);
    // An account can still create one.
    const made = await as('ana', "insert into public.projects (name) values ('ana project') returning id");
    expect(made).toHaveLength(1);
  });
});
