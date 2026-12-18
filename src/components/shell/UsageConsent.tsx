// Opt-in usage counts: a Settings section, and one question on the Overview once there is something to measure.
import { useEffect, useState } from 'react';
import { consent, setConsent, readQueue, lastSent, usageEndpoint, USAGE_EVENT, USAGE_EVENTS } from '../../lib/usage';
import { Btn, Card, Toggle } from '../ui';

function useUsage() {
  const [, set] = useState(0);
  useEffect(() => { const on = () => set((n) => n + 1); window.addEventListener(USAGE_EVENT, on); return () => window.removeEventListener(USAGE_EVENT, on); }, []);
  return consent();
}

const SENT = 'An event name (such as “finding opened” or “analysis saved”), a few fixed choices (live page or Figma; measured or judged; which button), a random id for this browser made when you say yes, the time and the app version.';
const NOT_SENT = 'Never page addresses, page titles, screenshots, findings’ text, project names, your notes or anything you type. Sample-project activity is marked so it isn’t counted as real use.';

export function UsageSettings() {
  const c = useUsage();
  const end = usageEndpoint();
  const queued = readQueue().length, last = lastSent();
  return (
    <section aria-label="Help improve Conversion Studio" className="space-y-2">
      <h3 className="text-sm font-semibold">Help improve Conversion Studio</h3>
      {end ? <>
        <Toggle label="Share anonymous usage counts" checked={c === 'yes'} onChange={(v) => setConsent(v ? 'yes' : 'no')} hint="Off unless you turn it on. Used to measure things like how long a first review takes and which findings get acted on." />
        <details className="text-xs text-subtle-foreground"><summary className="cursor-pointer font-medium text-foreground">What is sent, and what never is</summary>
          <p className="mt-1">{SENT}</p><p className="mt-1">{NOT_SENT}</p>
          <p className="mt-1">It goes only to the server this copy of the app was built with, never to a Supabase project you connected yourself. Turning it off deletes the random id and anything not yet sent. Events: {USAGE_EVENTS.join(', ')}.</p>
        </details>
        {c === 'yes' && <p className="text-xs text-muted-foreground">{queued ? `${queued} event${queued === 1 ? '' : 's'} waiting to send.` : 'Nothing waiting.'}{last ? ` Last sent ${new Date(last).toLocaleString()}.` : ''}</p>}
      </> : <p className="text-xs text-muted-foreground">This copy of the app has no server to send counts to, so nothing is collected.</p>}
    </section>
  );
}

/** Asked once, on the Overview, after the first analysis; never on a first visit. */
export function UsageAsk({ ready }: { ready: boolean }) {
  const c = useUsage();
  if (!ready || c !== null || !usageEndpoint()) return null;
  return (
    <Card title="Help improve Conversion Studio?" description="Share anonymous usage counts: which steps you take, never what is on your pages. You can change this in Settings at any time.">
      <details className="text-xs text-subtle-foreground"><summary className="cursor-pointer font-medium text-foreground">What is sent</summary><p className="mt-1">{SENT}</p><p className="mt-1">{NOT_SENT}</p></details>
      <div className="mt-3 flex flex-wrap justify-end gap-2"><Btn onClick={() => setConsent('no')}>No thanks</Btn><Btn variant="primary" onClick={() => setConsent('yes')}>Share counts</Btn></div>
    </Card>
  );
}
