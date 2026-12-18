import { track } from './usage';
const ALLOWED = ['gif', 'png', 'jpg', 'jpeg', 'webp', 'txt', 'json', 'md', 'csv', 'html', 'svg', 'pdf', 'zip'];

/**
 * Save a generated file. Inside a hosted Claude artifact, downloads go through the
 * platform's `downloads` capability (the viewer confirms); elsewhere, a plain blob link.
 * Extensions the host does not accept (e.g. .css, .tsx) are saved as .txt.
 */
export async function download(name: string, content: string | Blob, mime = 'text/plain'): Promise<string> {
  const ext = name.split('.').pop()!.toLowerCase();
  const fmt = ({ html: 'html', pdf: 'pdf', md: 'markdown', csv: 'csv' } as Record<string, string>)[ext];
  if (fmt) track('report_exported', { format: fmt });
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

