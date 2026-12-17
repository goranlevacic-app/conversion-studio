import { describe, it, expect } from 'vitest';
import { pixelFacts, parseAiVerdicts, screenReviewMarkdown, SCREEN_CHECKS } from '../src/audit/screenshot';

// 100×100: white background, a teal 30×20 button, a red 10×10 badge.
function image() {
  const w = 100, h = 100, d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = (y * w + x) * 4; let c = [255, 255, 255];
    if (x >= 10 && x < 40 && y >= 10 && y < 30) c = [15, 118, 110];
    if (x >= 60 && x < 70 && y >= 60 && y < 70) c = [220, 38, 38];
    d.set([...c, 255], o);
  }
  return { d, w, h };
}

describe('screenshot review', () => {
  it('measures colours and how empty the screen is', () => {
    const { d, w, h } = image(); const f = pixelFacts(d, w, h);
    expect(f.palette.map((p) => p.hex)).toEqual(['#ffffff', '#0f766e', '#dc2626']);
    expect(f.empty).toBeCloseTo(0.93, 2);
    expect(f.saturated).toBe(2);
    expect(f.busy).toBeGreaterThan(0);
  });
  it('reads an AI answer per check and labels it with the model', () => {
    const a = parseAiVerdicts('Sure: {"s-offer": {"verdict": "fail", "why": "No headline"}, "s-action": {"verdict": "maybe"}}', 'OpenAI · gpt-x');
    expect(a).toEqual({ 's-offer': { verdict: 'fail', note: 'No headline', by: 'AI: OpenAI · gpt-x' } });
    expect(parseAiVerdicts('no json', 'm')).toEqual({});
  });
  it('says what was measured, who judged, and what a picture can’t show', () => {
    const { d, w, h } = image();
    const md = screenReviewMarkdown({ id: 'x', name: 'App', createdAt: '2026-12-01T00:00:00Z', thumb: '', facts: pixelFacts(d, w, h), answers: { 's-offer': { verdict: 'pass', note: '', by: 'person' }, 's-action': { verdict: 'fail', note: 'two buttons', by: 'AI: m' } } });
    expect(md).toMatch(/Yes \(judged by a person\)/);
    expect(md).toMatch(/No \(judged by AI: m\): two buttons/);
    expect(md.match(/Not answered\./g)).toHaveLength(SCREEN_CHECKS.length - 2);
    expect(md).toMatch(/text contrast, sizes, accessibility, keyboard use and speed need the page itself/);
  });
});
