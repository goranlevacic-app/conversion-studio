// Ask the project: a side panel that answers from the project's own evidence, with every claim cited
// and checked. AI-written text is always labelled as such.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Btn, Select, Text, cx } from '../ui';
import { useActiveProject } from '../../project/store';
import { ask, readAnswers, removeAnswer, setFeedback, precision, ANSWERS_EVENT, type AnswerRecord } from '../../ai/assistant';
import { projectEvidence, KIND_LABEL, type EvidenceItem } from '../../ai/evidence';
import { currentEngine, readAiSettings, saveAiSettings, apiKey, setApiKey, webgpuStatus, listModels, localLoaded, loadLocal, LOCAL_MODELS, PROVIDERS, type AiSettings } from '../../ai/engines';
import { openSource } from '../decisions/shared';
import { openDecision } from '../decisions/DecideButton';
import { navigate } from '../shell/Nav';
import { requestAuditOpen } from '../../audit/pages';
import { writeRoute } from '../../lib/route';
import type { CheckedSentence } from '../../ai/check';

export function openEvidence(e: EvidenceItem) {
  if (e.kind === 'F' && e.finding) openSource(e.finding);
  else if (e.kind === 'D') openDecision(e.ref);
  else if (e.kind === 'P' || e.kind === 'M') { if (e.kind === 'P') requestAuditOpen(e.ref); navigate('audit'); }
  else if (e.kind === 'X' || e.kind === 'T') { writeRoute({ mode: 'decisions', params: { tab: e.kind === 'X' ? 'experiments' : 'data' } }, true); navigate('decisions'); }
  else if (e.kind === 'N') { writeRoute({ mode: 'flows', id: e.ref, params: {} }, true); navigate('flows'); }
}

const SUGGESTED = ['What should we fix first, and why?', 'Why could checkout be weak on mobile?', 'Which decisions are still waiting for evidence?', 'What changed since the last monitor run?', 'Which pages get the most traffic and what is wrong with them?'];

