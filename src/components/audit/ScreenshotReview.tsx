// Screenshot review: for a screen that can't be captured. Measured: its colours and how empty or busy
// it is. Judged: a checklist answered by you, or by an AI model that reads images (your own key; the
// picture is sent to that provider, and the answers say which model gave them).
import { useEffect, useState } from 'react';
import { Btn, Modal, cx } from '../ui';
import { pixelFacts, parseAiVerdicts, screenReviewMarkdown, SCREEN_CHECKS, AI_PROMPT, type ScreenReview, type ScreenAnswer, type Verdict } from '../../audit/screenshot';
import { currentEngine } from '../../ai/engines';
import { inProject, stamp, activeProjectId } from '../../project/store';
import { persist } from '../../lib/persist';

const KEY = 'conversion-studio/screens/v1';
export const readScreens = (): ScreenReview[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeScreens = (l: ScreenReview[]) => { persist(KEY, JSON.stringify(l)); window.dispatchEvent(new Event('cs:screens')); };
export function useScreens(): ScreenReview[] {
  const [l, setL] = useState(() => readScreens().filter((x) => inProject(x)));
  useEffect(() => { const on = () => setL(readScreens().filter((x) => inProject(x))); window.addEventListener('cs:screens', on); return () => window.removeEventListener('cs:screens', on); }, []);
  return l;
}

/** The picture, scaled down to at most `max` px wide, as a canvas. */
async function scaled(file: Blob, max: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const s = Math.min(1, max / bmp.width), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * s)); c.height = Math.max(1, Math.round(bmp.height * s));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  return c;
}

const VERDICT: { v: Verdict; label: string }[] = [{ v: 'pass', label: 'Yes' }, { v: 'fail', label: 'No' }, { v: 'unsure', label: 'Not sure' }];

