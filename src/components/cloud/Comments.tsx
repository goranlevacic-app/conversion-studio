// Comments on findings, decisions and other objects of a shared project.
import { useEffect, useState } from 'react';
import { Btn, cx } from '../ui';
import { useCloud } from '../../cloud/session';
import { cloudIdOf } from '../../cloud/sync';
import { useActiveProject } from '../../project/store';
import type { Comment, CommentTarget, Remote } from '../../cloud/remote';

const EVENT = 'cs:comments';
const cache = new Map<string, { at: number; list: Comment[] }>();
async function load(remote: Remote, cloudId: string, force = false) {
  const c = cache.get(cloudId);
  if (!force && c && Date.now() - c.at < 30_000) return c.list;
  const list = await remote.comments(cloudId);
  cache.set(cloudId, { at: Date.now(), list });
  window.dispatchEvent(new CustomEvent(EVENT, { detail: cloudId }));
  return list;
}

/** All comments of the active shared project, refreshed every 30 seconds while shown. */
export function useComments(): { list: Comment[]; cloudId: string | null; remote: Remote | null; reload: () => void; meId: string | null } {
  const { remote, me, status } = useCloud();
  const project = useActiveProject();
  const cloudId = status === 'signed-in' ? cloudIdOf(project.id) : null;
  const [list, setList] = useState<Comment[]>(() => (cloudId ? cache.get(cloudId)?.list ?? [] : []));
  useEffect(() => {
    if (!cloudId || !remote) { setList([]); return; }
    const on = (e: Event) => { if ((e as CustomEvent).detail === cloudId) setList(cache.get(cloudId)?.list ?? []); };
    window.addEventListener(EVENT, on);
    setList(cache.get(cloudId)?.list ?? []);
    void load(remote, cloudId).catch(() => {});
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(remote, cloudId).catch(() => {}); }, 30_000);
    return () => { window.removeEventListener(EVENT, on); clearInterval(t); };
  }, [cloudId, remote]);
  return { list, cloudId, remote, meId: me?.id ?? null, reload: () => { if (remote && cloudId) void load(remote, cloudId, true); } };
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function CommentCount({ kind, id }: { kind: CommentTarget; id: string }) {
  const { list, cloudId } = useComments();
  if (!cloudId) return null;
  const n = list.filter((c) => c.target_kind === kind && c.target_id === id && !c.resolved_at).length;
  return n ? <span className="rounded-full bg-accent-100 px-1.5 text-2xs font-medium text-accent-800" title={`${n} open comment${n === 1 ? '' : 's'}`}>{n} comment{n === 1 ? '' : 's'}</span> : null;
}

export function CommentThread({ kind, id, flash }: { kind: CommentTarget; id: string; flash?: (m: string) => void }) {
  const { list, cloudId, remote, reload, meId } = useComments();
  const [body, setBody] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), [showResolved, setShowResolved] = useState(false);
  if (!cloudId || !remote) return null;
  const mine = list.filter((c) => c.target_kind === kind && c.target_id === id);
  const open = mine.filter((c) => !c.resolved_at), done = mine.filter((c) => c.resolved_at);
  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); reload(); } catch (e) { setErr((e as Error).message); } };
  const post = async () => { setBusy(true); await act(async () => { await remote.addComment({ project_id: cloudId, target_kind: kind, target_id: id, body: body.trim() }); setBody(''); flash?.('Comment added'); }); setBusy(false); };
  return (
    <section aria-label="Comments" className="space-y-1.5 rounded-md border border-border bg-card-2 p-2 text-xs">
      <h4 className="font-semibold text-subtle-foreground">Comments{open.length ? ` (${open.length})` : ''}</h4>
      {[...open, ...(showResolved ? done : [])].map((c) => (
        <article key={c.id} className={cx('rounded bg-card p-1.5', c.resolved_at && 'opacity-60')}>
          <p className="text-2xs text-muted-foreground">{c.author_email ?? 'Someone'} · {when(c.created_at)}{c.resolved_at ? ' · resolved' : ''}</p>
          <p className="whitespace-pre-wrap text-foreground">{c.body}</p>
          <p className="mt-0.5 flex gap-2 text-2xs">
            <button type="button" className="text-primary-text underline" onClick={() => void act(() => remote.resolveComment(c.id, !c.resolved_at))}>{c.resolved_at ? 'Reopen' : 'Resolve'}</button>
            {c.author === meId && <button type="button" className="text-muted-foreground underline" onClick={() => void act(() => remote.deleteComment(c.id))}>Delete</button>}
          </p>
        </article>
      ))}
      {done.length > 0 && <button type="button" className="text-2xs text-muted-foreground underline" onClick={() => setShowResolved(!showResolved)}>{showResolved ? 'Hide' : 'Show'} {done.length} resolved</button>}
      <label className="block"><span className="sr-only">Add a comment</span><textarea value={body} onChange={(e) => setBody(e.target.value.slice(0, 4000))} rows={2} placeholder="Add a comment for the team…" className="w-full rounded-md border border-border bg-card p-1.5 text-xs" /></label>
      <div className="flex justify-end"><Btn size="xs" variant="primary" disabled={busy || !body.trim()} onClick={() => void post()}>Comment</Btn></div>
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
    </section>
  );
}
