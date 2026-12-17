import { describe, it, expect } from 'vitest';
import { countFindings, isOpen, notCounted, severityLine } from '../src/evidence/counts';

const f = (key: string, severity: string) => ({ key, severity });
const list = [f('a', 'critical'), f('b', 'major'), f('c', 'minor'), f('d', 'minor'), f('e', 'info'), f('g', 'info'), f('h', 'major')];

describe('one definition of open findings', () => {
  it('open = not decided and not a note', () => {
    const c = countFindings(list, new Set(['h', 'g']));
    expect(c).toEqual({ total: 7, open: 4, decided: 2, notes: 1, critical: 1, major: 1, minor: 2 });
    expect(c.open + c.decided + c.notes).toBe(c.total);
  });
  it('a decided note counts as decided, not as a note', () => {
    expect(countFindings([f('e', 'info')], new Set(['e']))).toMatchObject({ decided: 1, notes: 0, open: 0 });
  });
  it('isOpen agrees with the count', () => {
    const decided = new Set(['a']);
    expect(list.filter((x) => isOpen(x, decided)).length).toBe(countFindings(list, decided).open);
  });
  it('says what was left out', () => {
    const c = countFindings(list, new Set(['h']));
    expect(severityLine(c)).toBe('1 critical · 1 major · 2 minor');
    expect(notCounted(c)).toBe('Not counted: 1 decided, 2 notes');
    expect(notCounted(countFindings([f('a', 'minor')], new Set()))).toBe('');
  });
});
