// Where answers come from.
//   In this browser (default): an open-weight model run by WebLLM on the device's GPU (WebGPU). Free,
//     no key, and the project never leaves the device. Downloaded once (about 1–2 GB) and cached.
//   Your own key: any OpenAI-compatible chat API (Gemini, OpenAI, OpenRouter, Groq) or a local server
//     (Ollama, LM Studio). Only the evidence picked for a question is sent.
import { persist } from '../lib/persist';

export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string | ContentPart[] }
export interface Engine {
  label: string;
  /** True when project evidence leaves this device. */
  remote: boolean;
  /** Can be sent pictures (OpenAI-compatible APIs; whether the chosen model reads them is up to the model). */
  vision?: boolean;
  chat(messages: ChatMessage[], o: { onToken?: (t: string) => void; signal?: AbortSignal; maxTokens?: number }): Promise<string>;
}

export const LOCAL_MODELS = [
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 1.5B (balanced)', size: 'about 1 GB download, 1.6 GB GPU memory' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', label: 'Llama 3.2 1B (fastest)', size: 'about 0.7 GB download, 0.9 GB GPU memory' },
  { id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC', label: 'Qwen 2.5 3B (best answers)', size: 'about 1.7 GB download, 2.5 GB GPU memory' },
] as const;

export interface Provider { id: string; label: string; baseUrl: string; keyHint: string; keyUrl?: string; warning?: string; local?: boolean }
export const PROVIDERS: Provider[] = [
  { id: 'gemini', label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey', warning: 'On Gemini’s free tier, Google uses what you send to improve its products. Only the evidence picked for each question is sent, but it describes your pages, decisions and data. Use a paid key, or the in-browser model, for anything confidential.' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyHint: 'sk-or-…', keyUrl: 'https://openrouter.ai/keys', warning: 'Some free models on OpenRouter log prompts for training. Check the model’s data policy before sending project evidence.' },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', keyHint: 'gsk_…', keyUrl: 'https://console.groq.com/keys' },
  { id: 'ollama', label: 'Ollama on this computer', baseUrl: 'http://localhost:11434/v1', keyHint: '(none)', local: true },
  { id: 'custom', label: 'Other OpenAI-compatible', baseUrl: '', keyHint: 'key' },
];

export interface AiSettings { engine: 'local' | 'remote'; localModel: string; provider: string; baseUrl: string; model: string; rememberKey: boolean; acceptedWarning?: string }
const SETTINGS_KEY = 'conversion-studio/ai/v1';
// The key is never synced or backed up (persist.ts keeps this prefix local).
const KEY_KEY = 'conversion-studio/cloud/ai-key';
const DEFAULTS: AiSettings = { engine: 'local', localModel: LOCAL_MODELS[0].id, provider: 'gemini', baseUrl: PROVIDERS[0].baseUrl, model: '', rememberKey: false };
export const readAiSettings = (): AiSettings => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') }; } catch { return DEFAULTS; } };
export const saveAiSettings = (s: AiSettings) => persist(SETTINGS_KEY, JSON.stringify(s));
let sessionKey = '';
export const apiKey = () => sessionKey || localStorage.getItem(KEY_KEY) || '';
export function setApiKey(k: string, remember: boolean) { sessionKey = k.trim(); if (remember && sessionKey) localStorage.setItem(KEY_KEY, sessionKey); else localStorage.removeItem(KEY_KEY); }

// ---------------------------------------------------------------- in the browser

export async function webgpuStatus(): Promise<{ ok: boolean; reason?: string }> {
  const gpu = (navigator as unknown as { gpu?: { requestAdapter(): Promise<unknown | null> } }).gpu;
  if (!gpu) return { ok: false, reason: 'This browser has no WebGPU (recent Chrome and Edge on desktop have it; Safari and Firefox may not).' };
  try { const a = await gpu.requestAdapter(); return a ? { ok: true } : { ok: false, reason: 'WebGPU is present but no graphics adapter is available.' }; }
  catch { return { ok: false, reason: 'WebGPU couldn’t start on this device.' }; }
}

type MLC = { chat: { completions: { create(r: unknown): Promise<AsyncIterable<{ choices: { delta?: { content?: string } }[] }>> } }; interruptGenerate(): void; unload(): Promise<void> };
let loaded: { id: string; engine: Promise<MLC> } | null = null;
export const localLoaded = () => loaded?.id ?? null;

/** Loads (downloading the first time) a local model. Progress is 0–1 with a status line. */
export function loadLocal(id: string, onProgress?: (p: number, text: string) => void): Promise<MLC> {
  if (loaded?.id === id) return loaded.engine;
  const prev = loaded; loaded = null;
  void prev?.engine.then((e) => e.unload()).catch(() => {});
  const engine = import('@mlc-ai/web-llm').then(({ CreateMLCEngine }) => CreateMLCEngine(id, { initProgressCallback: (r: { progress: number; text: string }) => onProgress?.(r.progress, r.text) }) as unknown as Promise<MLC>);
  loaded = { id, engine };
  engine.catch(() => { if (loaded?.engine === engine) loaded = null; });
  return engine;
}

export function localEngine(id: string, onProgress?: (p: number, text: string) => void): Engine {
  return {
    label: LOCAL_MODELS.find((m) => m.id === id)?.label ?? id, remote: false,
    async chat(messages, o) {
      const e = await loadLocal(id, onProgress);
      const stop = () => e.interruptGenerate();
      o.signal?.addEventListener('abort', stop);
      try {
        const stream = await e.chat.completions.create({ messages, stream: true, temperature: 0.2, max_tokens: o.maxTokens ?? 600 });
        let out = '';
        for await (const c of stream) { const t = c.choices[0]?.delta?.content ?? ''; if (t) { out += t; o.onToken?.(t); } }
        return out;
      } finally { o.signal?.removeEventListener('abort', stop); }
    },
  };
}

// ---------------------------------------------------------------- your own key

const base = (u: string) => u.trim().replace(/\/+$/, '');
export async function listModels(baseUrl: string, key: string): Promise<string[]> {
  const r = await fetch(`${base(baseUrl)}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {} });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Couldn’t list models (${r.status}): ${(j as { error?: { message?: string } }).error?.message ?? ''}`.trim());
  return ((j as { data?: { id: string }[] }).data ?? []).map((m) => m.id.replace(/^models\//, '')).sort();
}

export function remoteEngine(s: AiSettings, key: string): Engine {
  const provider = PROVIDERS.find((p) => p.id === s.provider);
  return {
    label: `${provider?.label ?? 'API'} · ${s.model}`, remote: !provider?.local, vision: true,
    async chat(messages, o) {
      if (!s.model) throw new Error('Choose a model in the assistant settings.');
      const r = await fetch(`${base(s.baseUrl)}/chat/completions`, {
        method: 'POST', signal: o.signal,
        headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model: s.model, messages, temperature: 0.2, max_tokens: o.maxTokens ?? 800, stream: true }),
      });
      if (!r.ok || !r.body) { const j = await r.json().catch(() => ({})); throw new Error(`${provider?.label ?? 'The API'} answered ${r.status}: ${((j as { error?: { message?: string } }).error?.message ?? '').slice(0, 200)}`); }
      const reader = r.body.getReader(); const dec = new TextDecoder();
      let buf = '', out = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line.startsWith('data:')) continue;
          const data = line.slice(5).trim();
          if (data === '[DONE]') return out;
          try { const t = JSON.parse(data).choices?.[0]?.delta?.content ?? ''; if (t) { out += t; o.onToken?.(t); } } catch { /* keep-alive or partial */ }
        }
      }
      return out;
    },
  };
}

let override: Engine | null = null;
/** Tests replace the model with a scripted one. */
export const setEngineOverride = (e: Engine | null) => { override = e; };
export function currentEngine(onProgress?: (p: number, text: string) => void): Engine {
  if (override) return override;
  const s = readAiSettings();
  return s.engine === 'local' ? localEngine(s.localModel, onProgress) : remoteEngine(s, apiKey());
}
