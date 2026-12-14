// Version history dialog: named versions and autosaves for the active design.
import { useState } from 'react';
import type { Paywall } from '../../paywall/types';
import { listVersions, saveVersion, deleteVersion, changedAreas, type Snapshot } from '../../lib/history';
import { Btn, Modal, Text, Icon, I, cx } from '../ui';
import { ScoreRing } from './PaywallInsights';

const when = (t: number) => {
  const s = Math.round((Date.now() - t) / 1000);
  const rel = s < 60 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} d ago`;
  return { rel, abs: new Date(t).toLocaleString() };
};

export function VersionHistory({ p, onClose, onRestore, onRestoreCopy, flash, focusSave }: {
  p: Paywall; onClose: () => void; onRestore: (s: Snapshot) => void; onRestoreCopy: (s: Snapshot) => void; flash: (m: string) => void; focusSave?: boolean;
}) {
  const [list, setList] = useState(() => listVersions(p.id));
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState<Snapshot | null>(null);
  const refresh = () => setList(listVersions(p.id));
  return (
    <Modal title={`Version history: ${p.name}`} size="md" onClose={onClose}>
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); saveVersion(p, name); setName(''); refresh(); flash('Version saved'); }}>
        <div className="flex-1"><Text label="Save the current design as a version" value={name} onChange={setName} placeholder="e.g. Before pricing test" autoFocus={focusSave} /></div>
        <Btn type="submit" variant="primary"><Icon d={I.save} size={12} /> Save version</Btn>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">Autosaves are kept every 10 minutes while you edit (last 25). Named versions are kept until you delete them (up to 30). Both are included in backups and cloud sync.</p>
      {!list.length ? <p className="mt-4 rounded-md bg-muted p-3 text-xs text-subtle-foreground">No versions yet. An autosave appears after your first changes, or save one above.</p> : (
        <ol className="mt-3 space-y-1.5" aria-label="Versions, newest first">
          {list.map((s, i) => {
            const prev = list[i + 1];
            const changes = prev ? changedAreas(prev.design, s.design) : [];
            const vsNow = changedAreas(s.design, p);
            const t = when(s.at);
            return (
              <li key={s.id} className={cx('flex items-center gap-3 rounded-lg border p-2.5', s.auto ? 'border-border' : 'border-accent-300 bg-primary-soft/40')}>
                <ScoreRing value={s.score} size={34} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-foreground">{s.label}{!s.auto && <span className="ml-1.5 rounded bg-accent-100 px-1.5 py-px text-2xs text-primary-text">named</span>}</div>
                  <div className="text-xs text-muted-foreground"><time dateTime={new Date(s.at).toISOString()} title={t.abs}>{t.rel}</time>{prev && changes.length > 0 && <> · changed: {changes.join(', ')}</>}{!prev && ' · oldest kept'}</div>
                  {!vsNow.length && <div className="text-xs text-success-text">Same as the current design</div>}
                </div>
                <div className="flex flex-none flex-wrap justify-end gap-1">
                  <Btn size="xs" disabled={!vsNow.length} onClick={() => setConfirm(s)}>Restore</Btn>
                  <Btn size="xs" variant="ghost" onClick={() => { onRestoreCopy(s); }}>As copy</Btn>
                  {!s.auto && <Btn size="xs" variant="ghost" aria-label={`Delete version ${s.label}`} onClick={() => { deleteVersion(p.id, s.id); refresh(); }}><Icon d={I.trash} size={12} /></Btn>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {confirm && (
        <div role="alertdialog" aria-label="Confirm restore" className="mt-3 rounded-md bg-warning-50 p-2.5 text-xs text-warning-text border border-warning-200">
          <p>Restore “{confirm.label}” from {when(confirm.at).abs}? It replaces: {changedAreas(confirm.design, p).join(', ')}. The current design is saved as a version first, and Undo works too.</p>
          <div className="mt-2 flex gap-2"><Btn size="xs" onClick={() => setConfirm(null)}>Cancel</Btn><Btn size="xs" variant="primary" onClick={() => { saveVersion(p, 'Before restoring'); onRestore(confirm); setConfirm(null); refresh(); }}>Restore</Btn></div>
        </div>
      )}
    </Modal>
  );
}
