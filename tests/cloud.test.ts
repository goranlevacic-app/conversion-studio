import { describe, it, expect, afterEach } from 'vitest';
import { FakeServer } from './fakeRemote';
import { syncProject, linkProject, adoptProject, hashOf, stable, readSyncState } from '../src/cloud/sync';
import { checkConfig } from '../src/cloud/config';
import { createProject, DEFAULT_PROJECT, setActiveProject } from '../src/project/store';
import { addDecision, readDecisions, moveDecision, removeDecision, addDataset, readDatasets } from '../src/decisions/store';
import { readFlows, FLOWS_KEY } from '../src/flows/store';
import { ADAPTERS, readSnapshots, PAGE_SNAPSHOTS_KEY } from '../src/cloud/kinds';
import { addToAudit, readIndex } from '../src/audit/pages';
import { collectFindings } from '../src/evidence/collect';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import m from './fixtures/audit/mobile.json';
import d from './fixtures/audit/desktop.json';

afterEach(() => { localStorage.clear(); });

/** Two browsers: each has its own localStorage contents. */
const devices = new Map<string, Record<string, string>>();
let current = '';
function on(name: string) {
  if (current) { const snap: Record<string, string> = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; snap[k] = localStorage.getItem(k)!; } devices.set(current, snap); }
  localStorage.clear();
  for (const [k, v] of Object.entries(devices.get(name) ?? {})) localStorage.setItem(k, v);
  current = name;
}
afterEach(() => { devices.clear(); current = ''; });
const finding = { key: 'audit:c1:contrast', source: { kind: 'audit' as const, refId: 'c1', label: 'Pricing' }, rule: 'contrast', title: 'Low contrast', category: 'text', severity: 'major' as const, evidence: 'measured' as const, problem: 'p', recommendation: 'r' };
const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';

describe('sync helpers', () => {
  it('hashes objects independent of key order and undefined fields', () => {
    expect(stable({ b: 1, a: [1, { d: 2, c: undefined }] })).toBe('{"a":[1,{"d":2}],"b":1}');
    expect(hashOf({ a: 1, b: 2 })).toBe(hashOf(JSON.parse('{"b":2,"a":1}')));
    expect(hashOf({ a: 1 })).not.toBe(hashOf({ a: 2 }));
  });
  it('accepts only browser-safe keys', () => {
    expect(checkConfig('nope', 'x')).toMatch(/project URL/);
    expect(checkConfig('http://abc.supabase.co', 'sb_publishable_x')).toMatch(/https/);
    expect(checkConfig('https://abc.supabase.co', 'sb_secret_123')).toMatch(/secret key/);
    const jwt = (role: string) => `eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ role })).replace(/=+$/, '')}.sig`;
    expect(checkConfig('https://abc.supabase.co', jwt('service_role'))).toMatch(/service-role/);
    expect(checkConfig('https://abc.supabase.co', jwt('anon'))).toBeNull();
    expect(checkConfig('https://abc.supabase.co', 'sb_publishable_abc')).toBeNull();
  });
});

