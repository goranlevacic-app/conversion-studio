// The import report for a Figma frame: what was carried over exactly, what was checked and how, and
// every difference that is known. Shown from the canvas and the audit's Figma notes.
import type { ImportReport } from '../../figma/validate';
import { Badge } from '../ui';

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 100);

export function fidelitySummary(r: ImportReport): { tone: 'good' | 'warn' | 'bad'; text: string } {
  const g = pct(r.geometry.within, r.geometry.checked);
  const ref = r.reference && 'match' in r.reference ? r.reference.match : null;
  const missingFonts = r.fonts.filter((f) => !f.available).length;
  const tone = (ref !== null && ref < 95) || g < 98 || r.images.missing ? (ref !== null && ref < 85) || g < 90 ? 'bad' : 'warn' : 'good';
  const parts = [`${g}% of ${r.geometry.checked} layers at Figma’s position and size`];
  if (ref !== null) parts.push(`${ref}% of pixels match Figma’s rendering`);
  if (r.images.missing) parts.push(`${r.images.missing} image(s) missing`);
  if (missingFonts) parts.push(`${missingFonts} font(s) not installed`);
  return { tone, text: parts.join(' · ') };
}

export function FidelityPanel({ r, refImage, onDownload }: { r: ImportReport; refImage?: string; onDownload?: () => void }) {
  const s = fidelitySummary(r);
  const ref = r.reference;
  return (
    <div className="space-y-3 text-sm">
      <p><Badge tone={s.tone === 'good' ? 'good' : s.tone === 'warn' ? 'warn' : 'bad'}>{s.tone === 'good' ? 'Matches Figma' : s.tone === 'warn' ? 'Small differences' : 'Differences'}</Badge> <span className="ml-1">{s.text}</span></p>
      <section>
        <h4 className="mb-1 font-semibold">How this was checked</h4>
        <ul className="list-disc space-y-0.5 pl-5 text-subtle-foreground">
          <li><strong>Geometry (measured):</strong> every layer’s box in the canvas was measured in this browser and compared with the position and size Figma computed. {r.geometry.within} of {r.geometry.checked} are within 1px{r.geometry.checked !== r.layers ? ` (rotated layers, mask and boolean contents aren’t compared this way)` : ''}.</li>
          {ref && 'match' in ref && <li><strong>Pixels (measured):</strong> the canvas rendering was compared with Figma’s own rendering of the frame ({ref.from === 'plugin' ? 'exported by the plugin' : 'from Figma’s API'}): {ref.match}% of pixels are within 24/255 per channel. Antialiasing differences along edges are expected.</li>}
          {ref && 'error' in ref && <li><strong>Pixels:</strong> {ref.error}</li>}
          {!ref && <li><strong>Pixels:</strong> not compared. Figma’s own rendering comes with the plugin, or with a Figma token (Import from Figma → Figma token) for pasted frames.</li>}
          <li><strong>Text:</strong> {r.text.glyphs} text layer(s) are drawn from Figma’s own glyph outlines, so their shapes and line breaks are Figma’s; the real text sits underneath for selecting, measuring and editing. {r.text.live ? `${r.text.live} text layer(s) had no outlines in the copy and use the installed font.` : ''}</li>
        </ul>
      </section>
      {r.fonts.length > 0 && <section><h4 className="mb-1 font-semibold">Fonts</h4><ul className="flex flex-wrap gap-1">{r.fonts.map((f) => <li key={`${f.family}${f.style}`}><Badge tone={f.available ? 'good' : 'warn'}>{f.family} {f.style}{f.available ? '' : ' · not installed'}</Badge></li>)}</ul>{r.fonts.some((f) => !f.available) && <p className="mt-1 text-xs text-subtle-foreground">Not installed here: text from Figma’s outlines still looks right; edited text uses a fallback until the font is installed.</p>}</section>}
      <section><h4 className="mb-1 font-semibold">Images</h4><p className="text-subtle-foreground">{r.images.used ? `${r.images.used - r.images.missing} of ${r.images.used} image fill(s) included.` : 'No image fills.'} {r.images.missing ? 'Figma’s clipboard carries image references, not the images: set a Figma token, or use the plugin, to bring them in. Missing images show as a hatched area.' : ''}</p></section>
      {r.pinned.length > 0 && <section><h4 className="mb-1 font-semibold">Placed at Figma’s coordinates</h4><p className="text-subtle-foreground">{r.pinned.length} Auto Layout frame(s) didn’t reproduce exactly as live layout here, so their children sit at Figma’s positions: {r.pinned.slice(0, 8).map((p) => `“${p.name}”`).join(', ')}{r.pinned.length > 8 ? '…' : ''}. They look as in Figma; resizing them won’t reflow their contents.</p></section>}
      {r.offsets.length > 0 && <section><h4 className="mb-1 font-semibold">Layers that differ</h4><table className="w-full text-xs"><thead><tr className="text-left text-muted-foreground"><th className="font-medium">Layer</th><th className="font-medium">Position</th><th className="font-medium">Size</th></tr></thead><tbody>{r.offsets.slice(0, 20).map((o) => <tr key={o.id} className="border-t border-border"><td className="py-0.5">{o.name}</td><td className="tabular-nums">{o.dx || o.dy ? `${o.dx}, ${o.dy}px` : '–'}</td><td className="tabular-nums">{o.dw || o.dh ? `${o.dw > 0 ? '+' : ''}${o.dw} × ${o.dh > 0 ? '+' : ''}${o.dh}px` : '–'}</td></tr>)}</tbody></table></section>}
      {r.gaps.length > 0 && <section><h4 className="mb-1 font-semibold">Not carried over or approximated</h4><ul className="list-disc space-y-0.5 pl-5 text-subtle-foreground">{r.gaps.map((g) => <li key={g.kind}>{g.kind}{g.layers.length ? <span className="text-muted-foreground"> · {g.layers.slice(0, 5).join(', ')}{g.layers.length > 5 ? '…' : ''}</span> : null}</li>)}</ul></section>}
      {ref && 'diff' in ref && ref.diff && <section><h4 className="mb-1 font-semibold">Where the pixels differ</h4><p className="mb-1 text-xs text-subtle-foreground">Red: pixels that differ from Figma’s rendering; grey: the same.</p><img src={ref.diff} alt="Pixel differences between the canvas and Figma’s rendering" className="max-h-[420px] rounded border border-border" /></section>}
      {refImage && !(ref && 'diff' in ref) && <section><h4 className="mb-1 font-semibold">Figma’s rendering</h4><img src={refImage} alt="Figma’s own rendering of the frame" className="max-h-[420px] rounded border border-border" /></section>}
      {onDownload && <p className="rounded-md bg-card-2 p-2 text-xs text-subtle-foreground">Something looks different from Figma? <button type="button" className="font-medium text-primary-text underline" onClick={onDownload}>Download the Figma data</button>: the copied layers exactly as Figma put them on the clipboard, with this report. It contains your design, so share it only with people who may see it.</p>}
      <p className="text-xs text-muted-foreground">Checked {new Date(r.checkedAt).toLocaleString()}. Suggested improvements are never applied on import: they are in the audit and the canvas’s Analysis tab, applied only when you choose.</p>
    </div>
  );
}
