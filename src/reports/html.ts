// A shareable, self-contained HTML report: audits (scores, roadmap, issues with evidence and basis,
// annotated screenshots per size, what passed, limits) and user flows (route, effort, issues,
// optimised route). One file, no external requests; prints cleanly to PDF.
import type { Capture, Shot } from '../live/capture';
import { CATEGORIES, PAGE_TYPE_LABEL, type Issue, type PageAudit } from '../audit/engine';
import { priority } from '../audit/report';
import { issueCard } from '../scoring/issueCard';
import { PRESETS, weightedOverall, type Weights } from '../scoring/weights';
import type { Flow } from '../flows/model';
import { KLM, roleLabel, type FlowAnalysis } from '../flows/analyze';
import { DESIGN_CSS } from './design';
import { PROJECT_CSS } from './project';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const SEV: Record<Issue['severity'], [string, string]> = { critical: ['Critical', '#dc2626'], major: ['Major', '#ea580c'], minor: ['Minor', '#d97706'], info: ['Note', '#0284c7'] };
const tone = (v: number) => (v >= 85 ? '#15803d' : v >= 65 ? '#b45309' : '#b91c1c');
const catLabel = (id: string) => CATEGORIES.find((c) => c.id === id)?.label ?? id;

/** Screenshot as a downscaled JPEG data URL (null where the browser can't draw, e.g. tests). */
export async function shotImage(s: Shot, maxW = 900, maxH = 5000): Promise<string | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bmp = await createImageBitmap(s.image);
    const scale = Math.min(1, maxW / bmp.width);
    const h = Math.min(bmp.height * scale, maxH);
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(h);
    const g = c.getContext('2d'); if (!g) return null;
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, bmp.width, h / scale, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.72);
  } catch { return null; }
}

function annotated(s: Shot, img: string, issues: Issue[], number: (i: Issue) => number, label: string, cropH: number) {
  const visibleH = Math.min(s.imageH, cropH);
  const marks = issues.filter((i) => (i.boxes[s.device] ?? []).length).map((i) => { const b = i.boxes[s.device][0]; if (b.y > visibleH) return ''; const big = b.w * b.h > s.imageW * visibleH * 0.15; const [, col] = SEV[i.severity]; return `<span class="mk" style="left:${((Math.min(b.x + b.w, s.imageW - 10) / s.imageW) * 100).toFixed(2)}%;top:${((b.y / visibleH) * 100).toFixed(2)}%;background:${col}" title="${esc(i.title)}">${number(i)}</span>${big ? '' : `<span class="bx" style="left:${((b.x / s.imageW) * 100).toFixed(2)}%;top:${((b.y / visibleH) * 100).toFixed(2)}%;width:${((b.w / s.imageW) * 100).toFixed(2)}%;height:${((Math.min(b.h, visibleH - b.y) / visibleH) * 100).toFixed(2)}%;border-color:${col}"></span>`}`; }).join('');
  return `<figure class="shot"><div class="frame"><img src="${img}" alt="${esc(label)}"/>${marks}</div><figcaption>${esc(label)}</figcaption></figure>`;
}

