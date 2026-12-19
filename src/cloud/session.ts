// Signed-in state and background sync of the active project.
import { useEffect, useState } from 'react';
import { cloudConfig, type CloudConfig } from './config';
import { supabase, supabaseRemote, type Me, type Remote } from './remote';
import { syncProject, syncOf, adoptProject, type SyncResult } from './sync';
import { activeProjectId, PROJECT_EVENT } from '../project/store';
import { LEDGER_EVENT } from '../decisions/store';

export const CLOUD_EVENT = 'cs:cloud';
export type CloudStatus = 'off' | 'loading' | 'signed-out' | 'signed-in';
/** `guest`: a temporary no-account session is open (for an instant review); everything else still treats this as signed out. */
export interface CloudState { status: CloudStatus; config: CloudConfig | null; me: Me | null; remote: Remote | null; syncing: boolean; last: SyncResult | null; error: string | null; guest?: boolean }

let state: CloudState = { status: cloudConfig() ? 'loading' : 'off', config: cloudConfig(), me: null, remote: null, syncing: false, last: null, error: null };
const set = (p: Partial<CloudState>) => { state = { ...state, ...p }; window.dispatchEvent(new CustomEvent(CLOUD_EVENT)); };
export const cloudState = () => state;

/** For tests and for the "use your own project" setting: replaces the remote. */
let manual = false;
export function setRemote(remote: Remote | null, me: Me | null) { manual = !!remote; set({ remote, me, guest: false, status: remote && me ? 'signed-in' : remote ? 'signed-out' : 'off', config: cloudConfig() }); }

let started = false;
/** Connects to the configured cloud (if any) and keeps the session state current. */
export async function startCloud() {
  if (manual) return;
  const c = cloudConfig();
  if (!c) { set({ status: 'off', config: null, me: null, remote: null }); return; }
  if (started && state.config?.url === c.url && state.config.anonKey === c.anonKey) return;
  started = true;
  set({ status: 'loading', config: c });
  try {
    const sb = await supabase()!;
    const remote = supabaseRemote(sb);
    const apply = async () => {
      const me = await remote.me().catch(() => null);
      // A guest session (instant review) is not an account: no sync, sharing or email, only hosted capture.
      if (me?.guest) { set({ remote, me: null, guest: true, status: 'signed-out', error: null }); return; }
      set({ remote, me, guest: false, status: me ? 'signed-in' : 'signed-out', error: null });
      if (me) await afterSignIn(remote);
    };
    sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT' || ev === 'USER_UPDATED') void apply(); });
    await apply();
  } catch (e) { set({ status: 'signed-out', error: (e as Error).message }); }
}

/** Joins projects this email was invited to and makes them available on this device. */
export async function afterSignIn(remote: Remote) {
  try {
    const joined = await remote.acceptInvites();
    if (joined.length) {
      const all = await remote.listProjects();
      for (const p of all.filter((x) => joined.includes(x.id))) adoptProject(p);
    }
  } catch (e) { set({ error: (e as Error).message }); }
}

export async function signInWithEmail(email: string) {
  const sb = await supabase();
  if (!sb) throw new Error('The cloud isn’t set up.');
  const redirect = location.origin + location.pathname;
  const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: redirect, shouldCreateUser: true } });
  if (error) throw new Error(error.message);
}
export async function verifyCode(email: string, code: string) {
  const sb = await supabase();
  if (!sb) throw new Error('The cloud isn’t set up.');
  const { error } = await sb.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
  if (error) throw new Error(error.message);
}
/**
 * Opens a temporary session without an account, so a hosted browser can capture one page for someone who
 * has neither the extension nor an account. The server limits guests (src: migration 0005): two sizes,
 * two reviews a day each, and a daily total for all guests. Fails with a plain message when this server
 * doesn't allow guests.
 */
export async function startGuest(): Promise<void> {
  if (state.guest || state.status === 'signed-in') return;
  const sb = await supabase();
  if (!sb) throw new Error('This copy of the app has no server for hosted capture.');
  const { error } = await sb.auth.signInAnonymously();
  if (error) throw new Error(/anonymous/i.test(error.message) ? 'Reviews without an account aren’t switched on for this server. Sign in, or use the Reader extension.' : error.message);
  const me = await supabaseRemote(sb).me().catch(() => null);
  set({ remote: supabaseRemote(sb), me: null, guest: !!me?.guest, status: 'signed-out', error: null });
}
export const hostedAvailable = (s: CloudState = state) => (s.status === 'signed-in' || !!s.guest) && !!s.remote?.hosted;

export async function signOut() { const sb = await supabase(); await sb?.auth.signOut(); set({ me: null, status: 'signed-out', last: null }); }

/** Syncs the active project if it is linked and someone is signed in. */
export async function syncNow(localId = activeProjectId()): Promise<SyncResult | null> {
  const { remote, me } = state;
  if (!remote || !me || !syncOf(localId)) return null;
  set({ syncing: true, error: null });
  try {
    const r = await syncProject(remote, localId); set({ syncing: false, last: r });
    const st = syncOf(localId);
    if (st && st.role !== 'viewer' && (r.sent || r.received)) void import('./reports').then((m) => m.refreshLiveReports(remote, st.cloudId)).catch(() => {});
    return r;
  }
  catch (e) { set({ syncing: false, error: (e as Error).message }); return null; }
}

let timer: ReturnType<typeof setInterval> | null = null, soon: ReturnType<typeof setTimeout> | null = null;
/** Background sync: every minute while the page is visible, on focus, and shortly after decisions change. */
export function startAutoSync() {
  if (timer) return;
  const later = (ms: number) => { if (soon) clearTimeout(soon); soon = setTimeout(() => void syncNow(), ms); };
  timer = setInterval(() => { if (document.visibilityState === 'visible') void syncNow(); }, 60_000);
  window.addEventListener('focus', () => later(500));
  window.addEventListener(LEDGER_EVENT, () => later(4000));
  window.addEventListener(PROJECT_EVENT, () => later(500));
  window.addEventListener(CLOUD_EVENT, () => { if (state.status === 'signed-in' && !state.last && !state.syncing) later(300); });
}

export function useCloud(): CloudState {
  const [s, setS] = useState(state);
  useEffect(() => { const on = () => setS(state); window.addEventListener(CLOUD_EVENT, on); window.addEventListener(PROJECT_EVENT, on); on(); return () => { window.removeEventListener(CLOUD_EVENT, on); window.removeEventListener(PROJECT_EVENT, on); }; }, []);
  return s;
}
