// Decisions → Data → Connect: page traffic straight from PostHog (through the Reader extension) or
// Google Analytics 4 (Google sign-in in this browser).
import { useEffect, useState } from 'react';
import { Btn, Select, Text } from '../ui';
import { addDataset } from '../../decisions/store';
import { phSupported, phStatus, phConnect, phDisconnect, phPages, PH_MIN_VERSION, type PhStatus } from '../../analytics/posthog';
import { setSample, sampleShipDate, SHIP_DAYS_AGO, LIFT } from '../../analytics/posthogSample';
import { gaClientId, setGaClientId, gaProperties, gaPages, gaSignOut, gaSignedIn, type GaProperty } from '../../analytics/ga4';
import { extensionVersion, EXTENSION_ZIP } from '../../live/extension';
import type { DataRow } from '../../decisions/store';

const PUBLIC_URL = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const PERIODS = [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }];
const total = (rows: DataRow[]) => rows.reduce((n, r) => n + r.sessions, 0);

export function Connectors({ flash }: { flash: (m: string) => void }) {
  return (
    <section aria-labelledby="connect-h" className="space-y-3 rounded-lg border border-border bg-card p-3">
      <h2 id="connect-h" className="text-base font-semibold">Connect analytics</h2>
      <p className="text-sm text-subtle-foreground">Import sessions (and converted sessions) per page directly. Each import is a snapshot for the period you choose; import again to refresh it.</p>
      <div className="grid gap-3 lg:grid-cols-2"><PostHog flash={flash} /><Ga4 flash={flash} /></div>
    </section>
  );
}

