// Share & sync: sign in, save the active project to the cloud, invite people, open shared projects.
import { useEffect, useState } from 'react';
import { Btn, Select, Text, cx } from '../ui';
import { useCloud, signInWithEmail, verifyCode, signOut, syncNow, startCloud } from '../../cloud/session';
import { cloudConfig, checkConfig, saveCloudConfig, clearCloudConfig, SETUP_GUIDE } from '../../cloud/config';
import { linkProject, unlinkProject, adoptProject, syncOf, localIdOf, cloudIdOf } from '../../cloud/sync';
import { useActiveProject, setActiveProject } from '../../project/store';
import type { CloudProject, Invite, Member, Role } from '../../cloud/remote';

const ROLE: Record<Role, string> = { owner: 'Owner', editor: 'Editor', viewer: 'Viewer' };
const ROLE_HELP: Record<Role, string> = { owner: 'Can change everything, invite and remove people, and delete the project.', editor: 'Can change the project’s pages, flows, designs, decisions and data, comment and publish reports.', viewer: 'Can see everything and comment. Changes they make stay on their device.' };
const ago = (iso?: string) => { if (!iso) return 'never'; const s = Math.round((Date.now() - Date.parse(iso)) / 1000); return s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(iso).toLocaleDateString(); };

export function SharePanel({ flash }: { flash: (m: string) => void }) {
  const c = useCloud();
  useEffect(() => { void startCloud(); }, []);
  if (c.status === 'off') return <NotConfigured flash={flash} />;
  if (c.status === 'loading') return <p role="status" className="text-sm text-subtle-foreground">Connecting…</p>;
  if (c.status === 'signed-out' || !c.me || !c.remote) return <SignIn flash={flash} error={c.error} />;
  return <SignedIn flash={flash} />;
}

function NotConfigured({ flash }: { flash: (m: string) => void }) {
  const [url, setUrl] = useState(''), [key, setKey] = useState(''), [err, setErr] = useState('');
  return (
    <div className="space-y-3 text-sm">
      <p>Sharing a project with your team needs a cloud project. This copy of Conversion Studio isn’t connected to one yet.</p>
      <p className="text-subtle-foreground">Everything works without it: projects stay in this browser. With it, a project’s pages (as summaries), flows, designs, decisions, experiments and data are shared with the people you invite, with comments and report links. Full screenshots never leave this browser.</p>
      <details className="rounded-md border border-border p-2">
        <summary className="cursor-pointer font-medium">Use your own Supabase project</summary>
        <div className="mt-2 space-y-2">
          <p className="text-subtle-foreground">Create a free project at supabase.com, run the setup script, then paste its URL and anon (publishable) key. <a className="text-primary-text underline" href={SETUP_GUIDE} target="_blank" rel="noreferrer">Setup guide</a></p>
          <Text label="Project URL" value={url} onChange={setUrl} placeholder="https://abcd.supabase.co" />
          <Text label="Anon or publishable key" value={key} onChange={setKey} placeholder="eyJ… or sb_publishable_…" />
          {err && <p role="alert" className="text-destructive-text">{err}</p>}
          <Btn variant="primary" onClick={() => { const e = checkConfig(url, key); if (e) { setErr(e); return; } saveCloudConfig(url, key); void startCloud(); flash('Connected to your Supabase project'); }}>Connect</Btn>
        </div>
      </details>
    </div>
  );
}

/** What an account is, what it costs and where data goes: shown wherever the app asks people to sign in. */
export function SignInNote({ className }: { className?: string }) {
  return <p className={className ?? 'text-xs text-muted-foreground'}>An account is free and needs only your email. It adds team sharing and hosted capture. Your projects stay in this browser unless you share one: then it is stored in the cloud for the people you invite. <a className="underline" href="privacy.html" target="_blank" rel="noopener">Privacy</a></p>;
}

