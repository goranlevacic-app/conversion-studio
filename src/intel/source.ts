// What the design analyses render: a capture's own copy of the page at one width (extension snapshots), or a
// Figma frame rebuilt from its layers. The same copies the canvas edits.
import type { Capture } from '../live/capture';
import { prepareHtml, layersToSnapshot } from '../canvas/snapshot';
import { renderScene } from '../figma/render';

export interface Renderable { html: string; width: number; height: number; device: string; label: string }

/** The widths a capture can be analysed at (each with its own copy where the capture has one). */
export function devicesOf(cap: Capture): { id: string; label: string; width: number; height: number; own: boolean }[] {
  if (cap.mode === 'figma') return cap.shots.filter((s) => s.layers).map((s) => ({ id: s.device, label: s.frameName ?? s.device, width: s.width, height: Math.min(s.page?.h ?? s.height, 1200), own: true }));
  return [...cap.shots].sort((a, b) => a.width - b.width).map((s) => ({ id: s.device, label: `${s.device} · ${s.width}px`, width: s.width, height: s.height, own: !!cap.snapshots?.[s.device] || cap.snapshot?.width === s.width }));
}

/** The copy to render for one width; null when the capture has no copy of the page. */
export function renderableOf(cap: Capture, device: string): Renderable | null {
  const d = devicesOf(cap).find((x) => x.id === device) ?? devicesOf(cap)[0];
  if (!d) return null;
  if (cap.mode === 'figma') {
    const s = cap.shots.find((x) => x.device === d.id); if (!s?.layers) return null;
    const r = s.scene ? renderScene(s.scene, { pinned: new Set(s.fidelity?.pinned.map((p) => p.id) ?? []) }) : layersToSnapshot(s.layers);
    return { html: r.html, width: r.width, height: Math.min(d.height, 1200), device: d.id, label: d.label };
  }
  const sn = cap.snapshots?.[d.id] ?? cap.snapshot;
  if (!sn) return null;
  return { html: prepareHtml(sn.html), width: d.width, height: d.height, device: d.id, label: d.label };
}