function PostHog({ flash }: { flash: (m: string) => void }) {
  const [st, setSt] = useState<PhStatus | null>(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const [region, setRegion] = useState('https://us.posthog.com'), [custom, setCustom] = useState(''), [pid, setPid] = useState(''), [key, setKey] = useState('');
  const [days, setDays] = useState('30'), [conv, setConv] = useState('');
  const [sampleOn, setSampleOn] = useState(0);
  const ok = phSupported();
  useEffect(() => { if (ok) void phStatus().then(setSt, (e) => setErr((e as Error).message)); }, [ok, sampleOn]);
  const useSample = () => { setSample(true); setSampleOn((n) => n + 1); flash('PostHog sample data is on'); };
  const sampleOffer = <p className="text-xs text-muted-foreground">No PostHog project to hand? <button type="button" className="font-medium text-primary-text underline" onClick={useSample}>Use sample data</button>: made-up numbers that answer every PostHog feature here, clearly marked, for trying the app out.</p>;
  const act = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="space-y-2 rounded-md border border-border p-3 text-sm">
      <h3 className="text-sm font-semibold">PostHog</h3>
      {!ok ? (<>{sampleOffer}
        <p className="text-subtle-foreground">Needs the Reader extension {PH_MIN_VERSION} or newer{extensionVersion() ? ` (this browser has ${extensionVersion()})` : ''}: it keeps your PostHog key out of this page and runs the queries. <a className="font-medium text-primary-text underline" href={`${PUBLIC_URL}${EXTENSION_ZIP}`} download>Download the extension</a></p></>
      ) : !st ? <p role="status" className="text-muted-foreground">Checking…</p> : !st.connected ? (
        <>
          <p className="text-subtle-foreground">Create a <a className="text-primary-text underline" href="https://us.posthog.com/settings/user-api-keys" target="_blank" rel="noreferrer">personal API key</a> with read access to queries for one project. The key is stored in the extension, sent only to PostHog, and never shown to this page again.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Select label="PostHog cloud" value={region} onChange={setRegion} options={[{ value: 'https://us.posthog.com', label: 'US (us.posthog.com)' }, { value: 'https://eu.posthog.com', label: 'EU (eu.posthog.com)' }, { value: 'custom', label: 'Self-hosted…' }]} />
            {region === 'custom' ? <Text label="Address" value={custom} onChange={setCustom} placeholder="https://posthog.example.com" /> : <Text label="Project ID" value={pid} onChange={setPid} placeholder="12345" />}
            {region === 'custom' && <Text label="Project ID" value={pid} onChange={setPid} placeholder="12345" />}
          </div>
          <label className="block text-xs font-medium text-subtle-foreground">Personal API key<input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} placeholder="phx_…" className="mt-1 h-8 w-full rounded-md border border-border bg-card px-2 text-xs" /></label>
          {sampleOffer}
          <Btn variant="primary" disabled={busy || !pid || !key} onClick={() => void act(async () => { setSt(await phConnect(region === 'custom' ? custom : region, pid, key)); setKey(''); flash('PostHog connected'); })}>Connect PostHog</Btn>
        </>
      ) : (
        <>
          {st.sample && <p role="note" className="rounded-md border border-warning-200 bg-warning-50 p-2 text-xs text-warning-text"><strong>Sample data, not a real project.</strong> Every number from PostHog here is made up, for trying the app out, and is marked as sample data where it appears. The story it tells: a change shipped on {sampleShipDate()} ({SHIP_DAYS_AGO} days ago) lifted conversions on every page by about {Math.round((LIFT - 1) * 100)}%; on a page open in Visual hierarchy, clicks mostly follow the prediction, with one element people look for and one they pass over. <button type="button" className="font-medium underline" onClick={() => void act(async () => { setSt(await phDisconnect()); setSampleOn((n) => n + 1); flash('Sample data is off'); })}>Turn off sample data</button></p>}
          {!st.sample && <p className="text-subtle-foreground">Connected to project {st.projectId} on {st.host?.replace(/^https?:\/\//, '')} (key {st.hint}). <button type="button" className="text-primary-text underline" onClick={() => void act(async () => { setSt(await phDisconnect()); flash('PostHog disconnected; the key was removed from the extension'); })}>Disconnect</button></p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <Select label="Period" value={days} onChange={setDays} options={PERIODS} />
            <Text label="Conversion event (optional)" value={conv} onChange={setConv} placeholder="e.g. signed_up" hint="Counts sessions that had it" />
          </div>
          <Btn variant="primary" disabled={busy} onClick={() => void act(async () => {
            const rows = await phPages(Number(days), conv || undefined);
            if (!rows.length) throw new Error('No page views in that period.');
            addDataset({ name: `${st.sample ? 'PostHog sample data (made up)' : 'PostHog'} · last ${days} days`, source: 'posthog', days: Number(days), rows: rows.slice(0, 5000), skipped: 0, mapping: `sessions per path from $pageview${conv ? ` · converted: sessions with “${conv.trim()}”` : ' · no conversion event'}` });
            flash(`Imported ${rows.length} pages, ${total(rows).toLocaleString()} sessions`);
          })}>{busy ? 'Importing…' : 'Import page traffic'}</Btn>
        </>
      )}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
    </div>
  );
}

function Ga4({ flash }: { flash: (m: string) => void }) {
  const [client, setClient] = useState(gaClientId()), [cid, setCid] = useState('');
  const [props, setProps] = useState<GaProperty[] | null>(null), [prop, setProp] = useState(''), [days, setDays] = useState('30');
  const [err, setErr] = useState(''), [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } };
  return (
    <div className="space-y-2 rounded-md border border-border p-3 text-sm">
      <h3 className="text-sm font-semibold">Google Analytics 4</h3>
      {!client ? (
        <>
          <p className="text-subtle-foreground">Signing in with Google needs an OAuth client ID for this site. The owner of this copy can add one at build time (<code>VITE_GOOGLE_CLIENT_ID</code>), or paste one here: Google Cloud console → APIs &amp; Services → Credentials → OAuth client ID (Web application), with <code>{location.origin}</code> as an authorised JavaScript origin, and the Google Analytics Data and Admin APIs enabled.</p>
          <Text label="OAuth client ID" value={cid} onChange={setCid} placeholder="1234-abc.apps.googleusercontent.com" />
          <Btn onClick={() => { try { setGaClientId(cid); setClient(gaClientId()); } catch (e) { setErr((e as Error).message); } }}>Save client ID</Btn>
        </>
      ) : !props ? (
        <>
          <p className="text-subtle-foreground">Sign in with a Google account that can read your Analytics property. Access is read-only, lasts an hour and stays in this tab.</p>
          <Btn variant="primary" disabled={busy} onClick={() => void act(async () => { const p = await gaProperties(); setProps(p); setProp(p[0]?.id ?? ''); if (!p.length) throw new Error('This Google account has no Google Analytics 4 properties.'); })}>{busy ? 'Waiting for Google…' : 'Sign in with Google'}</Btn>
        </>
      ) : (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <Select label="Property" value={prop} onChange={setProp} options={props.map((p) => ({ value: p.id, label: `${p.name}${p.account ? ` (${p.account})` : ''}` }))} />
            <Select label="Period" value={days} onChange={setDays} options={PERIODS} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Btn variant="primary" disabled={busy || !prop} onClick={() => void act(async () => {
              const rows = await gaPages(prop, Number(days));
              if (!rows.length) throw new Error('No sessions in that period.');
              const p = props.find((x) => x.id === prop);
              addDataset({ name: `GA4 ${p?.name ?? prop} · last ${days} days`, source: 'ga4', days: Number(days), rows: rows.slice(0, 5000), skipped: 0, mapping: 'sessions per page path · converted: sessions × session key event rate' });
              flash(`Imported ${rows.length} pages, ${total(rows).toLocaleString()} sessions`);
            })}>{busy ? 'Importing…' : 'Import page traffic'}</Btn>
            <Btn variant="ghost" onClick={() => { void gaSignOut(); setProps(null); }}>{gaSignedIn() ? 'Sign out of Google' : 'Change account'}</Btn>
          </div>
        </>
      )}
      {err && <p role="alert" className="text-destructive-text">{err}</p>}
    </div>
  );
}
