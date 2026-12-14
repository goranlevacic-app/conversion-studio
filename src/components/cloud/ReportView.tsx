// A published report, opened from its link by anyone: no sign-in, no app around it.
import { useEffect, useState } from 'react';
import { supabase, supabaseRemote } from '../../cloud/remote';

export const reportToken = (hash: string) => /^#\/r\/([A-Za-z0-9_-]{16,80})$/.exec(hash)?.[1] ?? null;

export function ReportView({ token }: { token: string }) {
  const [state, setState] = useState<{ title: string; html: string; updated_at: string } | 'loading' | 'missing' | 'off' | { error: string }>('loading');
  useEffect(() => {
    const sb = supabase();
    if (!sb) { setState('off'); return; }
    sb.then((c) => supabaseRemote(c).openReport(token)).then((r) => { setState(r ?? 'missing'); if (r) document.title = r.title; }, (e) => setState({ error: (e as Error).message }));
  }, [token]);
  if (typeof state === 'object' && 'html' in state) {
    // The report is static HTML. It is shown in a sandbox with scripts disabled.
    return <iframe title={state.title} srcDoc={state.html} sandbox="allow-popups allow-popups-to-escape-sandbox" className="fixed inset-0 h-full w-full border-0 bg-white" />;
  }
  const msg = state === 'loading' ? 'Opening the report…' : state === 'missing' ? 'This report link doesn’t work any more. It may have been withdrawn; ask the person who shared it.' : state === 'off' ? 'This copy of Conversion Studio isn’t connected to the cloud that holds this report.' : `The report couldn’t be loaded: ${state.error}`;
  return <main className="grid min-h-screen place-items-center bg-background p-6 text-center text-base text-subtle-foreground"><p role={state === 'loading' ? 'status' : 'alert'}>{msg}</p></main>;
}
