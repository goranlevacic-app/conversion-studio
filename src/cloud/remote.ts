// What the app needs from the cloud, and the Supabase implementation. The sync engine and the UI talk
// to the `Remote` interface, so tests run against an in-memory fake with the same rules.
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { cloudConfig } from './config';
import type { HostedService, HostedJob } from '../live/hosted';

export type Role = 'owner' | 'editor' | 'viewer';
export type ItemKind = 'page' | 'flow' | 'paywall' | 'cta' | 'study' | 'decision' | 'experiment' | 'dataset' | 'monitor';
export interface CloudProject { id: string; name: string; goal: string | null; owner: string; role: Role; updated_at: string }
export interface ItemRow { project_id: string; kind: ItemKind; id: string; data: unknown; deleted: boolean; updated_at?: string; updated_by?: string | null }
export interface Member { user_id: string; email: string; role: Role }
export interface Invite { id: string; email: string; role: Exclude<Role, 'owner'>; created_at: string }
export type CommentTarget = 'finding' | 'decision' | 'page' | 'flow' | 'experiment' | 'report';
export interface Comment { id: string; project_id: string; target_kind: CommentTarget; target_id: string; body: string; author: string; author_email?: string; created_at: string; edited_at: string | null; resolved_at: string | null }
export interface ReportRow { id: string; project_id: string; token: string; title: string; spec: unknown; updated_at: string; revoked: boolean; views?: number; last_viewed_at?: string | null }
/** `guest`: a temporary session without an account (no email), used only for an instant hosted capture. */
export interface Me { id: string; email: string; guest?: boolean }

export interface Remote {
  me(): Promise<Me | null>;
  acceptInvites(): Promise<string[]>;
  listProjects(): Promise<CloudProject[]>;
  createProject(name: string, goal?: string): Promise<CloudProject>;
  updateProject(id: string, patch: { name?: string; goal?: string | null }): Promise<void>;
  deleteProject(id: string): Promise<void>;
  pull(projectId: string, since: string | null): Promise<ItemRow[]>;
  push(rows: ItemRow[]): Promise<void>;
  members(projectId: string): Promise<Member[]>;
  setRole(projectId: string, userId: string, role: Role): Promise<void>;
  removeMember(projectId: string, userId: string): Promise<void>;
  invites(projectId: string): Promise<Invite[]>;
  invite(projectId: string, email: string, role: Invite['role']): Promise<void>;
  cancelInvite(id: string): Promise<void>;
  comments(projectId: string): Promise<Comment[]>;
  addComment(c: Pick<Comment, 'project_id' | 'target_kind' | 'target_id' | 'body'>): Promise<Comment>;
  resolveComment(id: string, resolved: boolean): Promise<void>;
  deleteComment(id: string): Promise<void>;
  reports(projectId: string): Promise<ReportRow[]>;
  publishReport(r: { project_id: string; title: string; spec: unknown; html: string; id?: string }): Promise<ReportRow>;
  revokeReport(id: string): Promise<void>;
  openReport(token: string): Promise<{ title: string; html: string; updated_at: string } | null>;
  /** Capture without the extension (needs the capture-start function and the 0002 migration). */
  hosted?: HostedService;
  /** Monitor alerts by email to the signed-in user (needs the monitor-alert function and the 0003 migration). */
  alerts?: { ready(): Promise<boolean>; send(a: { page: string; url: string; lines: string[]; app: string; kind?: 'digest' }): Promise<string> };
}

// ---------------------------------------------------------------- Supabase

let client: Promise<SupabaseClient> | null = null;
let clientFor = '';
/** The Supabase client, loaded on first use (the library isn't in the main bundle). */
export function supabase(): Promise<SupabaseClient> | null {
  const c = cloudConfig();
  if (!c) return null;
  const key = c.url + '|' + c.anonKey;
  if (!client || clientFor !== key) {
    clientFor = key;
    client = import('@supabase/supabase-js').then(({ createClient }) => createClient(c.url, c.anonKey, {
      auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'conversion-studio/cloud/auth' },
    }));
  }
  return client;
}

