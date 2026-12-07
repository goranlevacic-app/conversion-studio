// Citation evaluation of a real model on a fixed question set (skipped unless a model is configured):
//   AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai AI_KEY=… AI_MODEL=… npm run eval:ai
// Reports, per question and in total, how many claims cited evidence that contains them. Set AI_MIN
// (e.g. 0.9) to fail below that share.
import { describe, it, expect } from 'vitest';
import data from './fixtures/ai/eval.json';
import { remoteEngine, readAiSettings } from '../src/ai/engines';
import { messagesFor } from '../src/ai/assistant';
import { checkAnswer } from '../src/ai/check';
import { pick, type EvidenceItem } from '../src/ai/evidence';

const URL = process.env.AI_BASE_URL;
describe.skipIf(!URL)('AI citation evaluation', () => {
  it('answers the fixed questions with checked citations', async () => {
    const engine = remoteEngine({ ...readAiSettings(), engine: 'remote', provider: 'custom', baseUrl: URL!, model: process.env.AI_MODEL ?? '' }, process.env.AI_KEY ?? '');
    const items = data.evidence.map((e) => ({ ...e, ref: e.id, weight: 5 })) as EvidenceItem[];
    let claims = 0, passed = 0, rejected = 0;
    for (const q of data.questions) {
      const ev = pick(items, q);
      const answer = await engine.chat(messagesFor(q, ev), { maxTokens: 600 });
      const c = checkAnswer(answer, ev);
      claims += c.claims; passed += c.supported; if (c.verdict === 'rejected') rejected++;
      console.log(`\n## ${q}\n${answer}\n→ ${c.supported}/${c.claims} supported, ${c.verdict}${c.sentences.filter((s) => s.status !== 'supported' && s.status !== 'meta').map((s) => `\n   ✗ ${s.status}: ${s.text}`).join('')}`);
    }
    const share = claims ? passed / claims : 1;
    console.log(`\nTotal: ${passed}/${claims} claims supported (${(share * 100).toFixed(1)}%), ${rejected} of ${data.questions.length} answers withheld.`);
    if (process.env.AI_MIN) expect(share).toBeGreaterThanOrEqual(Number(process.env.AI_MIN));
  }, 600000);
});
