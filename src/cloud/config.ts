// Where the cloud lives. A deployed copy is built with VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
// (public values: the anon key only allows what row-level security allows). Anyone can instead point
// their own copy at their own Supabase project in Share & sync → Use your own Supabase project.
export interface CloudConfig { url: string; anonKey: string; source: 'build' | 'custom' }
export const CLOUD_CONFIG_KEY = 'conversion-studio/cloud/config/v1';
export const SETUP_GUIDE = 'https://github.com/goranlevacic-app/conversion-studio/blob/main/supabase/README.md';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export function cloudConfig(): CloudConfig | null {
  try {
    const c = JSON.parse(localStorage.getItem(CLOUD_CONFIG_KEY) ?? 'null') as { url?: string; anonKey?: string } | null;
    if (c?.url && c.anonKey) return { url: c.url, anonKey: c.anonKey, source: 'custom' };
  } catch { /* ignore */ }
  return env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY ? { url: env.VITE_SUPABASE_URL, anonKey: env.VITE_SUPABASE_ANON_KEY, source: 'build' } : null;
}

/** Checks a project URL and key look right before saving them (does not contact the server). */
export function checkConfig(url: string, key: string): string | null {
  let u: URL;
  try { u = new URL(url.trim()); } catch { return 'Enter the project URL, e.g. https://abcd.supabase.co'; }
  if (u.protocol !== 'https:' && u.hostname !== 'localhost' && u.hostname !== '127.0.0.1') return 'The project URL must start with https://';
  const k = key.trim();
  // The anon key is a JWT (eyJ…) or a newer publishable key (sb_publishable_…). Never the service key.
  if (/^sb_secret_/.test(k)) return 'That is a secret key. Use the anon / publishable key: it is safe in a browser, the secret key is not.';
  if (/^eyJ/.test(k)) {
    try { const p = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); if (p.role === 'service_role') return 'That is the service-role key. Use the anon key: the service-role key bypasses all security rules.'; } catch { return 'That key doesn’t look complete.'; }
  } else if (!/^sb_publishable_/.test(k)) return 'Paste the anon or publishable key from Project Settings → API.';
  return null;
}

export function saveCloudConfig(url: string, anonKey: string) { localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ url: url.trim().replace(/\/+$/, ''), anonKey: anonKey.trim() })); }
export function clearCloudConfig() { localStorage.removeItem(CLOUD_CONFIG_KEY); }