export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const project = useActiveProject();
  const titleId = useId();
  const [settings, setSettings] = useState<AiSettings>(readAiSettings);
  const [setup, setSetup] = useState(() => !readAiSettings().acceptedWarning && readAiSettings().engine === 'remote' ? true : false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false), [stream, setStream] = useState(''), [err, setErr] = useState(''), [progress, setProgress] = useState<{ p: number; text: string } | null>(null);
  const [answers, setAnswers] = useState<AnswerRecord[]>(() => readAnswers().filter((a) => a.projectId === project.id));
  const [items, setItems] = useState<EvidenceItem[] | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => { const on = () => setAnswers(readAnswers().filter((a) => a.projectId === project.id)); window.addEventListener(ANSWERS_EVENT, on); on(); return () => window.removeEventListener(ANSWERS_EVENT, on); }, [project.id]);
  useEffect(() => { let stop = false; setItems(null); void projectEvidence(project.id).then((x) => { if (!stop) setItems(x); }, () => setItems([])); return () => { stop = true; }; }, [project.id]);
  useEffect(() => { panel.current?.focus(); }, []);
  const ready = settings.engine === 'local' || (!!settings.model && (PROVIDERS.find((p) => p.id === settings.provider)?.local || !!apiKey()) && (!PROVIDERS.find((p) => p.id === settings.provider)?.warning || settings.acceptedWarning === settings.provider));
  const go = async (question = q) => {
    if (!question.trim() || busy) return;
    setBusy(true); setErr(''); setStream(''); ctl.current = new AbortController();
    try {
      const engine = currentEngine((p, text) => setProgress({ p, text }));
      await ask(engine, project.id, question, { items: items ?? undefined, onToken: (t) => { setProgress(null); setStream((s) => s + t); }, signal: ctl.current.signal });
      setQ('');
    } catch (e) { if ((e as Error).name !== 'AbortError') setErr((e as Error).message); }
    finally { setBusy(false); setStream(''); setProgress(null); }
  };
  const stats = precision(answers);
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex h-full w-full max-w-xl flex-col bg-card shadow-lg focus:outline-none">
        <header className="flex flex-none items-center gap-2 border-b border-border px-4 py-3">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-base font-semibold">Ask the project <span className="font-normal text-muted-foreground">· {project.name}</span></h2>
          <Btn size="xs" variant={setup ? 'primary' : 'ghost'} onClick={() => setSetup(!setup)}>{setup ? 'Done' : 'Model'}</Btn>
          <button type="button" aria-label="Close" onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-hover"><svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.6" /></svg></button>
        </header>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 text-sm">
          {setup ? <Setup settings={settings} onChange={(s) => { setSettings(s); saveAiSettings(s); }} /> : (
            <>
              <p className="rounded-md bg-card-2 p-2 text-xs text-subtle-foreground">Answers come only from this project’s findings, pages, decisions, experiments, data and monitors. Every claim must cite one; the app checks the citations and hides what isn’t supported. It doesn’t create findings. {settings.engine === 'local' ? 'The model runs in this browser; nothing leaves your device.' : <>Sent to <strong>{PROVIDERS.find((p) => p.id === settings.provider)?.label}</strong>: the question and the evidence picked for it.</>}</p>
              {!ready && <p className="rounded-md bg-warning-50 p-2 text-warning-text border border-warning-200">Finish setting up the model first. <button type="button" className="font-medium underline" onClick={() => setSetup(true)}>Model settings</button></p>}
              <form onSubmit={(e) => { e.preventDefault(); void go(); }} className="space-y-2">
                <label className="block"><span className="sr-only">Question</span><textarea value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void go(); } }} rows={2} placeholder="e.g. Why is checkout weak on mobile?" className="w-full rounded-md border border-border bg-card p-2 text-sm" /></label>
                <div className="flex flex-wrap items-center gap-2">
                  <Btn type="submit" variant="primary" disabled={busy || !q.trim() || !ready}>{busy ? 'Answering…' : 'Ask'}</Btn>
                  {busy && <Btn variant="ghost" onClick={() => ctl.current?.abort()}>Stop</Btn>}
                  <span className="text-xs text-muted-foreground">{items ? `${items.length} pieces of evidence in this project` : 'Gathering evidence…'}</span>
                </div>
                {!answers.length && !busy && <div className="flex flex-wrap gap-1.5">{SUGGESTED.map((s) => <button key={s} type="button" disabled={!ready} onClick={() => { setQ(s); void go(s); }} className="rounded-full border border-border px-2.5 py-1 text-xs text-subtle-foreground hover:bg-hover disabled:opacity-50">{s}</button>)}</div>}
              </form>
              {progress && <div role="status" className="space-y-1"><p className="text-subtle-foreground">{progress.text || 'Loading the model…'}</p><div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-accent-500" style={{ width: `${Math.round(progress.p * 100)}%` }} /></div></div>}
              {busy && stream && <div aria-live="polite" className="rounded-md border border-dashed border-border-strong p-2 text-subtle-foreground"><p className="mb-1 text-xs font-medium text-muted-foreground">Writing… (checked when finished)</p><p className="whitespace-pre-wrap">{stream}</p></div>}
              {err && <p role="alert" className="rounded-md bg-danger-50 p-2 text-destructive-text border border-danger-200">{err}</p>}
              <ul className="space-y-3">{answers.map((a) => <Answer key={a.id} a={a} />)}</ul>
              {answers.length > 0 && (
                <p className="border-t border-border pt-2 text-xs text-muted-foreground">
                  Citation check on this project: {stats.passed} of {stats.claims} claims cited evidence that contains them{stats.rejected ? `; ${stats.rejected} answer${stats.rejected === 1 ? ' was' : 's were'} withheld` : ''}.{' '}
                  {stats.reviewed ? `You confirmed ${stats.confirmed} of ${stats.reviewed} citations you reviewed (${Math.round(stats.reviewedPrecision! * 100)}%).` : 'Mark citations as right or wrong to measure precision.'}
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const STATUS_TEXT: Record<CheckedSentence['status'], string> = { supported: '', meta: '', uncited: 'No citation, so not shown as fact.', 'wrong-id': '', number: '' };

function Answer({ a }: { a: AnswerRecord }) {
  const byId = new Map(a.evidence.map((e) => [e.id, e]));
  const [showEvidence, setShowEvidence] = useState(a.check.verdict === 'rejected');
  const fb = (i: number) => a.feedback.find((f) => f.sentence === i)?.ok;
  return (
    <li className="space-y-2 rounded-lg border border-border p-3">
      <p className="font-medium text-foreground">{a.question}</p>
      <p className="text-2xs text-muted-foreground">AI-written · {a.model}{a.remote ? ' (sent to the provider)' : ' (in this browser)'} · {new Date(a.at).toLocaleString()}</p>
      {a.check.verdict === 'rejected' ? (
        <p className="rounded-md bg-warning-50 p-2 text-warning-text border border-warning-200">The model’s answer wasn’t supported by the evidence ({a.check.supported} of {a.check.claims} claims cited it correctly), so it isn’t shown. The evidence it was given is below.</p>
      ) : (
        <>
          {a.check.verdict === 'partial' && <p className="rounded-md bg-warning-50 p-1.5 text-xs text-warning-text border border-warning-200">{a.check.claims - a.check.supported} sentence{a.check.claims - a.check.supported === 1 ? '' : 's'} without valid support {a.check.claims - a.check.supported === 1 ? 'is' : 'are'} greyed out.</p>}
          <div className="space-y-1">{a.check.sentences.map((s, i) => (
            <p key={i} className={cx('leading-relaxed', s.status !== 'supported' && s.status !== 'meta' && 'text-muted-foreground line-through decoration-ink-300')} title={s.detail ?? STATUS_TEXT[s.status] ?? undefined}>
              {renderCites(s.text, byId)}
              {s.status === 'supported' && (
                <span className="ml-1 inline-flex gap-0.5 align-middle" role="group" aria-label="Does the citation support this sentence?">
                  <FbBtn on={fb(i) === true} label="Citation supports this" onClick={() => setFeedback(a.id, i, fb(i) === true ? null : true)}>✓</FbBtn>
                  <FbBtn on={fb(i) === false} label="Citation doesn’t support this" onClick={() => setFeedback(a.id, i, fb(i) === false ? null : false)}>✗</FbBtn>
                </span>
              )}
              {s.status !== 'supported' && s.status !== 'meta' && <span className="sr-only"> (not supported: {s.detail ?? STATUS_TEXT[s.status]})</span>}
            </p>
          ))}</div>
        </>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" aria-expanded={showEvidence} className="text-primary-text underline" onClick={() => setShowEvidence(!showEvidence)}>{showEvidence ? 'Hide' : 'Show'} the {a.evidence.length} pieces of evidence given</button>
        <button type="button" className="text-muted-foreground underline" onClick={() => removeAnswer(a.id)}>Remove</button>
      </div>
      {showEvidence && <ul className="space-y-1 rounded-md bg-card-2 p-2 text-xs">{a.evidence.map((e) => <li key={e.id}><button type="button" className="font-semibold text-primary-text underline" onClick={() => openEvidence(e)}>[{e.id}]</button> <span className="text-muted-foreground">{KIND_LABEL[e.kind]}:</span> {e.text}</li>)}</ul>}
    </li>
  );
}

const FbBtn = ({ on, label, onClick, children }: { on: boolean; label: string; onClick: () => void; children: ReactNode }) => (
  <button type="button" aria-label={label} aria-pressed={on} title={label} onClick={onClick} className={cx('h-5 w-5 rounded text-2xs leading-none', on ? 'bg-primary text-white' : 'text-muted-foreground hover:bg-hover')}>{children}</button>
);

function renderCites(text: string, byId: Map<string, EvidenceItem>): ReactNode[] {
  const out: ReactNode[] = []; let last = 0;
  for (const m of text.matchAll(/\[([A-Z]\d{1,3}(?:\s*,\s*[A-Z]\d{1,3})*)\]/g)) {
    out.push(text.slice(last, m.index));
    for (const id of m[1].split(/\s*,\s*/)) {
      const e = byId.get(id);
      out.push(e ? <button key={`${m.index}-${id}`} type="button" title={e.text} onClick={() => openEvidence(e)} className="mx-0.5 rounded bg-accent-100 px-1 text-2xs font-semibold text-accent-800 hover:bg-accent-200">{id}</button> : <span key={`${m.index}-${id}`} className="mx-0.5 rounded bg-danger-100 px-1 text-2xs text-destructive-text">{id}?</span>);
    }
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out;
}

function Setup({ settings, onChange }: { settings: AiSettings; onChange: (s: AiSettings) => void }) {
  const [gpu, setGpu] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [key, setKey] = useState(apiKey()), [models, setModels] = useState<string[]>([]), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [dl, setDl] = useState<{ p: number; text: string } | null>(null);
  useEffect(() => { void webgpuStatus().then(setGpu); }, []);
  const provider = PROVIDERS.find((p) => p.id === settings.provider) ?? PROVIDERS[0];
  const set = (p: Partial<AiSettings>) => onChange({ ...settings, ...p });
  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label="Where answers come from" className="grid gap-2 sm:grid-cols-2">
        {(['local', 'remote'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={settings.engine === k} onClick={() => set({ engine: k })} className={cx('rounded-lg border p-2 text-left', settings.engine === k ? 'border-primary bg-primary-soft' : 'border-border hover:bg-hover')}>
            <span className="block font-semibold">{k === 'local' ? 'In this browser (free)' : 'Your own API key'}</span>
            <span className="block text-xs text-subtle-foreground">{k === 'local' ? 'Open-weight model on your GPU. Nothing leaves this device.' : 'Gemini, OpenAI, OpenRouter, Groq, or Ollama on this computer.'}</span>
          </button>
        ))}
      </div>
      {settings.engine === 'local' ? (
        <div className="space-y-2">
          {gpu && !gpu.ok && <p className="rounded-md bg-warning-50 p-2 text-warning-text border border-warning-200">{gpu.reason} Use your own API key instead, or Ollama on this computer.</p>}
          <Select label="Model" value={settings.localModel} onChange={(v) => set({ localModel: v })} options={LOCAL_MODELS.map((m) => ({ value: m.id, label: `${m.label} · ${m.size}` }))} />
          <p className="text-subtle-foreground">Downloaded once from Hugging Face and kept in the browser’s cache. Answers take a few seconds on a recent laptop; small models are good at explaining evidence, not at deep reasoning, which is why every claim is checked.</p>
          {localLoaded() === settings.localModel ? <p className="text-success-text">Loaded and ready.</p> : (
            <Btn variant="primary" disabled={!gpu?.ok || busy} onClick={() => { setBusy(true); setErr(''); loadLocal(settings.localModel, (p, text) => setDl({ p, text })).then(() => setDl({ p: 1, text: 'Ready.' }), (e) => setErr((e as Error).message)).finally(() => setBusy(false)); }}>{busy ? 'Loading…' : 'Download and load now'}</Btn>
          )}
          {dl && <div role="status" className="space-y-1"><p className="text-subtle-foreground">{dl.text}</p><div className="h-1.5 rounded bg-muted"><div className="h-1.5 rounded bg-accent-500" style={{ width: `${Math.round(dl.p * 100)}%` }} /></div></div>}
        </div>
      ) : (
        <div className="space-y-2">
          <Select label="Provider" value={settings.provider} onChange={(v) => { const p = PROVIDERS.find((x) => x.id === v)!; set({ provider: v, baseUrl: p.baseUrl || settings.baseUrl, model: '' }); setModels([]); }} options={PROVIDERS.map((p) => ({ value: p.id, label: p.label }))} />
          {(provider.id === 'custom' || provider.local) && <Text label="API address" value={settings.baseUrl} onChange={(v) => set({ baseUrl: v })} placeholder="https://…/v1" />}
          {provider.local && <p className="text-subtle-foreground">Ollama must allow this site: start it with <code>OLLAMA_ORIGINS={location.origin}</code>. Nothing leaves your computer.</p>}
          {!provider.local && (
            <>
              <label className="block text-xs font-medium text-subtle-foreground">API key{provider.keyUrl && <> · <a className="text-primary-text underline" href={provider.keyUrl} target="_blank" rel="noreferrer">get one</a></>}<input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => { setKey(e.target.value); setApiKey(e.target.value, settings.rememberKey); }} placeholder={provider.keyHint} className="mt-1 h-8 w-full rounded-md border border-border bg-card px-2 text-xs" /></label>
              <label className="flex items-center gap-1.5"><input type="checkbox" checked={settings.rememberKey} onChange={(e) => { set({ rememberKey: e.target.checked }); setApiKey(key, e.target.checked); }} />Remember the key in this browser (otherwise it’s forgotten when you reload). It’s never synced or backed up.</label>
            </>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[200px] flex-1">{models.length ? <Select label="Model" value={settings.model} onChange={(v) => set({ model: v })} options={[{ value: '', label: 'Choose…' }, ...models.map((m) => ({ value: m, label: m }))]} /> : <Text label="Model" value={settings.model} onChange={(v) => set({ model: v })} placeholder="Load the list, or type a model name" />}</div>
            <Btn disabled={busy} onClick={() => { setBusy(true); setErr(''); listModels(settings.baseUrl, provider.local ? '' : key).then(setModels, (e) => setErr((e as Error).message)).finally(() => setBusy(false)); }}>Load models</Btn>
          </div>
          {provider.warning && (
            <label className="flex items-start gap-1.5 rounded-md bg-warning-50 p-2 text-warning-text border border-warning-200"><input type="checkbox" className="mt-0.5" checked={settings.acceptedWarning === provider.id} onChange={(e) => set({ acceptedWarning: e.target.checked ? provider.id : undefined })} /><span>{provider.warning} I understand.</span></label>
          )}
        </div>
      )}
      {err && <p role="alert" className="rounded-md bg-danger-50 p-2 text-destructive-text border border-danger-200">{err}</p>}
    </div>
  );
}
