// Original vs optimised, measured: the live page re-rendered with fixes applied in the browser
// (Reader extension 2.5), captured at the same sizes and audited again.
import { useEffect, useMemo, useState } from 'react';
import { capturePage, presetOf, customSize, type Capture } from '../../live/capture';
import { auditPage, type PageAudit } from '../../audit/engine';
import { patchesFor, compareAudits, coverage, PATCHES } from '../../audit/optimise';
import { extensionAtLeast, EXTENSION_ZIP } from '../../live/extension';
import { PUBLIC_URL } from '../../lib/share';
import { Btn, Modal, Segmented, cx } from '../ui';

const tone = (v: number | null) => (v === null ? 'text-muted-foreground' : v >= 85 ? 'text-success-text' : v >= 65 ? 'text-warning-text' : 'text-destructive-text');
const delta = (a: number | null, b: number | null) => (a === null || b === null ? '' : b - a === 0 ? '±0' : `${b - a > 0 ? '+' : ''}${b - a}`);

export function OptimiseLive({ cap, audit, onClose, onAdded }: { cap: Capture; audit: PageAudit; onClose: () => void; onAdded: (c: Capture) => void }) {
  const avail = patchesFor(audit);
  const cov = useMemo(() => coverage(audit), [audit]);
  const [on, setOn] = useState<Set<string>>(() => new Set(avail.map((p) => p.id)));
  const [busy, setBusy] = useState(false), [progress, setProgress] = useState(''), [err, setErr] = useState('');
  const [after, setAfter] = useState<Capture | null>(null);
  const ok = extensionAtLeast(2, 5);
  const run = async () => {
    setBusy(true); setErr('');
    try {
      const sizes = cap.shots.map((s) => { const p = presetOf(s.device); return p && p.width === s.width ? p : customSize(s.width, s.height); });
      const c = await capturePage({ url: cap.url }, sizes, setProgress, { patches: [...on] });
      const v: Capture = { ...c, title: `${cap.title} · optimised preview`, variant: { of: cap.id, patches: [...on] } };
      onAdded(v); setAfter(v);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setProgress(''); }
  };
  return (
    <Modal title="Original vs optimised (live, measured)" size="full" onClose={onClose}>
      {!after ? (
        <div className="max-w-2xl space-y-3 text-sm">
          <p>Your browser loads the page again at the same {cap.shots.length} size{cap.shots.length === 1 ? '' : 's'}, applies the fixes below as style changes, then captures and audits it like any page. The comparison is measured on that render. It previews what the changes would do; the real site is not changed.</p>
          {!avail.length ? <p className="rounded-md bg-card-2 p-2">None of this page’s issues can be previewed automatically. The issue list says what to change.</p> : (
            <ul className="space-y-1.5">{avail.map((p) => <li key={p.id}><label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={on.has(p.id)} onChange={(e) => { const n = new Set(on); if (e.target.checked) n.add(p.id); else n.delete(p.id); setOn(n); }} /><span><strong>{p.label}</strong> <span className="text-subtle-foreground">{p.detail}</span><span className="block text-xs text-muted-foreground">For: {audit.issues.filter((i) => p.issues.includes(i.id)).map((i) => i.title).join(' · ')}</span></span></label></li>)}</ul>
          )}
          {!ok && <p className="rounded-md bg-warning-50 p-2 text-warning-text border border-warning-200">Needs Reader extension 2.5. <a className="font-medium underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the update</a>, unzip it over the old folder and reload it in <code>chrome://extensions</code>.</p>}
          <Btn variant="primary" disabled={!ok || busy || !on.size} onClick={() => void run()}>{busy ? 'Rendering…' : 'Render optimised version and re-audit'}</Btn>
          {busy && <p role="status" className="text-subtle-foreground">{progress || 'Starting…'}</p>}
          {err && <p role="alert" className="text-destructive-text">{err}</p>}
          <section aria-label="What the preview covers" className="rounded-md border border-border p-2">
            <p className="font-medium">Covers {cov.covered.length} of {cov.covered.length + cov.uncovered.length} open findings on this page.</p>
            {cov.uncovered.length > 0 && <>
              <p className="mt-1 text-subtle-foreground">Not covered ({cov.uncovered.length}): these need a change by hand. Open the finding and use <strong className="font-medium text-foreground">Fix on the page</strong>, then <strong className="font-medium text-foreground">Re-check</strong>.</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-xs text-subtle-foreground">{cov.uncovered.map((i) => <li key={i.id}>{i.title}</li>)}</ul>
            </>}
          </section>
        </div>
      ) : <Compare before={cap} beforeAudit={audit} after={after} />}
    </Modal>
  );
}

export function Compare({ before, beforeAudit, after }: { before: Capture; beforeAudit: PageAudit; after: Capture }) {
  const afterAudit = useMemo(() => auditPage(after), [after]);
  const cmp = useMemo(() => compareAudits(beforeAudit, afterAudit), [beforeAudit, afterAudit]);
  const [device, setDevice] = useState(before.shots[0].device);
  const b = before.shots.find((s) => s.device === device) ?? before.shots[0], a = after.shots.find((s) => s.device === device) ?? after.shots[0];
  const urls = useMemo(() => [URL.createObjectURL(b.image), URL.createObjectURL(a.image)], [a, b]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  const applied = Object.entries(a.applied ?? {}).map(([k, n]) => `${PATCHES.find((p) => p.id === k)?.label ?? k} (${n})`).join(' · ');
  return (
    <div className="grid h-full min-h-0 gap-3 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-h-0 flex-col">
        <div className="flex flex-wrap items-center gap-2"><Segmented label="Size" value={device} onChange={setDevice} options={before.shots.map((s) => ({ value: s.device, label: `${s.width}` }))} /><span className="text-xs text-subtle-foreground">Changed at this size: {applied || 'nothing'}</span></div>
        <div className="mt-2 grid min-h-0 flex-1 grid-cols-2 gap-3 overflow-y-auto">
          {[['Original', urls[0], b.width], ['Optimised preview', urls[1], a.width]].map(([t, u]) => <figure key={t as string} className="m-0"><figcaption className="mb-1 text-xs font-semibold">{t}</figcaption><img src={u as string} alt={`${t} at ${b.width}px`} className="w-full border border-border" /></figure>)}
        </div>
      </div>
      <aside className="min-h-0 space-y-3 overflow-y-auto text-sm">
        <div className="flex items-baseline gap-2"><span className="text-subtle-foreground">Overall</span><span className={cx('text-xl font-bold', tone(cmp.overall[0]))}>{cmp.overall[0] ?? '–'}</span><span>→</span><span className={cx('text-xl font-bold', tone(cmp.overall[1]))}>{cmp.overall[1] ?? '–'}</span><span className="text-subtle-foreground">({delta(cmp.overall[0], cmp.overall[1])})</span></div>
        <p className="text-2xs text-muted-foreground">Measured on the patched render with the same rules. Design-quality scores, not conversion predictions.</p>
        <table className="w-full"><tbody>{cmp.viewports.map((v) => <tr key={v.device} className="border-t border-border"><th scope="row" className="py-0.5 text-left font-medium">{v.label}</th><td className="text-right tabular-nums">{v.before ?? '–'} → {v.after ?? '–'}</td><td className="w-10 text-right tabular-nums text-subtle-foreground">{delta(v.before, v.after)}</td></tr>)}</tbody></table>
        <table className="w-full"><tbody>{cmp.categories.filter((c) => c.before !== null || c.after !== null).map((c) => <tr key={c.id} className="border-t border-border"><th scope="row" className="py-0.5 text-left font-medium">{c.label}</th><td className="text-right tabular-nums">{c.before ?? '–'} → {c.after ?? '–'}</td><td className="w-10 text-right tabular-nums text-subtle-foreground">{delta(c.before, c.after)}</td></tr>)}</tbody></table>
        <section><h3 className="font-semibold text-success-text">Resolved ({cmp.resolved.length})</h3><ul className="list-disc pl-4">{cmp.resolved.map((i) => <li key={i.id}>{i.title}</li>)}</ul></section>
        {cmp.added.length > 0 && <section><h3 className="font-semibold text-destructive-text">New after the changes ({cmp.added.length})</h3><ul className="list-disc pl-4">{cmp.added.map((i) => <li key={i.id}>{i.title}</li>)}</ul></section>}
        <section><h3 className="font-semibold">Still open ({cmp.remaining.length})</h3><ul className="list-disc pl-4 text-subtle-foreground">{cmp.remaining.slice(0, 20).map((i) => <li key={i.id}>{i.title}</li>)}</ul></section>
      </aside>
    </div>
  );
}
