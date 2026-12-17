import { describe, it, expect, afterEach } from 'vitest';
import { setRemote } from '../src/cloud/session';
import { emailAlert, MONITOR_ALERT } from '../src/monitor/scheduler';
import type { Remote } from '../src/cloud/remote';

afterEach(() => setRemote(null, null));

describe('monitor alert emails', () => {
  it('sends the regressions to the signed-in user', async () => {
    const sent: unknown[] = [];
    setRemote({ alerts: { ready: async () => true, send: async (a: unknown) => { sent.push(a); return 'me@example.test'; } } } as unknown as Remote, { id: 'u1', email: 'me@example.test' } as never);
    expect(await emailAlert({ title: 'Pricing', url: 'https://shop.example/pricing' }, ['Score 82 → 74'])).toBe('me@example.test');
    expect(sent[0]).toMatchObject({ page: 'Pricing', url: 'https://shop.example/pricing', lines: ['Score 82 → 74'] });
  });
  it('says so in the app instead of failing silently', async () => {
    const said: string[] = []; const on = (e: Event) => said.push((e as CustomEvent).detail); window.addEventListener(MONITOR_ALERT, on);
    expect(await emailAlert({ title: 'Pricing', url: 'x' }, ['a'])).toBeNull();
    setRemote({ alerts: { ready: async () => true, send: async () => { throw new Error('Daily limit reached'); } } } as unknown as Remote, { id: 'u1', email: 'me@example.test' } as never);
    expect(await emailAlert({ title: 'Pricing', url: 'x' }, ['a'])).toBeNull();
    window.removeEventListener(MONITOR_ALERT, on);
    expect(said).toEqual(['Pricing: no email sent (sign in to get alerts by email)', 'Pricing: the alert email wasn’t sent (Daily limit reached)']);
  });
});
