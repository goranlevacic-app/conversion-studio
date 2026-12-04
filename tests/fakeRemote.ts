// An in-memory cloud with the same rules as supabase/migrations/0001_init.sql (membership, roles,
// invites, soft deletes, server clock), for testing sync and the sharing UI without a server.
import type { Remote, CloudProject, ItemRow, Member, Invite, Comment, ReportRow, Role, Me } from '../src/cloud/remote';

export class FakeServer {
  clock = Date.parse('2026-12-01T10:00:00Z');
  users = new Map<string, string>(); // id → email
  projects = new Map<string, Omit<CloudProject, 'role'>>();
  members: { project_id: string; user_id: string; role: Role }[] = [];
  invites: (Invite & { project_id: string })[] = [];
  items = new Map<string, ItemRow>();
  comments: Comment[] = [];
  reports: (ReportRow & { html: string })[] = [];
  n = 0;
  now() { this.clock += 1000; return new Date(this.clock).toISOString(); }
  id(p: string) { return `${p}-${++this.n}`; }
  user(email: string): Me { const id = this.id('u'); this.users.set(id, email); return { id, email }; }
  as(me: Me): Remote { return fakeRemote(this, me); }
}

export function fakeRemote(s: FakeServer, me: Me): Remote {
  const role = (p: string) => s.members.find((m) => m.project_id === p && m.user_id === me.id)?.role ?? null;
  const must = (ok: boolean, msg = 'new row violates row-level security policy') => { if (!ok) throw new Error(msg); };
  const edit = (p: string) => must(role(p) === 'owner' || role(p) === 'editor');
  return {
    async me() { return me; },
    async acceptInvites() {
      const mine = s.invites.filter((i) => i.email === me.email.toLowerCase());
      for (const i of mine) if (!role(i.project_id)) s.members.push({ project_id: i.project_id, user_id: me.id, role: i.role });
      s.invites = s.invites.filter((i) => !mine.includes(i));
      return mine.map((i) => i.project_id);
    },
    async listProjects() { return [...s.projects.values()].filter((p) => role(p.id)).map((p) => ({ ...p, role: role(p.id)! })); },
    async createProject(name, goal) { const p = { id: s.id('p'), name, goal: goal ?? null, owner: me.id, updated_at: s.now() }; s.projects.set(p.id, p); s.members.push({ project_id: p.id, user_id: me.id, role: 'owner' }); return { ...p, role: 'owner' }; },
    async updateProject(id, patch) { edit(id); const p = s.projects.get(id)!; s.projects.set(id, { ...p, ...patch, goal: patch.goal === undefined ? p.goal : patch.goal, updated_at: s.now() }); },
    async deleteProject(id) { must(role(id) === 'owner'); s.projects.delete(id); s.members = s.members.filter((m) => m.project_id !== id); for (const k of [...s.items.keys()]) if (k.startsWith(id + '|')) s.items.delete(k); },
    async pull(projectId, since) { if (!role(projectId)) return []; return [...s.items.values()].filter((r) => r.project_id === projectId && (!since || r.updated_at! > since)).sort((a, b) => a.updated_at!.localeCompare(b.updated_at!)).map((r) => structuredClone(r)); },
    async push(rows) {
      for (const r of rows) {
        edit(r.project_id);
        if (JSON.stringify(r.data).length > 300000) throw new Error('Item too large');
        s.items.set(`${r.project_id}|${r.kind}|${r.id}`, { ...structuredClone(r), updated_at: s.now(), updated_by: me.id });
      }
    },
    async members(projectId) { must(!!role(projectId)); return s.members.filter((m) => m.project_id === projectId).map((m): Member => ({ user_id: m.user_id, role: m.role, email: s.users.get(m.user_id) ?? '' })); },
    async setRole(projectId, userId, r) { must(role(projectId) === 'owner'); const m = s.members.find((x) => x.project_id === projectId && x.user_id === userId)!; if (m.role === 'owner' && r !== 'owner' && s.members.filter((x) => x.project_id === projectId && x.role === 'owner').length <= 1) throw new Error('A project needs at least one owner'); m.role = r; },
    async removeMember(projectId, userId) { must(role(projectId) === 'owner' || userId === me.id); const m = s.members.find((x) => x.project_id === projectId && x.user_id === userId); if (m?.role === 'owner' && s.members.filter((x) => x.project_id === projectId && x.role === 'owner').length <= 1) throw new Error('A project needs at least one owner'); s.members = s.members.filter((x) => x !== m); },
    async invites(projectId) { return s.invites.filter((i) => i.project_id === projectId && role(projectId)); },
    async invite(projectId, email, r) { must(role(projectId) === 'owner'); s.invites = s.invites.filter((i) => !(i.project_id === projectId && i.email === email.toLowerCase())); s.invites.push({ id: s.id('i'), project_id: projectId, email: email.toLowerCase(), role: r, created_at: s.now() }); },
    async cancelInvite(id) { s.invites = s.invites.filter((i) => i.id !== id); },
    async comments(projectId) { must(!!role(projectId)); return s.comments.filter((c) => c.project_id === projectId).map((c) => ({ ...c, author_email: s.users.get(c.author) })); },
    async addComment(c) { must(!!role(c.project_id)); const r: Comment = { ...c, id: s.id('c'), author: me.id, created_at: s.now(), edited_at: null, resolved_at: null }; s.comments.push(r); return { ...r, author_email: me.email }; },
    async resolveComment(id, resolved) { const c = s.comments.find((x) => x.id === id)!; must(c.author === me.id || role(c.project_id) === 'owner' || role(c.project_id) === 'editor'); c.resolved_at = resolved ? s.now() : null; },
    async deleteComment(id) { const c = s.comments.find((x) => x.id === id)!; must(c.author === me.id || role(c.project_id) === 'owner'); s.comments = s.comments.filter((x) => x !== c); },
    async reports(projectId) { return s.reports.filter((r) => r.project_id === projectId && role(projectId)).map(({ html: _h, ...r }) => r); },
    async publishReport({ id, ...r }) {
      edit(r.project_id);
      if (id) { const x = s.reports.find((y) => y.id === id)!; Object.assign(x, { title: r.title, spec: r.spec, html: r.html, revoked: false, updated_at: s.now() }); const { html: _h, ...rest } = x; return rest; }
      const x = { ...r, id: s.id('r'), token: 'tok' + s.n, updated_at: s.now(), revoked: false, views: 0, last_viewed_at: null };
      s.reports.push(x); const { html: _h, ...rest } = x; return rest;
    },
    async revokeReport(id) { const x = s.reports.find((y) => y.id === id)!; edit(x.project_id); x.revoked = true; },
    async openReport(token) { const x = s.reports.find((y) => y.token === token && !y.revoked); if (!x) return null; x.views = (x.views ?? 0) + 1; return { title: x.title, html: x.html, updated_at: x.updated_at }; },
  };
}
