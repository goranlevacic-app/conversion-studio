import { describe, it, expect } from 'vitest';
import { rank, moves, deviceWeight, classOf, BASELINE, PRESETS } from '../src/decisions/scenario';
import type { Finding } from '../src/evidence/finding';

const f = (key: string, o: Partial<Finding> = {}): Finding => ({ key, source: { kind: 'audit', refId: 'c', label: 'Page' }, rule: key, title: key, category: 'ux', severity: 'major', evidence: 'measured', problem: '', recommendation: '', urls: ['https://x.test/'], ...o });
const set = { id: 's', name: 'GA4', importedAt: '', mapping: '', skipped: 0, days: 30, rows: [{ path: '/', sessions: 30000, conversions: 900 }, { path: '/pricing', sessions: 3000, conversions: 60 }] };

describe('scenario explorer', () => {
  it('classes devices, including custom sizes', () => {
    expect([classOf('m390'), classOf('t768'), classOf('d1440'), classOf('custom-360x800'), classOf('custom-900x700')]).toEqual(['phone', 'tablet', 'desktop', 'phone', 'tablet']);
  });
  it('weighs findings by the share of visitors on the devices they were seen at', () => {
    const phone = f('phone-only', { devices: ['m390'] });
    expect(deviceWeight(phone, BASELINE)).toBe(1);
    expect(deviceWeight(phone, PRESETS[1])).toBeCloseTo(0.7);
    expect(deviceWeight(f('all'), PRESETS[1])).toBe(1);
    expect(deviceWeight(f('both', { devices: ['m390', 'd1440'] }), PRESETS[2])).toBeCloseTo(0.95);
  });
  it('reorders the backlog and says how long a test would take', () => {
    const list = [f('desktop', { devices: ['d1440'] }), f('phone', { devices: ['m390'] }), f('judged', { evidence: 'convention', severity: 'critical' }), f('pricing', { urls: ['https://x.test/pricing'] })];
    const base = rank(list, [set], BASELINE), phones = rank(list, [set], PRESETS[1]);
    expect(base.map((r) => r.finding.key)).toEqual(['judged', 'desktop', 'phone', 'pricing']);
    expect(phones.map((r) => r.finding.key)).toEqual(['judged', 'phone', 'desktop', 'pricing']);
    const m = moves(base, phones);
    expect(m.get('phone')).toEqual({ key: 'phone', from: 3, to: 2 });
    const r = phones.find((x) => x.finding.key === 'phone')!;
    expect(r.sessionsPerDay).toBeCloseTo(700);
    expect(r.testDays).toBeGreaterThan(7);
    expect(rank(list, [set], { ...PRESETS[1], traffic: 4 }).find((x) => x.finding.key === 'phone')!.testDays!).toBeLessThan(r.testDays!);
    expect(rank(list, [set], PRESETS[4]).map((x) => x.finding.key)).not.toContain('judged');
    expect(rank(list, [], BASELINE)[0].testDays).toBeNull();
  });
});