export function ScreenshotReview({ initial, onClose, flash }: { initial?: ScreenReview; onClose: () => void; flash: (m: string) => void }) {
  const [r, setR] = useState<ScreenReview | null>(initial ?? null);
  const [full, setFull] = useState<string | null>(null);
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false), [aiNote, setAiNote] = useState('');
  const engine = currentEngine();
  const load = async (file: File | undefined) => {
    if (!file) return; setErr('');
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) { setErr('Choose a PNG, JPEG or WebP picture.'); return; }
    try {
      const orig = await createImageBitmap(file), size = { width: orig.width, height: orig.height }; orig.close?.();
      const big = await scaled(file, 1200), d = big.getContext('2d')!.getImageData(0, 0, big.width, big.height);
      const thumb = (await scaled(file, 480)).toDataURL('image/jpeg', 0.72);
      setFull(big.toDataURL('image/jpeg', 0.85));
      setR(stamp({ id: Math.random().toString(36).slice(2, 10), name: file.name.replace(/\.[a-z]+$/i, ''), createdAt: new Date().toISOString(), thumb, facts: { ...pixelFacts(d.data, big.width, big.height), ...size }, answers: {} }, activeProjectId()));
    } catch (e) { setErr(`That picture couldn’t be read: ${(e as Error).message}`); }
  };
  const answer = (id: string, a: Partial<ScreenAnswer>) => setR((x) => { if (!x) return x; const prev: ScreenAnswer = x.answers[id] ?? { verdict: 'unsure', note: '', by: 'person' }; return { ...x, answers: { ...x.answers, [id]: { ...prev, ...a, by: a.verdict ? 'person' : prev.by } } }; });
  const askAi = async () => {
    if (!r) return; setBusy(true); setAiNote('');
    try {
      const url = full ?? r.thumb;
      const text = await engine.chat([{ role: 'user', content: [{ type: 'text', text: AI_PROMPT }, { type: 'image_url', image_url: { url } }] }], { maxTokens: 900 });
      const got = parseAiVerdicts(text, engine.label);
      if (!Object.keys(got).length) throw new Error('The model’s answer couldn’t be read as the checklist. Try another model that reads images.');
      setR({ ...r, answers: { ...r.answers, ...got } });
      setAiNote(`${Object.keys(got).length} of ${SCREEN_CHECKS.length} checks answered by ${engine.label}. Judged by AI: review each before relying on it.`);
    } catch (e) { setAiNote((e as Error).message); } finally { setBusy(false); }
  };
  const save = () => { if (!r) return; writeScreens([r, ...readScreens().filter((x) => x.id !== r.id)].slice(0, 30)); flash('Screenshot review saved'); onClose(); };
  const download = () => { if (!r) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([screenReviewMarkdown(r)], { type: 'text/markdown' })); a.download = `screenshot-review-${r.name.replace(/[^\w]+/g, '-').toLowerCase().slice(0, 40)}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); };
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  return (
    <Modal size="xl" title={r ? `Screenshot review: ${r.name}` : 'Review a screenshot'} onClose={onClose} footer={r ? <><Btn onClick={download}>Download Markdown</Btn><Btn variant="primary" onClick={save}>Save review</Btn></> : undefined}>
      {!r ? (
        <div className="space-y-2 text-sm">
          <p>For a screen you can’t capture: an app, a page behind a sign-in, a mock-up. A picture has no code, so only its colours and how empty or busy it is are measured. The rest is a checklist that you, or an AI model that reads images, answer. Text contrast, sizes, accessibility and speed need the page itself.</p>
          <label className="block font-medium">Screenshot (PNG, JPEG or WebP)<input type="file" accept="image/png,image/jpeg,image/webp" className="mt-1 block w-full text-sm" onChange={(e) => void load(e.target.files?.[0])} /></label>
          <p className="text-xs text-muted-foreground">The picture stays in this browser unless you ask an AI model with your own key.</p>
          {err && <p role="alert" className="text-destructive-text">{err}</p>}
        </div>
      ) : (
        <div className="grid gap-4 text-sm md:grid-cols-[minmax(0,240px)_1fr]">
          <div className="space-y-2">
            <img src={r.thumb} alt={`The screenshot “${r.name}”`} className="w-full rounded-md border border-border" />
            <section aria-label="Measured from the pixels" className="space-y-1 text-xs">
              <h3 className="text-sm font-semibold">Measured <span className="font-normal text-muted-foreground">from the pixels</span></h3>
              <p>{r.facts.width}×{r.facts.height}px. Background {pct(r.facts.empty)} of the screen; {pct(r.facts.busy)} on strong edges; {r.facts.saturated} saturated colour{r.facts.saturated === 1 ? '' : 's'}{r.facts.saturated > 5 ? ' (busy: more than 5)' : ''}.</p>
              <ul className="flex flex-wrap gap-1">{r.facts.palette.slice(0, 10).map((p) => <li key={p.hex} className="flex items-center gap-1 rounded border border-border px-1"><span aria-hidden className="h-3 w-3 rounded-sm" style={{ background: p.hex }} /><span className="font-mono">{p.hex}</span> {pct(p.share)}</li>)}</ul>
            </section>
          </div>
          <section aria-label="Judged checks" className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold">Judged <span className="font-normal text-muted-foreground">{Object.keys(r.answers).length} of {SCREEN_CHECKS.length} answered</span></h3>
              {engine.vision ? <Btn size="xs" className="ml-auto" disabled={busy} onClick={() => void askAi()} title={`Sends the picture to ${engine.label}`}>{busy ? 'Asking…' : `Ask ${engine.label.split(' · ')[0]}`}</Btn>
                : <span className="ml-auto text-2xs text-muted-foreground">To have an AI answer, set up a model that reads images with your own key (Ask → settings). The in-browser models can’t read pictures.</span>}
            </div>
            {engine.vision && <p className="text-2xs text-muted-foreground">Asking sends the screenshot to {engine.label}. Answers are labelled with the model.</p>}
            {aiNote && <p role="status" className="text-xs text-subtle-foreground">{aiNote}</p>}
            <ol className="space-y-2">{SCREEN_CHECKS.map((c) => { const a = r.answers[c.id]; return (
              <li key={c.id} className="rounded-md border border-border p-2">
                <p className="font-medium text-foreground">{c.question}</p>
                <p className="text-xs text-muted-foreground">{c.how}</p>
                <div role="radiogroup" aria-label={c.question} className="mt-1 flex flex-wrap items-center gap-1">
                  {VERDICT.map((x) => <button key={x.v} type="button" role="radio" aria-checked={a?.verdict === x.v} onClick={() => answer(c.id, { verdict: x.v })} className={cx('min-h-7 rounded-md border px-2 text-xs font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', a?.verdict === x.v ? 'border-primary bg-primary-soft text-foreground' : 'border-border text-subtle-foreground hover:bg-hover')}>{x.label}</button>)}
                  {a && <span className="text-2xs text-muted-foreground">Judged by {a.by === 'person' ? 'you' : a.by}</span>}
                </div>
                {a && <input aria-label={`Note: ${c.question}`} value={a.note} onChange={(e) => answer(c.id, { note: e.target.value.slice(0, 300) })} placeholder="Why (optional)" className="mt-1 h-7 w-full rounded-md border border-border bg-card px-2 text-xs" />}
              </li>); })}</ol>
          </section>
        </div>
      )}
    </Modal>
  );
}

export const removeScreen = (id: string) => writeScreens(readScreens().filter((x) => x.id !== id));
