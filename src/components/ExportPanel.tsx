import { useMemo, useState } from 'react';
import type { CTAConfig, Weights } from '../engine/types';
import { htmlDocument, cssFor, cssVariables, reactComponent, tailwindComponent, designTokens, svgPreview, configJSON, accessibilityReport, evaluationReport, abPlan, devSpec, fileName, type ExperimentPlan } from '../engine/export';
import { evaluate } from '../engine/scoring';
import { Btn, Icon, I, cx } from './ui';
import { loadBehaviorData } from '../lib/behaviorStore';
import { behaviorRationale } from '../behavior/report';

type Fmt = { id: string; label: string; ext: string; mime: string; make: () => string; group: 'Code' | 'Design' | 'Reports' };

export { download } from '../lib/download';
import { download } from '../lib/download';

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
          <div key={g}><p className="mb-1 text-xs font-semibold text-subtle-foreground">{g}</p>
            <ul className="space-y-0.5">{formats.filter((x) => x.group === g).map((x) => <li key={x.id}><button type="button" aria-current={sel === x.id} onClick={() => setSel(x.id)} className={cx('w-full rounded px-2 py-1 text-left text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-ring', sel === x.id ? 'bg-primary-soft font-medium text-primary-text' : 'text-subtle-foreground hover:bg-hover')}>{x.label}</button></li>)}
              {g === 'Design' && <li><button type="button" onClick={async () => { try { flash(await download(fileName(config, 'png'), await svgToPng(svgPreview(config)), 'image/png')); } catch (e) { flash(String(e)); } }} className="w-full rounded px-2 py-1 text-left text-xs text-subtle-foreground hover:bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-ring">PNG preview (2×) ↓</button></li>}
            </ul></div>
        ))}
      </nav>
      <div className="min-w-0 rounded-lg border border-border bg-card">
        <div className="flex flex-wrap items-center gap-2 border-b border-border px-3 py-2">
          <span className="text-xs font-semibold">{f.label}</span><span className="font-mono text-2xs text-muted-foreground">{fileName(config, f.ext)}</span>
          <div className="ml-auto flex items-center gap-1.5">
            <span role="status" aria-live="polite" className="text-2xs text-success-text">{msg}</span>
            <Btn size="xs" onClick={async () => { try { await navigator.clipboard.writeText(content); flash('Copied'); } catch { flash('Copy blocked by browser. Use Download.'); } }}><Icon d={I.copy} size={12} />Copy</Btn>
            <Btn size="xs" variant="primary" onClick={async () => flash(await download(fileName(config, f.ext), content, f.mime))}><Icon d={I.download} size={12} />Download</Btn>
          </div>
        </div>
        {f.id === 'svg' && <div className="border-b border-border p-4" dangerouslySetInnerHTML={{ __html: content }} />}
        <pre className="max-h-[62vh] overflow-auto p-3 font-mono text-2xs leading-relaxed text-foreground"><code>{content}</code></pre>
      </div>
    </div>
  );
}
