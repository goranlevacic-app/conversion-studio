import { useEffect, useRef, useState } from 'react';
import { Btn, Modal } from './ui';

/** Builds a share link on open and offers to copy it. */
export function ShareDialog({ title, what, makeLink, onClose }: { title: string; what: string; makeLink: () => Promise<string>; onClose: () => void }) {
  const [link, setLink] = useState('');
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { let on = true; makeLink().then((l) => on && setLink(l)); return () => { on = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = async () => {
    try { await navigator.clipboard.writeText(link); setCopied(true); }
    catch {
      ref.current?.select();
      try { setCopied(document.execCommand('copy')); } catch { setCopied(false); }
    }
  };
  return (
    <Modal title={title} onClose={onClose} footer={<><Btn onClick={onClose}>Close</Btn><Btn variant="primary" disabled={!link} onClick={copy}>{copied ? 'Copied' : 'Copy link'}</Btn></>}>
      <div className="space-y-3 text-sm leading-relaxed">
        <p>Anyone with this link can open a <strong>copy</strong> of {what} in their own browser. Changes they make don’t affect yours.</p>
        <label className="block text-xs font-medium text-subtle-foreground">Link
          <input ref={ref} readOnly value={link || 'Creating link…'} onFocus={(e) => e.target.select()} className="mt-1 w-full rounded-md border border-border bg-card px-2 py-1.5 font-mono text-2xs text-foreground" />
        </label>
        {link && <p className="text-2xs text-muted-foreground">{link.length.toLocaleString()} characters. The design lives in the link itself; nothing is uploaded. Real results and participant data are never included.{link.length > 8000 && ' This link is long; some chat apps may cut it off, so send it by email or as a file instead.'}</p>}
      </div>
    </Modal>
  );
}