export async function auditSection(cap: Capture, a: PageAudit, w: { weights: Weights; label: string } = { weights: PRESETS[0].weights, label: PRESETS[0].label }, extra = ''): Promise<string> {
  const number = (i: Issue) => a.issues.indexOf(i) + 1;
  const overall = weightedOverall(a.dimensions, w.weights);
  const scored = a.dimensions.filter((s) => s.score !== null);
  const roadmap = [...a.issues].sort((x, y) => priority(y) - priority(x)).slice(0, 10);
  const sizes = [...cap.shots].sort((x, y) => x.width - y.width);
  const pick = sizes.length > 2 ? [sizes[0], sizes[sizes.length - 1]] : sizes;
  const figs: string[] = [];
  for (const s of pick) { const ratio = Math.min(1, 900 / s.imageW); const img = await shotImage(s); if (img) figs.push(annotated(s, img, a.issues, number, `${s.frameName ?? `${s.width}×${s.height}`}${cap.mode === 'figma' ? ' (Figma frame)' : ''}`, 5000 / ratio)); }
  return `<section class="page" id="page-${esc(cap.id)}">
<h2>${esc(a.title)}</h2>
<p class="meta">${cap.mode === 'figma' ? `Figma · ${esc(cap.figma?.fileName)}${cap.figma?.page ? ` / ${esc(cap.figma.page)}` : ''}` : `<a href="${esc(a.url)}">${esc(a.url)}</a>`} · ${esc(PAGE_TYPE_LABEL[a.pageType])} · ${cap.mode === 'figma' ? 'exported' : 'captured'} ${esc(new Date(cap.capturedAt).toLocaleString())} · ${cap.shots.map((s) => `${s.width}×${s.height}`).join(', ')}</p>
<div class="score"><span class="big" style="color:${overall === null ? '#555' : tone(overall)}">${overall ?? '–'}</span><span>Overall design quality<br/><small>Weighted mean of ${scored.length} of 12 evaluated dimensions (weights: ${esc(w.label)}) · ${a.counts.measured} measured and ${a.counts.heuristic} judged findings. Not a prediction of conversion.</small></span></div>
<table class="cats"><thead><tr><th>Dimension</th><td></td><td class="n">Score</td><td><small>Evidence and confidence</small></td></tr></thead><tbody>${a.dimensions.map((d) => `<tr><th>${esc(d.label)}</th><td>${d.score === null ? '<small>Not evaluated</small>' : `<span class="bar"><span style="width:${d.score}%;background:${tone(d.score)}"></span></span>`}</td><td class="n">${d.score ?? ''}</td><td><small>${d.score === null ? esc(d.reason) : `${d.checks} checks, ${d.measured} measured, ${d.found} with findings · ${d.confidence} confidence`}${w.weights[d.id] !== 1 ? ` · weight ×${w.weights[d.id]}` : ''}</small></td></tr>`).join('')}</tbody></table>
${a.viewports.length > 1 ? `<h3>Scores per size</h3><p>${a.viewports.map((v) => `${esc(v.label)}: <b style="color:${v.score === null ? '#555' : tone(v.score)}">${v.score ?? '–'}</b>`).join(' · ')}</p>` : ''}
${a.specialised ? `<p class="note">${esc(a.specialised.summary)}</p>` : ''}
${extra ? '' : `<h3>Roadmap: quick wins first</h3><ol class="road">${roadmap.map((i) => `<li><b>#${number(i)} ${esc(i.title)}</b> <small>${SEV[i.severity][0]} · effort ${i.effort} · impact ${i.impact}</small><br/>${esc(i.recommendation)}</li>`).join('')}</ol>`}
${figs.length ? `<h3>Annotated ${cap.mode === 'figma' ? 'frames' : 'captures'}</h3><div class="shots">${figs.join('')}</div>` : ''}
${extra}
<h3>All issues (${a.issues.length})</h3>
${a.issues.map((i) => { const c = issueCard(i, { sizeLabel: (d) => { const s = cap.shots.find((x) => x.device === d); return s ? `${s.width}px` : d; } }); return `<article class="issue"><h4><span class="dot" style="background:${SEV[i.severity][1]}">${number(i)}</span>${esc(i.title)}</h4><p class="tags"><span>Priority: ${c.priority}</span><span>Confidence: ${c.confidence.level}</span><span>${esc(catLabel(i.category))}</span><span class="${i.measured ? 'm' : 'j'}">${i.measured ? 'Measured' : 'Judged'}</span><span>Effort: ${c.implementation.effort}</span></p><dl class="nine"><dt>Issue</dt><dd>${esc(i.problem)}</dd><dt>Location</dt><dd>${esc(c.location)}</dd><dt>Evidence</dt><dd>${c.evidence.map(esc).join('<br/>')}</dd><dt>Impact</dt><dd>${esc(c.impact)} <small>${esc(i.estimate)}</small></dd><dt>Recommendation</dt><dd>${esc(i.recommendation)}</dd><dt>Implementation</dt><dd>${esc(c.implementation.how)} <small>Who: ${esc(c.implementation.who)}.</small></dd><dt>Confidence</dt><dd>${esc(c.confidence.why)}</dd><dt>Validation</dt><dd>${esc(c.validation)}</dd></dl></article>`; }).join('')}
<h3>What passed (${a.passes.length})</h3><ul class="pass">${a.passes.map((p) => `<li>✓ ${esc(p.title)} <small>${esc(catLabel(p.category))}${p.measured ? ', measured' : ''}</small></li>`).join('')}</ul>
<h3>Limits of this audit</h3><ul>${a.limits.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
</section>`;
}