const PAGE = 1000;
function ok<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export function supabaseRemote(sb: SupabaseClient): Remote {
  const meId = async () => { const { data } = await sb.auth.getUser(); if (!data.user) throw new Error('Not signed in'); return data.user; };
  const emails = async (ids: string[]) => {
    if (!ids.length) return new Map<string, string>();
    const rows = ok(await sb.from('profiles').select('id,email').in('id', [...new Set(ids)]));
    return new Map((rows as { id: string; email: string }[]).map((r) => [r.id, r.email]));
  };
  return {
    async me() { const { data } = await sb.auth.getUser(); const u: User | null = data.user; return u ? { id: u.id, email: u.email ?? '', ...(u.is_anonymous ? { guest: true } : {}) } : null; },
    async acceptInvites() { return (ok(await sb.rpc('cs_accept_invites')) as string[] | null) ?? []; },
    async listProjects() {
      const me = await meId();
      const roles = ok(await sb.from('project_members').select('project_id,role').eq('user_id', me.id)) as { project_id: string; role: Role }[];
      if (!roles.length) return [];
      const ps = ok(await sb.from('projects').select('id,name,goal,owner,updated_at').in('id', roles.map((r) => r.project_id))) as Omit<CloudProject, 'role'>[];
      return ps.map((p) => ({ ...p, role: roles.find((r) => r.project_id === p.id)!.role }));
    },
    async createProject(name, goal) {
      const me = await meId();
      const p = ok(await sb.from('projects').insert({ name, goal: goal || null, owner: me.id }).select('id,name,goal,owner,updated_at').single()) as Omit<CloudProject, 'role'>;
      return { ...p, role: 'owner' };
    },
    async updateProject(id, patch) { ok(await sb.from('projects').update(patch).eq('id', id)); },
    async deleteProject(id) { ok(await sb.from('projects').delete().eq('id', id)); },
    async pull(projectId, since) {
      const out: ItemRow[] = [];
      for (let from = 0; ; from += PAGE) {
        let q = sb.from('items').select('*').eq('project_id', projectId).order('updated_at', { ascending: true }).range(from, from + PAGE - 1);
        if (since) q = q.gt('updated_at', since);
        const rows = ok(await q) as ItemRow[];
        out.push(...rows);
        if (rows.length < PAGE) return out;
      }
    },
    async push(rows) {
      for (let i = 0; i < rows.length; i += 100) {
        ok(await sb.from('items').upsert(rows.slice(i, i + 100).map(({ updated_at: _u, updated_by: _b, ...r }) => r), { onConflict: 'project_id,kind,id' }));
      }
    },
    async members(projectId) {
      const rows = ok(await sb.from('project_members').select('user_id,role').eq('project_id', projectId)) as { user_id: string; role: Role }[];
      const e = await emails(rows.map((r) => r.user_id));
      return rows.map((r) => ({ ...r, email: e.get(r.user_id) ?? '' })).sort((a, b) => a.email.localeCompare(b.email));
    },
    async setRole(projectId, userId, role) { ok(await sb.from('project_members').update({ role }).eq('project_id', projectId).eq('user_id', userId)); },
    async removeMember(projectId, userId) { ok(await sb.from('project_members').delete().eq('project_id', projectId).eq('user_id', userId)); },
    async invites(projectId) { return ok(await sb.from('invites').select('id,email,role,created_at').eq('project_id', projectId).order('created_at')) as Invite[]; },
    async invite(projectId, email, role) { const me = await meId(); ok(await sb.from('invites').upsert({ project_id: projectId, email: email.trim().toLowerCase(), role, invited_by: me.id }, { onConflict: 'project_id,email' })); },
    async cancelInvite(id) { ok(await sb.from('invites').delete().eq('id', id)); },
    async comments(projectId) {
      const rows = ok(await sb.from('comments').select('*').eq('project_id', projectId).order('created_at')) as Comment[];
      const e = await emails(rows.map((r) => r.author));
      return rows.map((r) => ({ ...r, author_email: e.get(r.author) }));
    },
    async addComment(c) {
      const me = await meId();
      const r = ok(await sb.from('comments').insert({ ...c, author: me.id }).select('*').single()) as Comment;
      return { ...r, author_email: me.email };
    },
    async resolveComment(id, resolved) { ok(await sb.from('comments').update({ resolved_at: resolved ? new Date().toISOString() : null }).eq('id', id)); },
    async deleteComment(id) { ok(await sb.from('comments').delete().eq('id', id)); },
    async reports(projectId) {
      const rows = ok(await sb.from('reports').select('id,project_id,token,title,spec,updated_at,revoked').eq('project_id', projectId).order('created_at')) as ReportRow[];
      if (!rows.length) return rows;
      const stats = ok(await sb.from('report_stats').select('report_id,views,last_viewed_at').in('report_id', rows.map((r) => r.id))) as { report_id: string; views: number; last_viewed_at: string | null }[];
      return rows.map((r) => { const s = stats.find((x) => x.report_id === r.id); return { ...r, views: s?.views ?? 0, last_viewed_at: s?.last_viewed_at ?? null }; });
    },
    async publishReport({ id, ...r }) {
      const me = await meId();
      const q = id ? sb.from('reports').update({ title: r.title, spec: r.spec, html: r.html, revoked: false }).eq('id', id) : sb.from('reports').insert({ ...r, created_by: me.id });
      return ok(await q.select('id,project_id,token,title,spec,updated_at,revoked').single()) as ReportRow;
    },
    async revokeReport(id) { ok(await sb.from('reports').update({ revoked: true }).eq('id', id)); },
    async openReport(token) { const rows = ok(await sb.rpc('cs_open_report', { t: token })) as { title: string; html: string; updated_at: string }[]; return rows[0] ?? null; },
    alerts: {
      async ready() { try { const { data, error } = await sb.functions.invoke('monitor-alert', { body: { ping: true } }); return !error && !!(data as { ready?: boolean })?.ready; } catch { return false; } },
      async send(a) {
        const { data, error } = await sb.functions.invoke('monitor-alert', { body: a });
        if (error) { const res = (error as { context?: Response }).context; const body = res && typeof res.json === 'function' ? await res.json().catch(() => null) as { error?: string } | null : null; throw new Error(body?.error ?? error.message); }
        return String((data as { to?: string }).to ?? '');
      },
    },
    hosted: {
      async start(url, sizes, options) {
        const { data, error } = await sb.functions.invoke('capture-start', { body: { url, sizes, options } });
        if (error) {
          // The function answers with { error } and a status; show its words, not the client's generic message.
          const res = (error as { context?: Response }).context;
          const body = res && typeof res.json === 'function' ? await res.json().catch(() => null) as { error?: string } | null : null;
          throw new Error(body?.error ?? (/Failed to send|fetch/i.test(error.message) ? 'Hosted capture isn’t available on this cloud project yet.' : error.message));
        }
        return String((data as { id: string }).id);
      },
      async job(id) { return ok(await sb.from('capture_jobs').select('id,status,progress,error,result_path,run_url,created_at,started_at,finished_at').eq('id', id).maybeSingle()) as HostedJob | null; },
      async result(path) { const blob = ok(await sb.storage.from('captures').download(path)) as Blob; return new Uint8Array(await blob.arrayBuffer()); },
      async discard(path) { ok(await sb.storage.from('captures').remove([path])); },
    },
  };
}
