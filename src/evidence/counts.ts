// One definition of "open findings", used wherever the app shows a count: Overview, Decisions and Page audits.
// Open = not yet decided and not a note (notes need no action). Decided wins over note.
export interface FindingCounts { total: number; open: number; decided: number; notes: number; critical: number; major: number; minor: number }

export const OPEN_DEFINITION = 'Open findings are those not yet decided and not notes (notes need no action).';

export function countFindings(findings: readonly { key: string; severity: string }[], decided: { has(key: string): boolean }): FindingCounts {
  const c: FindingCounts = { total: findings.length, open: 0, decided: 0, notes: 0, critical: 0, major: 0, minor: 0 };
  for (const f of findings) {
    if (decided.has(f.key)) c.decided++;
    else if (f.severity === 'info') c.notes++;
    else { c.open++; if (f.severity === 'critical') c.critical++; else if (f.severity === 'major') c.major++; else c.minor++; }
  }
  return c;
}

export const isOpen = (f: { key: string; severity: string }, decided: { has(key: string): boolean }) => !decided.has(f.key) && f.severity !== 'info';

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;
/** "2 critical · 2 major · 22 minor" */
export const severityLine = (c: FindingCounts) => `${c.critical} critical · ${c.major} major · ${c.minor} minor`;
/** "Not counted: 2 decided, 6 notes", or '' when nothing is left out. */
export function notCounted(c: FindingCounts): string {
  const parts = [c.decided && `${c.decided} decided`, c.notes && n(c.notes, 'note')].filter(Boolean);
  return parts.length ? `Not counted: ${parts.join(', ')}` : '';
}