export function flowSection(flow: Flow, a: FlowAnalysis): string {
  const name = (id: string) => flow.nodes.find((n) => n.id === id)?.title ?? id;
  return `<section class="page" id="flow-${esc(flow.id)}">
<h2>User flow: ${esc(flow.name)}</h2>
<p class="meta">${flow.source === 'figma' ? 'Figma prototype' : flow.source === 'record' ? 'Recorded journey' : 'Site crawl'} · ${flow.nodes.length} screens, ${flow.edges.length} connections · start “${esc(name(flow.start))}”, goal “${esc(flow.goal ? name(flow.goal) : 'none')}”</p>
${a.path ? `<ol class="route">${a.steps.map((s) => `<li><b>${esc(s.title)}</b><small>${esc(roleLabel(s.role))} · ${s.choices} choices · ${s.fields} fields${s.scroll ? ' · scroll' : ''} · ≈${s.seconds}s</small></li>`).join('')}</ol>
<p>About <b>${a.totals.seconds}s</b> of interaction, ${a.totals.fields} fields, ${a.totals.chars} characters typed. <small>Keystroke-Level Model estimate for a practised user (K ${KLM.K}s, P ${KLM.P}s, B ${KLM.B}s, H ${KLM.H}s, M ${KLM.M}s); not measured; reading time excluded.</small></p>` : '<p><b>No route from start to goal.</b></p>'}
<h3>Issues (${a.issues.length})</h3>${a.issues.map((i) => `<article class="issue"><h4><span class="dot" style="background:${SEV[i.severity][1]}">!</span>${esc(i.title)}</h4><p class="tags"><span>${SEV[i.severity][0]}</span><span class="${i.measured ? 'm' : 'j'}">${i.measured ? 'Measured' : 'Judged'}</span><span>${esc(i.basis)}${i.source ? `: ${esc(i.source)}` : ''}</span></p><p>${esc(i.problem)}</p><p><b>Recommendation.</b> ${esc(i.recommendation)}</p></article>`).join('') || '<p>None found.</p>'}
${a.path && a.optimised.changes.length ? `<h3>Optimised route (estimate)</h3><ul>${a.optimised.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul><p>Steps ${a.totals.steps - 1} → ${a.optimised.totals.steps - 1} · fields ${a.totals.fields} → ${a.optimised.totals.fields} · ≈${a.totals.seconds}s → ${a.optimised.totals.seconds}s. <small>Same model; a prediction, not a measured result.</small></p>` : ''}
<h3>Limits</h3><ul>${flow.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul>
</section>`;
}

const CSS = `*{box-sizing:border-box}dl.nine{display:grid;grid-template-columns:130px 1fr;gap:4px 12px;margin:8px 0 0}dl.nine dt{font-weight:600;color:#444}dl.nine dd{margin:0}@media(max-width:600px){dl.nine{grid-template-columns:1fr}dl.nine dt{margin-top:6px}}body{margin:0;font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2328;background:#f6f7f9}main{max-width:1000px;margin:0 auto;padding:32px 20px}header.top{border-bottom:2px solid #4f46e5;margin-bottom:24px;padding-bottom:12px}h1{font-size:26px;margin:0}h2{font-size:21px;margin:0 0 4px}h3{font-size:16px;margin:22px 0 8px}h4{font-size:14.5px;margin:0 0 4px;display:flex;gap:8px;align-items:center}.page{background:#fff;border:1px solid #e3e5e8;border-radius:12px;padding:24px;margin-bottom:28px}.meta{color:#59636e;margin:0 0 12px}.score{display:flex;gap:14px;align-items:center;margin:8px 0 14px}.big{font-size:44px;font-weight:700;line-height:1}small{color:#59636e;font-size:12px}table.cats{border-collapse:collapse;width:100%}.cats th{text-align:left;font-weight:500;padding:3px 8px 3px 0;white-space:nowrap}.cats td{padding:3px 6px}.cats .n{font-weight:700;width:36px;text-align:right}.bar{display:block;height:8px;background:#e5e7eb;border-radius:4px;overflow:hidden;min-width:160px}.bar span{display:block;height:100%}.road li{margin-bottom:6px}.issue{border-top:1px solid #eceef1;padding:12px 0}.issue p{margin:4px 0}.tags{display:flex;flex-wrap:wrap;gap:4px}.tags span{font-size:11.5px;background:#f0f1f3;border-radius:4px;padding:1px 6px}.tags .m{background:#dcfce7}.tags .j{background:#ede9fe}.dot{display:inline-grid;place-items:center;min-width:22px;height:22px;border-radius:11px;color:#fff;font-size:11.5px;font-weight:700;padding:0 5px}.ev{margin:4px 0;color:#444;font-size:13px}.pass{columns:2;font-size:13px}.shots{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;align-items:start}.shot{margin:0}.frame{position:relative;border:1px solid #d8dbe0;line-height:0}.frame img{width:100%;display:block}.mk{position:absolute;transform:translate(-50%,-50%);min-width:20px;height:20px;border-radius:10px;color:#fff;font:700 11px/20px system-ui;text-align:center;padding:0 4px;box-shadow:0 0 0 2px #fff}.bx{position:absolute;border:2px solid;border-radius:3px;opacity:.75}figcaption{font-size:12px;color:#59636e;margin-top:4px}.route{display:flex;flex-wrap:wrap;gap:8px;padding:0;list-style:none;counter-reset:s}.route li{border:1px solid #d8dbe0;border-radius:8px;padding:8px 10px;min-width:150px;counter-increment:s}.route li b::before{content:counter(s) ". "}.route small{display:block}.note{background:#eef2ff;border-radius:6px;padding:8px}footer{color:#59636e;font-size:12px;text-align:center}a{color:#4338ca}@media print{body{background:#fff}main{padding:0}.page{border:0;padding:0;page-break-after:always}.issue,.shot,figure{break-inside:avoid}}`;

export function reportDocument(title: string, sections: string[], intro = ''): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>${esc(title)}</title><style>${CSS}${DESIGN_CSS}${PROJECT_CSS}</style></head><body><main><header class="top"><h1>${esc(title)}</h1><p class="meta">Conversion Studio · ${esc(new Date().toLocaleDateString())}${intro ? ` · ${esc(intro)}` : ''}</p><p><small>Scores are design-quality heuristics, not predictions of conversion. “Measured” findings come from the rendered page or design layers against a fixed threshold; “judgement” findings are heuristic. Time and improvement figures are labelled estimates.</small></p></header>${sections.join('\n')}<footer>Generated by Conversion Studio</footer></main></body></html>`;
}
