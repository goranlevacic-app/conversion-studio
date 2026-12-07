// Checks a model's answer against the evidence it was given, sentence by sentence. The app shows only
// what passes; anything else is marked, and an answer that is mostly unsupported is not shown at all.
//   supported  cites at least one evidence id it was given, and every number in it appears in what it cites
//   uncited    makes a claim without citing anything
//   wrong-id   cites an id that wasn't in the evidence
//   number     contains a number that none of its cited items contain
//   meta       says the evidence doesn't cover something, or is a short heading (allowed without a citation)
import type { EvidenceItem } from './evidence';

export type SentenceStatus = 'supported' | 'uncited' | 'wrong-id' | 'number' | 'meta';
export interface CheckedSentence { text: string; status: SentenceStatus; cites: string[]; detail?: string }
export interface Checked { sentences: CheckedSentence[]; claims: number; supported: number; verdict: 'ok' | 'partial' | 'rejected' }

const CITE = /\[([A-Z]\d{1,3})(?:\s*,\s*([A-Z]\d{1,3}))*\]/g;
const META = /\b(no evidence|not (in|covered by) the evidence|the evidence (does not|doesn['’]t) (show|say|cover|include|answer|mention)|i (do not|don['’]t) have|there (is|are) no (data|evidence|findings?|experiments?|decisions?)|not enough (data|evidence)|no (data|findings?) (about|on|for))\b/i;

/** Splits text into sentences, keeping citations that follow a full stop with their sentence. */
export function sentences(text: string): string[] {
  const out: string[] = [];
  for (const block of text.replace(/\r/g, '').split(/\n+/)) {
    // Decimals (19.68) and abbreviations shouldn't end a sentence: protect their dots while splitting.
    const b = block.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').replace(/(\d)\.(\d)/g, '$1\u0000$2').trim();
    if (!b) continue;
    const parts = b.match(/[^.!?]+(?:[.!?]+(?:\s*\[[A-Z0-9,\s]+\])*|$)/g) ?? [b];
    let carry = '';
    for (const p of parts) {
      const s = (carry + p).trim();
      // "e.g." and decimals like 3.5% shouldn't end a sentence.
      if (/\b(e\.g|i\.e|vs|approx)\.$/i.test(s)) { carry = s + ' '; continue; }
      carry = '';
      if (s) out.push(s.replace(/\u0000/g, '.'));
    }
    if (carry.trim()) out.push(carry.trim().replace(/\u0000/g, '.'));
  }
  return out;
}

/** Numbers that carry meaning: 3, 3.5, 12,000, 45%, 1.2 s. Years and evidence ids are ignored. */
export function numbersIn(s: string): string[] {
  const clean = s.replace(CITE, ' ').replace(/\b[A-Z]\d{1,3}\b/g, ' ');
  return (clean.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, '')).filter((n) => !/^(19|20)\d\d$/.test(n) && n !== '1' && n !== '0');
}
const norm = (t: string) => t.replace(/(\d),(\d)/g, '$1$2');
const hasNumber = (text: string, n: string) => {
  const t = norm(text);
  if (new RegExp(`(^|[^\\d.])${n.replace('.', '\\.')}(?![\\d])`).test(t)) return true;
  // 3.50 vs 3.5, 16% vs 16.0%
  const v = Number(n);
  return (t.match(/\d+(?:\.\d+)?/g) ?? []).some((x) => Math.abs(Number(x) - v) < 1e-9);
};

export function checkAnswer(answer: string, evidence: EvidenceItem[]): Checked {
  const byId = new Map(evidence.map((e) => [e.id, e]));
  const out: CheckedSentence[] = [];
  for (const text of sentences(answer)) {
    const cites = [...text.matchAll(CITE)].flatMap((m) => m[0].slice(1, -1).split(/\s*,\s*/));
    if (!cites.length) {
      out.push({ text, cites, status: META.test(text) || /:$/.test(text) ? 'meta' : 'uncited' });
      continue;
    }
    const bad = cites.filter((c) => !byId.has(c));
    if (bad.length) { out.push({ text, cites, status: 'wrong-id', detail: `Cites ${bad.join(', ')}, which wasn’t in the evidence.` }); continue; }
    const pool = cites.map((c) => byId.get(c)!.text).join(' ');
    const missing = numbersIn(text).filter((n) => !hasNumber(pool, n));
    out.push(missing.length ? { text, cites, status: 'number', detail: `${missing.join(', ')} isn’t in ${cites.join(', ')}.` } : { text, cites, status: 'supported' });
  }
  const claims = out.filter((s) => s.status !== 'meta').length;
  const supported = out.filter((s) => s.status === 'supported').length;
  const verdict = claims === 0 ? (out.length ? 'ok' : 'rejected') : supported === claims ? 'ok' : supported / claims >= 0.5 ? 'partial' : 'rejected';
  return { sentences: out, claims, supported, verdict };
}