function SignIn({ flash, error }: { flash: (m: string) => void; error: string | null }) {
  const [email, setEmail] = useState(''), [sent, setSent] = useState(false), [code, setCode] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(error ?? '');
  const send = async () => { setBusy(true); setErr(''); try { await signInWithEmail(email); setSent(true); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  const verify = async () => { setBusy(true); setErr(''); try { await verifyCode(email, code); flash('Signed in'); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="space-y-3 text-sm">
      <p>Sign in with your email to share projects. No password: you get a sign-in link{sent ? '' : ' and a code'}.</p>
      <SignInNote />
      <Text label="Email" value={email} onChange={setEmail} placeholder="you@company.com" autoFocus />
      {!sent ? <Btn variant="primary" disabled={busy || !/^\S+@\S+\.\S+$/.test(email)} onClick={() => void send()}>{busy ? 'Sending…' : 'Email me a sign-in link'}</Btn> : (
        <div className="space-y-2 rounded-md bg-card-2 p-2">
          <p>Check your email. Open the link in this browser, or type the code from the email here.</p>
          <div className="flex items-end gap-2"><div className="w-40"><Text label="Code" value={code} onChange={(v) => setCode(v.replace(/\D/g, '').slice(0, 10))} placeholder="123456" /></div><Btn variant="primary" disabled={busy || code.length < 6} onClick={() => void verify()}>Sign in</Btn></div>
          <button type="button" className="text-primary-text underline" onClick={() => setSent(false)}>Use another email or send again</button>
        </div>
      )}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
      {cloudConfig()?.source === 'custom' && <button type="button" className="text-xs text-muted-foreground underline" onClick={() => { clearCloudConfig(); void startCloud(); }}>Disconnect from your own Supabase project</button>}
    </div>
  );
}

function SignedIn({ flash }: { flash: (m: string) => void }) {
  const c = useCloud();
  const project = useActiveProject();
  const link = syncOf(project.id);
  const remote = c.remote!;
  const [cloudProjects, setCloudProjects] = useState<CloudProject[] | null>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const refresh = () => remote.listProjects().then(setCloudProjects, (e) => setErr((e as Error).message));
  useEffect(() => { void refresh(); }, [c.me?.id, project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const share = async () => {
    setBusy(true); setErr('');
    try { const p = await remote.createProject(project.name, project.goal); linkProject(project.id, p.id, 'owner'); const r = await syncNow(project.id); flash(`“${project.name}” is saved to the cloud${r ? ` (${r.sent} item${r.sent === 1 ? '' : 's'})` : ''}`); void refresh(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const mine = cloudProjects?.find((p) => p.id === link?.cloudId);
  const elsewhere = (cloudProjects ?? []).filter((p) => !localIdOf(p.id));
  return (
    <div className="space-y-4 text-sm">
      <p className="flex flex-wrap items-center gap-2">Signed in as <strong>{c.me!.email}</strong> <button type="button" className="text-primary-text underline" onClick={() => void signOut()}>Sign out</button></p>
      <section aria-labelledby="this-h" className="space-y-2 rounded-lg border border-border p-3">
        <h3 id="this-h" className="text-sm font-semibold">This project: {project.name}</h3>
        {!link ? (
          <>
            <p className="text-subtle-foreground">Only in this browser. Saving it to the cloud lets you invite people and comment, and keeps it in sync on your other devices. Pages are shared as summaries (scores, findings, a small preview); full captures stay here.</p>
            <Btn variant="primary" disabled={busy} onClick={() => void share()}>{busy ? 'Saving…' : 'Save to the cloud and share'}</Btn>
          </>
        ) : (
          <>
            <p className="text-subtle-foreground">
              {mine ? <>You are {ROLE[mine.role].toLowerCase()}. </> : cloudProjects ? <span className="text-warning-text">You no longer have access to this project in the cloud. </span> : null}
              Last synced {ago(link.lastSync)}{c.syncing ? ' · syncing…' : ''}. {c.last?.held ? `${c.last.held} change${c.last.held === 1 ? '' : 's'} made here can’t be sent because you can only view this project. ` : ''}
              {c.last?.conflicts ? `${c.last.conflicts} item${c.last.conflicts === 1 ? ' was' : 's were'} changed here and elsewhere; this browser’s version was kept. ` : ''}
            </p>
            {c.error && <p role="alert" className="text-destructive-text">Sync failed: {c.error}</p>}
            <div className="flex flex-wrap gap-2"><Btn size="xs" disabled={c.syncing} onClick={() => void syncNow(project.id).then((r) => r && flash(`Synced: ${r.received} received, ${r.sent} sent`))}>Sync now</Btn></div>
            {mine && <Members remote={remote} cloudId={mine.id} me={c.me!.id} role={mine.role} flash={flash} onGone={() => { unlinkProject(project.id); void refresh(); }} />}
            {!mine && cloudProjects && <Btn size="xs" onClick={() => { unlinkProject(project.id); flash('Stopped syncing; the project stays in this browser'); }}>Stop syncing this project</Btn>}
          </>
        )}
        {err && <p role="alert" className="text-destructive-text">{err}</p>}
      </section>
      {elsewhere.length > 0 && (
        <section aria-labelledby="else-h" className="space-y-1.5">
          <h3 id="else-h" className="text-sm font-semibold">Shared with you, not on this device yet</h3>
          <ul className="space-y-1">{elsewhere.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-md border border-border px-2 py-1.5"><span><strong>{p.name}</strong> <span className="text-muted-foreground">· {ROLE[p.role]}</span></span><Btn size="xs" onClick={async () => { const id = adoptProject(p); setActiveProject(id); const r = await syncNow(id); flash(`Opened “${p.name}”${r ? `: ${r.received} item${r.received === 1 ? '' : 's'}` : ''}`); void refresh(); }}>Open here</Btn></li>
          ))}</ul>
        </section>
      )}
    </div>
  );
}

function Members({ remote, cloudId, me, role, flash, onGone }: { remote: NonNullable<ReturnType<typeof useCloud>['remote']>; cloudId: string; me: string; role: Role; flash: (m: string) => void; onGone: () => void }) {
  const [members, setMembers] = useState<Member[]>([]), [invites, setInvites] = useState<Invite[]>([]);
  const [email, setEmail] = useState(''), [newRole, setNewRole] = useState<Invite['role']>('editor'), [err, setErr] = useState('');
  const load = () => Promise.all([remote.members(cloudId), remote.invites(cloudId)]).then(([m, i]) => { setMembers(m); setInvites(i); }, (e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [cloudId]); // eslint-disable-line react-hooks/exhaustive-deps
  const act = async (fn: () => Promise<unknown>, done?: string) => { setErr(''); try { await fn(); if (done) flash(done); await load(); } catch (e) { setErr((e as Error).message); } };
  const owner = role === 'owner';
  const appUrl = location.origin + location.pathname;
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">People</h4>
      <ul className="divide-y divide-border rounded-md border border-border">{members.map((m) => (
        <li key={m.user_id} className="flex flex-wrap items-center gap-2 px-2 py-1.5">
          <span className="min-w-0 flex-1 truncate">{m.email}{m.user_id === me ? ' (you)' : ''}</span>
          {owner && m.user_id !== me ? (
            <>
              <select aria-label={`Role of ${m.email}`} value={m.role} onChange={(e) => void act(() => remote.setRole(cloudId, m.user_id, e.target.value as Role), 'Role changed')} className="h-7 rounded border border-border bg-card px-1 text-xs">{(['owner', 'editor', 'viewer'] as Role[]).map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select>
              <Btn size="xs" variant="ghost" onClick={() => void act(() => remote.removeMember(cloudId, m.user_id), `${m.email} removed`)}>Remove</Btn>
            </>
          ) : <span className="text-muted-foreground" title={ROLE_HELP[m.role]}>{ROLE[m.role]}</span>}
        </li>
      ))}
        {invites.map((i) => (
          <li key={i.id} className="flex flex-wrap items-center gap-2 px-2 py-1.5 text-subtle-foreground">
            <span className="min-w-0 flex-1 truncate">{i.email} · invited as {ROLE[i.role].toLowerCase()}</span>
            {owner && <Btn size="xs" variant="ghost" onClick={() => void act(() => remote.cancelInvite(i.id), 'Invite cancelled')}>Cancel</Btn>}
          </li>
        ))}
      </ul>
      {owner && (
        <div className="space-y-1.5">
          <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto] sm:items-end">
            <Text label="Invite by email" value={email} onChange={setEmail} placeholder="teammate@company.com" />
            <Select label="Role" value={newRole} onChange={setNewRole} options={[{ value: 'editor', label: 'Editor' }, { value: 'viewer', label: 'Viewer' }]} />
            <Btn variant="primary" disabled={!/^\S+@\S+\.\S+$/.test(email)} onClick={() => void act(async () => { await remote.invite(cloudId, email, newRole); try { await navigator.clipboard.writeText(`I've shared a Conversion Studio project with you. Open ${appUrl}, choose Share & sync in the project menu and sign in with ${email.trim()}.`); } catch { /* clipboard unavailable */ } setEmail(''); }, 'Invited. A message for them is on your clipboard.')}>Invite</Btn>
          </div>
          <p className="text-xs text-muted-foreground">{ROLE_HELP[newRole]} The app doesn’t send invitation emails: tell them to sign in at {appUrl} with that address, and the project appears.</p>
        </div>
      )}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
      <div className={cx('flex flex-wrap gap-2 border-t border-border pt-2')}>
        {owner
          ? <Btn size="xs" variant="danger" onClick={() => { if (window.confirm('Delete this project from the cloud for everyone? It stays in this browser.')) void act(async () => { await remote.deleteProject(cloudId); onGone(); }, 'Deleted from the cloud; still in this browser'); }}>Delete from the cloud</Btn>
          : <Btn size="xs" onClick={() => void act(async () => { await remote.removeMember(cloudId, me); onGone(); }, 'You left the project; it stays in this browser')}>Leave project</Btn>}
      </div>
    </div>
  );
}

/** For other modules: the cloud id of the active project if it is shared and someone is signed in. */
export const sharedId = (localId: string) => cloudIdOf(localId);
