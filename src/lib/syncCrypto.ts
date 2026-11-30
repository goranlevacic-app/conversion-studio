// End-to-end encryption for cloud sync. Everything is encrypted in the browser before it leaves:
// the gist (and GitHub) only ever holds ciphertext. Web Crypto only, no libraries.
//   key  = PBKDF2-HMAC-SHA256(passphrase, 16-byte random salt, 600,000 iterations)  (OWASP 2023+ minimum)
//   data = AES-256-GCM(key, fresh 12-byte IV per upload)  (authenticated: tampering or a wrong key fails)
export const E2E_FORMAT = 'conversion-studio/sync-e2e';
export const ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 12;

export interface Envelope { format: typeof E2E_FORMAT; v: 2; kdf: { alg: 'PBKDF2-SHA256'; iter: number; salt: string }; enc: { alg: 'AES-256-GCM'; iv: string }; ct: string }
export interface KeyMaterial { key: string; salt: string; iter: number } // raw AES key (base64), kept only on this device

export class DecryptError extends Error {}

const subtle = () => {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('This browser can’t encrypt (Web Crypto is unavailable here). Use the app over https.');
  return s;
};
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rand = (n: number) => globalThis.crypto.getRandomValues(new Uint8Array(n));

/** Derives the sync key from a passphrase. Pass the gist's salt to join an existing sync; omit it to start a new one. */
export async function deriveKey(passphrase: string, salt?: string, iter = ITERATIONS): Promise<KeyMaterial> {
  const s = salt ? unb64(salt) : rand(16);
  const base = await subtle().importKey('raw', new TextEncoder().encode(passphrase.normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: s, iterations: iter }, base, 256);
  return { key: b64(new Uint8Array(bits)), salt: b64(s), iter };
}

const aes = (k: KeyMaterial, use: KeyUsage) => subtle().importKey('raw', unb64(k.key), 'AES-GCM', false, [use]);

export async function encrypt(k: KeyMaterial, plaintext: string): Promise<Envelope> {
  const iv = rand(12);
  const ct = await subtle().encrypt({ name: 'AES-GCM', iv }, await aes(k, 'encrypt'), new TextEncoder().encode(plaintext));
  return { format: E2E_FORMAT, v: 2, kdf: { alg: 'PBKDF2-SHA256', iter: k.iter, salt: k.salt }, enc: { alg: 'AES-256-GCM', iv: b64(iv) }, ct: b64(new Uint8Array(ct)) };
}

export async function decrypt(k: KeyMaterial, env: Envelope): Promise<string> {
  try {
    const pt = await subtle().decrypt({ name: 'AES-GCM', iv: unb64(env.enc.iv) }, await aes(k, 'decrypt'), unb64(env.ct));
    return new TextDecoder().decode(pt);
  } catch {
    throw new DecryptError('Couldn’t decrypt the cloud copy: the passphrase is wrong or was changed on another device.');
  }
}

export const isEnvelope = (x: unknown): x is Envelope => !!x && (x as Envelope).format === E2E_FORMAT && typeof (x as Envelope).ct === 'string';

/** A rough, honest strength hint (length and variety), not a guarantee. */
export function passphraseHint(p: string): { ok: boolean; text: string } {
  if (p.length < MIN_PASSPHRASE) return { ok: false, text: `At least ${MIN_PASSPHRASE} characters. Four or more random words work well.` };
  const words = p.trim().split(/\s+/).length;
  if (words >= 4 || p.length >= 20) return { ok: true, text: 'Good length.' };
  return { ok: true, text: 'OK. Longer is stronger: four or more random words are easy to type and hard to guess.' };
}