describe('two devices sharing a project', () => {
  it('sends local objects, brings them to a teammate, and syncs changes and deletions both ways', async () => {
    const server = new FakeServer();
    const ana = server.user('ana@x.test'), ben = server.user('ben@x.test');
    const A = server.as(ana), B = server.as(ben);

    on('ana');
    const local = createProject('Acme');
    addDecision({ title: 'Raise contrast', findings: [finding] });
    const d2 = addDecision({ title: 'Shorter form', findings: [] });
    localStorage.setItem(FLOWS_KEY, JSON.stringify([{ id: 'f1', name: 'Signup', start: 'a', nodes: [], edges: [], projectId: local.id }, { id: 'f-other', name: 'Not shared', start: 'a', nodes: [], edges: [] }]));
    const cloud = await A.createProject('Acme');
    linkProject(local.id, cloud.id);
    let r = await syncProject(A, local.id);
    expect(r.sent).toBe(3); // two decisions and one flow; the first project's flow stays local
    expect([...server.items.values()].map((x) => x.kind).sort()).toEqual(['decision', 'decision', 'flow']);
    expect((server.items.values().next().value!.data as Record<string, unknown>).projectId).toBeUndefined();
    r = await syncProject(A, local.id);
    expect(r.sent).toBe(0);

    await A.invite(cloud.id, 'BEN@x.test', 'editor');
    on('ben');
    expect(await B.acceptInvites()).toEqual([cloud.id]);
    const benLocal = adoptProject((await B.listProjects())[0]);
    expect(benLocal).toBe(cloud.id);
    r = await syncProject(B, benLocal);
    expect(r.received).toBe(3);
    setActiveProject(benLocal);
    expect(readDecisions().filter((x) => x.projectId === benLocal).map((x) => x.title).sort()).toEqual(['Raise contrast', 'Shorter form']);
    expect(readFlows().map((f) => f.name)).toEqual(['Signup']);

    // Ben accepts one decision and deletes the other; Ana adds a dataset.
    const benD1 = readDecisions().find((x) => x.title === 'Raise contrast')!;
    expect(moveDecision(benD1.id, 'accepted', 'Agreed')).toBe(true);
    removeDecision(d2.id);
    r = await syncProject(B, benLocal);
    expect(r.sent).toBe(2);

    on('ana');
    addDataset({ name: 'GA4', mapping: '', rows: [{ path: '/', sessions: 10 }], skipped: 0 });
    r = await syncProject(A, local.id);
    expect(r).toMatchObject({ received: 1, removed: 1, conflicts: 0, sent: 1 });
    expect(readDecisions().map((x) => [x.title, x.status])).toEqual([['Raise contrast', 'accepted']]);
    expect(readDecisions()[0].projectId).toBe(local.id);

    on('ben');
    r = await syncProject(B, benLocal);
    expect(r.received).toBe(1);
    expect(readDatasets().map((x) => x.name)).toEqual(['GA4']);
  });

  it('keeps this device’s version when both changed, and a viewer can’t send', async () => {
    const server = new FakeServer();
    const ana = server.user('ana@x.test'), cid = server.user('cid@x.test');
    const A = server.as(ana), C = server.as(cid);
    on('ana');
    const local = createProject('Acme');
    const dec = addDecision({ title: 'v1', findings: [] });
    const cloud = await A.createProject('Acme');
    linkProject(local.id, cloud.id);
    await syncProject(A, local.id);
    await A.invite(cloud.id, 'cid@x.test', 'viewer');

    on('cid');
    await C.acceptInvites();
    const cLocal = adoptProject((await C.listProjects())[0]);
    await syncProject(C, cLocal);
    expect(readDecisions()).toHaveLength(1);
    setActiveProject(cLocal);
    addDecision({ title: 'from a viewer', findings: [] });
    const before = server.items.size;
    expect((await syncProject(C, cLocal)).held).toBe(1);
    expect(server.items.size).toBe(before);
    expect((await syncProject(C, cLocal)).held).toBe(1); // still held, still not sent
    await expect(C.push([{ project_id: cloud.id, kind: 'decision', id: 'x', data: {}, deleted: false }])).rejects.toThrow(/row-level security/);

    on('ana');
    moveDecision(dec.id, 'accepted');
    // Simulate a teammate editing the same decision: change it in the cloud directly.
    const row = [...server.items.values()].find((x) => x.kind === 'decision')!;
    await A.push([{ ...row, data: { ...(row.data as object), title: 'edited elsewhere' } }]);
    const r = await syncProject(A, local.id);
    expect(r.conflicts).toBe(1);
    expect(readDecisions()[0].status).toBe('accepted');
    expect(((([...server.items.values()].find((x) => x.kind === 'decision')!).data) as { status: string }).status).toBe('accepted');
  });

  it('shares audited pages as summaries, which give teammates the findings', async () => {
    const server = new FakeServer();
    const ana = server.user('ana@x.test'), ben = server.user('ben@x.test');
    const A = server.as(ana), B = server.as(ben);
    on('ana');
    const cap = await toCapture({ url: (d as { facts: { source: { url: string } } }).facts.source.url, shots: [m, d].map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);
    await addToAudit([cap]);
    const cloud = await A.createProject('Default');
    linkProject(DEFAULT_PROJECT, cloud.id);
    await syncProject(A, DEFAULT_PROJECT);
    const page = [...server.items.values()].find((x) => x.kind === 'page')!;
    expect(page.id).toBe(cap.id);
    const snap = page.data as { findings: unknown[]; overall: number; ref: { url: string }; scores: unknown[] };
    expect(snap.findings.length).toBeGreaterThan(5);
    expect(snap.ref.url).toBe(cap.url);
    expect(JSON.stringify(page.data).length).toBeLessThan(300000);
    expect(JSON.stringify(page.data)).not.toContain('base64,/9j'); // no screenshots, only an optional thumbnail

    await A.invite(cloud.id, 'ben@x.test', 'viewer');
    on('ben');
    await B.acceptInvites();
    const bl = adoptProject((await B.listProjects())[0]);
    await syncProject(B, bl);
    expect(readIndex().map((p) => [p.captureId, p.projectId])).toEqual([[cap.id, bl]]);
    expect(Object.keys(readSnapshots())).toEqual([cap.id]);
    const got = await collectFindings(bl);
    expect(got.sources.missing).toBe(0);
    expect(got.findings.filter((f) => f.source.kind === 'audit')).toHaveLength(snap.findings.length);
    expect(localStorage.getItem(PAGE_SNAPSHOTS_KEY)).toBeTruthy();
    expect(readSyncState()[bl].cloudId).toBe(cloud.id);
  });

  it('covers every kind the schema allows', () => {
    expect(ADAPTERS.map((a) => a.kind).sort()).toEqual(['cta', 'dataset', 'decision', 'experiment', 'flow', 'monitor', 'page', 'paywall', 'study']);
  });
});
