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
    for (const k of Object.keys(users) as (keyof typeof users)[]) await db.query('insert into auth.users (id, email) values ($1, $2)', [users[k], email(k).toUpperCase()]);
  });
  afterAll(async () => { await db?.end(); await admin?.query(`drop database if exists ${DB}`); await admin?.end(); });

  /** Runs one statement as a signed-in user (or anonymously), the way PostgREST does. */
  async function as(who: keyof typeof users | 'anon', text: string, params: unknown[] = []) {
    await db.query('begin');
    try {
      await db.query(`set local role ${who === 'anon' ? 'anon' : 'authenticated'}`);
      if (who !== 'anon') await db.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: users[who], email: email(who), role: 'authenticated' })]);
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
});
