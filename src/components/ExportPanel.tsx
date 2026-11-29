import { useMemo, useState } from 'react';
import type { CTAConfig, Weights } from '../engine/types';
import { htmlDocument, cssFor, cssVariables, reactComponent, tailwindComponent, designTokens, svgPreview, configJSON, accessibilityReport, evaluationReport, abPlan, devSpec, fileName, type ExperimentPlan } from '../engine/export';
import { evaluate } from '../engine/scoring';
import { Btn, Icon, I, cx } from './ui';
import { loadBehaviorData } from '../lib/behaviorStore';
import { behaviorRationale } from '../behavior/report';

type Fmt = { id: string; label: string; ext: string; mime: string; make: () => string; group: 'Code' | 'Design' | 'Reports' };

const ALLOWED = ['gif', 'png', 'jpg', 'jpeg', 'webp', 'txt', 'json', 'md', 'csv', 'html', 'svg', 'pdf', 'zip'];

/**
 * Save a generated file. Inside a hosted Claude artifact, downloads go through the
 * platform's `downloads` capability (the viewer confirms); elsewhere, a plain blob link.
 * Extensions the host does not accept (e.g. .css, .tsx) are saved as .txt.
 */
export async function download(name: string, content: string | Blob, mime = 'text/plain'): Promise<string> {
  const ext = name.split('.').pop()!.toLowerCase();
  const host = (window as any).claude;
  if (host && typeof host.use === 'function') {
    const dl = await host.use('downloads').catch(() => null);
    if (!dl) return 'Downloads are not available here. Use Copy instead.';
    const filename = ALLOWED.includes(ext) ? name : `${name}.txt`;
    try { await dl.save({ filename, data: content }); return `Saved ${filename}`; }
    catch (e: any) { return e?.code === 'declined' ? 'Download cancelled' : `Download unavailable (${e?.code ?? 'error'}). Use Copy instead.`; }
  }
  const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : content;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return `Downloaded ${name}`;
}

async function svgToPng(svg: string, scale = 2): Promise<Blob> {
  const img = new Image();
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('SVG render failed')); img.src = url; });
  const canvas = document.createElement('canvas');
  canvas.width = img.width * scale; canvas.height = img.height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale); ctx.drawImage(img, 0, 0);
  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG encode failed'))), 'image/png'));
}

export function ExportPanel({ config, variants, weights, plan, projectId }: { config: CTAConfig; variants: CTAConfig[]; weights: Weights; plan: ExperimentPlan; projectId: string }) {
  const rationale = useMemo(() => { const b = loadBehaviorData(projectId); return behaviorRationale(config, b.sessions, b.overrides[config.id], b.weights); }, [config, projectId]);
  const formats: Fmt[] = useMemo(() => [
    { id: 'html', label: 'HTML + CSS (standalone)', ext: 'html', mime: 'text/html', make: () => htmlDocument(config), group: 'Code' },
    { id: 'css', label: 'CSS only', ext: 'css', mime: 'text/css', make: () => cssFor(config), group: 'Code' },
    { id: 'react', label: 'React component (TSX)', ext: 'tsx', mime: 'text/plain', make: () => reactComponent(config), group: 'Code' },
    { id: 'tailwind', label: 'Tailwind CSS markup', ext: 'tsx', mime: 'text/plain', make: () => tailwindComponent(config), group: 'Code' },
    { id: 'vars', label: 'CSS variables', ext: 'css', mime: 'text/css', make: () => cssVariables(config), group: 'Design' },
    { id: 'tokens', label: 'Design tokens (DTCG JSON)', ext: 'tokens.json', mime: 'application/json', make: () => designTokens(config), group: 'Design' },
    { id: 'svg', label: 'SVG preview', ext: 'svg', mime: 'image/svg+xml', make: () => svgPreview(config), group: 'Design' },
    { id: 'config', label: 'CTA configuration file', ext: 'cta.json', mime: 'application/json', make: () => configJSON(config), group: 'Design' },
    { id: 'spec', label: 'Developer implementation spec', ext: 'spec.md', mime: 'text/markdown', make: () => devSpec(config, rationale), group: 'Reports' },
    { id: 'rationale', label: 'Design rationale & behavioural findings', ext: 'rationale.md', mime: 'text/markdown', make: () => rationale, group: 'Reports' },
    { id: 'a11y', label: 'Accessibility report', ext: 'a11y.md', mime: 'text/markdown', make: () => accessibilityReport(config), group: 'Reports' },
    { id: 'eval', label: 'Evaluation report', ext: 'evaluation.md', mime: 'text/markdown', make: () => evaluationReport(config, evaluate(config, weights)), group: 'Reports' },
    { id: 'ab', label: 'A/B testing plan', ext: 'ab-plan.md', mime: 'text/markdown', make: () => abPlan(variants, plan), group: 'Reports' },
  ], [config, variants, weights, plan, rationale]);
  const [sel, setSel] = useState('html');
  const [msg, setMsg] = useState('');
  const f = formats.find((x) => x.id === sel)!;
  const content = useMemo(() => f.make(), [f]);
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(''), 3500); };

  return (
    <div className="grid gap-3 lg:grid-cols-[240px_1fr]">
      <nav aria-label="Export formats" className="space-y-3">
        {(['Code', 'Design', 'Reports'] as const).map((g) => (
          <div key={g}><p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">{g}</p>
            <ul className="space-y-0.5">{formats.filter((x) => x.group === g).map((x) => <li key={x.id}><button type="button" aria-current={sel === x.id} onClick={() => setSel(x.id)} className={cx('w-full rounded px-2 py-1 text-left text-[12px] focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500', sel === x.id ? 'bg-accent-50 font-medium text-accent-700' : 'text-ink-700 hover:bg-ink-100')}>{x.label}</button></li>)}
              {g === 'Design' && <li><button type="button" onClick={async () => { try { flash(await download(fileName(config, 'png'), await svgToPng(svgPreview(config)), 'image/png')); } catch (e) { flash(String(e)); } }} className="w-full rounded px-2 py-1 text-left text-[12px] text-ink-700 hover:bg-ink-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500">PNG preview (2×) ↓</button></li>}
            </ul></div>
        ))}
      </nav>
      <div className="min-w-0 rounded-lg border border-ink-200 bg-surface">
        <div className="flex flex-wrap items-center gap-2 border-b border-ink-100 px-3 py-2">
          <span className="text-[12px] font-semibold">{f.label}</span><span className="font-mono text-[11px] text-ink-400">{fileName(config, f.ext)}</span>
          <div className="ml-auto flex items-center gap-1.5">
            <span role="status" aria-live="polite" className="text-[11px] text-green-700">{msg}</span>
            <Btn size="xs" onClick={async () => { try { await navigator.clipboard.writeText(content); flash('Copied'); } catch { flash('Copy blocked by browser. Use Download.'); } }}><Icon d={I.copy} size={12} />Copy</Btn>
            <Btn size="xs" variant="primary" onClick={async () => flash(await download(fileName(config, f.ext), content, f.mime))}><Icon d={I.download} size={12} />Download</Btn>
          </div>
        </div>
        {f.id === 'svg' && <div className="border-b border-ink-100 p-4" dangerouslySetInnerHTML={{ __html: content }} />}
        <pre className="max-h-[62vh] overflow-auto p-3 font-mono text-[11px] leading-relaxed text-ink-800"><code>{content}</code></pre>
      </div>
    </div>
  );
}
