// Test-session management: study config, randomised assignment, counterbalancing, retention.

import type { Session, Study } from './types';
import { uid } from '../engine/defaults';

export const DEFAULT_CONSENT = `You're invited to take part in a short usability exercise (about 2 minutes).

• We record anonymous interaction events on this page only: timing, pointer position, clicks, scrolling, focus.
• We do NOT record what you type, your name, email, passwords, payment details or any other personal information. Don't enter real personal data in any field.
• Afterwards you can answer a few optional questions.
• Data stays in this browser and is deleted automatically after the retention period. You can stop at any time.`;

export function newStudy(variantIds: string[], scenario = 'banking'): Study {
  return {
    id: uid(), name: 'Behavioural study', scenario,
    task: 'You are looking for a new bank account. Explore this page and complete the action you consider appropriate.',
    variantIds, design: variantIds.length > 1 ? 'between' : 'between',
    flow: { steps: 2, fieldsPerStep: 2, requireAccount: false, validation: true },
    consent: DEFAULT_CONSENT, retentionDays: 30, survey: true, recordPointer: true, createdAt: Date.now(),
  };
}

/** Random integer from crypto when available (assignment must not be predictable). */
export function randInt(n: number) {
  try { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] % n; } catch { return Math.floor(Math.random() * n); }
}

export const participantCode = () => 'P-' + Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randInt(32)]).join('');

/** Balanced Latin square (Williams design) row for participant index i over n conditions. */
export function latinRow(n: number, i: number): number[] {
  const row: number[] = [];
  for (let j = 0, k = 0; j < n; j++) {
    const v = j % 2 === 0 ? k : n - k;
    if (j % 2 === 0) k++;
    row.push(v % n);
  }
  const shifted = row.map((v) => (v + i) % n);
  return n % 2 === 1 && Math.floor(i / n) % 2 === 1 ? shifted.reverse() : shifted;
}

/**
 * Returns the ordered list of variant ids a new participant will see.
 * between: one variant, least-filled arm first with random tie-break (keeps arms balanced, unpredictable).
 * within: all variants in a counterbalanced order.
 */
export function assign(study: Study, sessions: Session[]): string[] {
  const ids = study.variantIds;
  if (!ids.length) return [];
  const mine = sessions.filter((s) => s.studyId === study.id);
  if (study.design === 'within') {
    const participants = new Set(mine.map((s) => s.participant)).size;
    return latinRow(ids.length, participants).map((k) => ids[k]);
  }
  const counts = ids.map((id) => mine.filter((s) => s.variantId === id).length);
  const min = Math.min(...counts);
  const cands = ids.filter((_, i) => counts[i] === min);
  return [cands[randInt(cands.length)]];
}

export function purgeExpired(sessions: Session[], studies: Study[], now = Date.now()): Session[] {
  return sessions.filter((s) => {
    const st = studies.find((x) => x.id === s.studyId);
    const days = st?.retentionDays ?? 30;
    return now - s.startedAt < days * 86400000;
  });
}

export function validSession(x: any): x is Session {
  return x && typeof x === 'object' && typeof x.id === 'string' && Array.isArray(x.events) && typeof x.variantId === 'string' && typeof x.outcome === 'string';
}
