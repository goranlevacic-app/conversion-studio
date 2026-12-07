// The project assistant: picks the evidence for a question, asks the model to answer only from it with
// a citation after every claim, checks the answer, and keeps a record (with people's feedback) so its
// citation precision can be measured.
import { persist } from '../lib/persist';
import { projectEvidence, pick, evidenceBlock, type EvidenceItem } from './evidence';
import { checkAnswer, type Checked } from './check';
import type { Engine, ChatMessage } from './engines';

export const SYSTEM = `You answer questions about one design and conversion project, using ONLY the evidence listed in the user's message.
Rules:
- After every sentence that states a fact, put the id of the evidence it comes from in square brackets, e.g. [F3] or [F3, T2].
- Use only ids from the list. Never invent findings, numbers, pages or results. Copy numbers exactly as they appear in the evidence.
- If the evidence doesn't answer the question, say "The evidence doesn't cover this." and say what would (for example a page audit, traffic data or a test).
- Recommendations must come from the evidence's own recommendations; say which finding they come from.
- Be brief: at most 8 sentences, plain language, no headings, no preamble.`;

export function messagesFor(question: string, evidence: EvidenceItem[]): ChatMessage[] {
  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: `Evidence:\n${evidenceBlock(evidence)}\n\nQuestion: ${question.trim()}` },
  ];
}

export interface Feedback { sentence: number; ok: boolean }
export interface AnswerRecord {
  id: string; projectId: string; at: string;
  question: string; answer: string; model: string; remote: boolean;
  evidence: EvidenceItem[]; check: Checked;
  feedback: Feedback[];
}
const KEY = 'conversion-studio/ai/answers/v1';
export const ANSWERS_EVENT = 'cs:ai-answers';
export const readAnswers = (): AnswerRecord[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const write = (list: AnswerRecord[]) => { persist(KEY, JSON.stringify(list.slice(0, 60))); window.dispatchEvent(new CustomEvent(ANSWERS_EVENT)); };
export const removeAnswer = (id: string) => write(readAnswers().filter((a) => a.id !== id));
export function setFeedback(id: string, sentence: number, ok: boolean | null) {
  write(readAnswers().map((a) => (a.id === id ? { ...a, feedback: [...a.feedback.filter((f) => f.sentence !== sentence), ...(ok === null ? [] : [{ sentence, ok }])] } : a)));
}

export async function ask(engine: Engine, projectId: string, question: string, o: { onToken?: (t: string) => void; signal?: AbortSignal; items?: EvidenceItem[] } = {}): Promise<AnswerRecord> {
  const all = o.items ?? await projectEvidence(projectId);
  const evidence = pick(all, question);
  const answer = evidence.length
    ? await engine.chat(messagesFor(question, evidence), { onToken: o.onToken, signal: o.signal, maxTokens: 600 })
    : 'The evidence doesn’t cover this: the project has no audited pages, flows, decisions, experiments or data yet.';
  const rec: AnswerRecord = { id: Math.random().toString(36).slice(2, 10), projectId, at: new Date().toISOString(), question: question.trim(), answer: answer.trim(), model: engine.label, remote: engine.remote, evidence, check: checkAnswer(answer, evidence), feedback: [] };
  write([rec, ...readAnswers()]);
  return rec;
}

/**
 * How well answers cite their evidence. Automatic: the share of claims that passed the check.
 * Reviewed: of the cited sentences a person looked at, the share whose citation really supported them.
 */
export function precision(list = readAnswers()) {
  const claims = list.reduce((n, a) => n + a.check.claims, 0), passed = list.reduce((n, a) => n + a.check.supported, 0);
  const reviewed = list.flatMap((a) => a.feedback), ok = reviewed.filter((f) => f.ok).length;
  return { answers: list.length, claims, passed, automatic: claims ? passed / claims : null, reviewed: reviewed.length, confirmed: ok, reviewedPrecision: reviewed.length ? ok / reviewed.length : null, rejected: list.filter((a) => a.check.verdict === 'rejected').length };
}
