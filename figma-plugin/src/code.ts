// Conversion Studio Figma plugin: main thread.
import { buildFromExport } from './builder';
import { extractAnswers } from './extract';
import { exportTokens, importTokens } from './tokens';
import { codeConnectFor } from './codeconnect';
import { framesToSend, exportForAudit } from './send';
import { applyNotes } from './notes';
import { answersToPaywall, type AuditAnswers } from '../../src/paywall/audit';
import { evaluatePaywall, DIMS, band, ethicsChecklist } from '../../src/paywall/scoring';
import { sourceById } from '../../src/data/sources';

figma.showUI(__html__, { width: 440, height: 680, themeColors: true });

const post = (type: string, data?: unknown) => figma.ui.postMessage({ type, data });
const selectionInfo = () => {
  const s = figma.currentPage.selection[0];
  post('selection', s ? { id: s.id, name: s.name, type: s.type, width: Math.round(s.width), height: Math.round(s.height) } : null);
  const frames = framesToSend(figma.currentPage.selection, figma.currentPage);
  post('send-frames', { selected: figma.currentPage.selection.length > 0, frames: frames.map((f) => ({ name: f.name, width: Math.round(f.width), height: Math.round(f.height) })) });
};
figma.on('selectionchange', selectionInfo);
selectionInfo();

function scored(a: AuditAnswers) {
  const p = answersToPaywall(a);
  const e = evaluatePaywall(p);
  return {
    overall: e.overall, band: band(e.overall).label,
    dims: DIMS.map((d) => ({ label: d.short, score: e.scores[d.id] })),
    ethics: ethicsChecklist(e).map((c) => ({ label: c.label, pass: c.pass })),
    decisions: e.decisions.map((d) => ({ title: d.title, why: d.why, improvement: d.improvement, tradeoffs: d.tradeoffs, polarity: d.polarity, ethics: !!d.ethics, area: d.area, confidence: d.confidence, evidence: d.evidence, sources: d.sources.map((id) => sourceById(id)).filter(Boolean).map((s) => ({ title: s!.title, url: s!.url })) })),
  };
}

figma.ui.onmessage = async (msg: { type: string; data?: any }) => {
  try {
    switch (msg.type) {
      case 'build': {
        const r = await buildFromExport(JSON.parse(msg.data));
        post('built', r);
        figma.notify(`Built ${r.frames.length} screens, ${r.components} components and ${r.links} prototype links`);
        break;
      }
      case 'extract': {
        const s = figma.currentPage.selection[0];
        if (!s) { post('error', 'Select the frame of a paywall or pricing page first.'); break; }
        post('extracted', extractAnswers(s));
        break;
      }
      case 'score': post('scored', scored(msg.data as AuditAnswers)); break;
      case 'annotate': {
        const s = figma.currentPage.selection[0] as (SceneNode & AnnotationsMixin) | undefined;
        if (!s || !('annotations' in s)) { post('error', 'Select a frame to annotate.'); break; }
        const r = scored(msg.data as AuditAnswers);
        const top = r.decisions.filter((d) => d.polarity === 'negative').slice(0, 5);
        const notes = [`**Conversion Studio score: ${r.overall}/100 (${r.band})**\n${r.dims.map((d) => `${d.label} ${d.score}`).join(' · ')}\n_Estimate from your answers and published research, not a measured conversion rate._`,
          ...top.map((d) => `**${d.ethics ? '⚠ ' : '▲ '}${d.title}**\n${d.why}\n\n*Improve:* ${d.improvement}\n*Trade-off:* ${d.tradeoffs}${d.sources[0] ? `\n[${d.sources[0].title.replace(/[[\]]/g, '')}](${d.sources[0].url})` : ''}`)];
        s.annotations = [...s.annotations.filter((x) => !(x.labelMarkdown ?? x.label ?? '').includes('Conversion Studio')), ...notes.map((labelMarkdown) => ({ labelMarkdown }))];
        post('annotated', notes.length);
        figma.notify(`Added ${notes.length} notes to “${s.name}”. See them in Dev Mode.`);
        break;
      }
      case 'tokens-export': post('tokens', await exportTokens()); break;
      case 'tokens-import': { const r = await importTokens(msg.data); post('tokens-imported', r); figma.notify(`Variables: ${r.created} created, ${r.updated} updated`); break; }
      case 'codeconnect': {
        const s = figma.currentPage.selection[0];
        if (!s) { post('error', 'Select a component first.'); break; }
        post('codeconnect', codeConnectFor(s, msg.data.url, msg.data.importPath));
        break;
      }
      case 'send-init': post('send-url', (await figma.clientStorage.getAsync('appUrl')) || ''); selectionInfo(); break;
      case 'send': {
        const frames = framesToSend(figma.currentPage.selection, figma.currentPage);
        if (!frames.length) { post('error', 'Select one or more frames (or a section), or leave the selection empty to send every frame on this page.'); break; }
        if (msg.data?.appUrl) await figma.clientStorage.setAsync('appUrl', msg.data.appUrl);
        const payload = await exportForAudit(frames, (t) => post('send-progress', t));
        post('exported', payload);
        figma.notify(`Rendered ${payload.frames.length} frame${payload.frames.length === 1 ? '' : 's'} for Conversion Studio`);
        break;
      }
      case 'notes': {
        const r = await applyNotes(JSON.parse(msg.data));
        post('notes-done', r);
        if (r.created.length) { const nodes = (await Promise.all(r.created.map((id) => figma.getNodeByIdAsync(id)))).filter(Boolean) as SceneNode[]; figma.currentPage.selection = nodes; figma.viewport.scrollAndZoomIntoView(nodes); }
        break;
      }
      case 'resize': figma.ui.resize(440, Math.max(480, Math.min(900, msg.data))); break;
    }
  } catch (e) {
    post('error', String((e as Error)?.message ?? e));
  }
};
