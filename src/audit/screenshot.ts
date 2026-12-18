// Reviewing a screenshot: for screens that can't be captured (an app, a page behind a sign-in, a
// competitor's mock-up). A picture has no code, so almost nothing on it can be measured: the colours
// and how much of the screen is empty or busy can, and are labelled Measured. Everything else is a
// judged checklist answered by a person, or by an AI model that can read images (labelled as such).

export interface PixelFacts {
  width: number; height: number;
  /** The most used colours, merged when they look the same (ΔE < 6), with their share of the screen. */
  palette: { hex: string; share: number; saturated: boolean }[];
  /** Distinct saturated colours covering at least 0.5% of the screen. */
  saturated: number;
  /** Share of the screen in the background colour (the most used one). */
  empty: number;
  /** Share of pixels on a strong edge: a rough measure of how busy the screen is. */
  busy: number;
}

const lab = (r: number, g: number, b: number) => {
  const f = (v: number) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const [R, G, B] = [f(r), f(g), f(b)];
  const x = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047, y = R * 0.2126 + G * 0.7152 + B * 0.0722, z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const t = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  return [116 * t(y) - 16, 500 * (t(x) - t(y)), 200 * (t(y) - t(z))];
};
const dE = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** Measures a screenshot's pixels (RGBA, as from a canvas). Pure, so it runs in tests. */
export function pixelFacts(data: Uint8ClampedArray, width: number, height: number): PixelFacts {
  const n = width * height;
  // Count colours on a 5-bit-per-channel grid, then merge buckets that look the same.
  const buckets = new Map<number, { r: number; g: number; b: number; c: number }>();
  for (let i = 0; i < n; i++) {
    const o = i * 4; if (data[o + 3] < 128) continue;
    const k = ((data[o] >> 3) << 10) | ((data[o + 1] >> 3) << 5) | (data[o + 2] >> 3);
    const e = buckets.get(k); if (e) { e.r += data[o]; e.g += data[o + 1]; e.b += data[o + 2]; e.c++; } else buckets.set(k, { r: data[o], g: data[o + 1], b: data[o + 2], c: 1 });
  }
  const sorted = [...buckets.values()].map((x) => ({ r: x.r / x.c, g: x.g / x.c, b: x.b / x.c, c: x.c })).sort((a, b) => b.c - a.c).slice(0, 400);
  const groups: { r: number; g: number; b: number; c: number; lab: number[] }[] = [];
  for (const x of sorted) {
    const l = lab(x.r, x.g, x.b), g = groups.find((y) => dE(y.lab, l) < 6);
    if (g) g.c += x.c; else groups.push({ ...x, lab: l });
  }
  const total = groups.reduce((s, g) => s + g.c, 0) || 1;
  groups.sort((a, b) => b.c - a.c);
  const chroma = (g: { r: number; g: number; b: number }) => (Math.max(g.r, g.g, g.b) - Math.min(g.r, g.g, g.b)) / 255;
  const palette = groups.slice(0, 12).map((g) => ({ hex: hex(g.r, g.g, g.b), share: g.c / total, saturated: chroma(g) >= 0.25 }));
  const saturated = groups.filter((g) => chroma(g) >= 0.25 && g.c / total >= 0.005).length;
  // Strong edges: luminance difference with the right and lower neighbours.
  const lum = (o: number) => 0.2126 * data[o] + 0.7152 * data[o + 1] + 0.0722 * data[o + 2];
  let edges = 0, seen = 0;
  // Every other pixel, against the pixel two along and two down, so no boundary falls between samples.
  for (let y = 0; y < height - 2; y += 2) for (let x = 0; x < width - 2; x += 2) {
    const o = (y * width + x) * 4; seen++;
    if (Math.abs(lum(o) - lum(o + 8)) > 40 || Math.abs(lum(o) - lum(o + width * 8)) > 40) edges++;
  }
  return { width, height, palette, saturated, empty: groups[0] ? groups[0].c / total : 0, busy: seen ? edges / seen : 0 };
}

export type Verdict = 'pass' | 'fail' | 'unsure';
export interface JudgedCheck { id: string; question: string; how: string }
/** The judged checks a screenshot allows: the same questions the audit's judged rules ask of a page. */
export const SCREEN_CHECKS: JudgedCheck[] = [
  { id: 's-offer', question: 'Is it clear what is offered and for whom, without scrolling?', how: 'Cover the screen after five seconds: can you say the offer and the audience?' },
  { id: 's-action', question: 'Is there one main action that stands out from the rest?', how: 'Squint: one button should be the most prominent thing to press.' },
  { id: 's-rivals', question: 'Do other buttons or links avoid competing with the main action?', how: 'Count elements styled like the main button; more than one is competition.' },
  { id: 's-hierarchy', question: 'Does the order of attention match the order you want (heading, value, action)?', how: 'Note what you look at first, second and third.' },
  { id: 's-trust', question: 'Is there a reason to trust it near the action (guarantee, reviews, security, cancel anytime)?', how: 'Look within a short distance of the main action.' },
  { id: 's-price', question: 'If prices are shown: are they easy to compare, with the total and the period clear?', how: 'Can you say what you would pay, and how often?' },
  { id: 's-copy', question: 'Are labels specific (say what happens), not generic (“Submit”, “Click here”)?', how: 'Read each button label on its own.' },
  { id: 's-consistency', question: 'Are similar things styled the same (buttons, cards, headings)?', how: 'Compare elements of the same kind.' },
];

export interface ScreenAnswer { verdict: Verdict; note: string; by: 'person' | string }
export interface ScreenReview { id: string; projectId?: string; name: string; createdAt: string; thumb: string; facts: PixelFacts; answers: Record<string, ScreenAnswer>; archived?: boolean; updatedAt?: string }

/** Reads an AI model's answer: one JSON object per check id, {"verdict":"pass|fail|unsure","why":"…"}. */
export function parseAiVerdicts(text: string, model: string): Record<string, ScreenAnswer> {
  const m = /\{[\s\S]*\}/.exec(text); if (!m) return {};
  let o: unknown; try { o = JSON.parse(m[0]); } catch { return {}; }
  const out: Record<string, ScreenAnswer> = {};
  for (const c of SCREEN_CHECKS) {
    const v = (o as Record<string, { verdict?: unknown; why?: unknown }>)[c.id];
    if (!v || !['pass', 'fail', 'unsure'].includes(String(v.verdict))) continue;
    out[c.id] = { verdict: v.verdict as Verdict, note: String(v.why ?? '').slice(0, 300), by: `AI: ${model}` };
  }
  return out;
}

export const AI_PROMPT = `You are reviewing a screenshot of a web or app screen for conversion and usability. Judge only what is visible. For each check, answer pass, fail or unsure, with one short sentence why. Answer with JSON only, one key per check id: {"<id>": {"verdict": "pass|fail|unsure", "why": "…"}}.\nChecks:\n${SCREEN_CHECKS.map((c) => `${c.id}: ${c.question}`).join('\n')}`;

export function screenReviewMarkdown(r: ScreenReview): string {
  const f = r.facts, pct = (x: number) => `${Math.round(x * 100)}%`;
  const L = [`# Screenshot review: ${r.name}`, '', `${f.width}×${f.height}px · reviewed ${new Date(r.createdAt).toLocaleDateString()} in Conversion Studio.`, 'A screenshot has no code, so only its pixels are measured; every other check is judged, and says by whom.', '', '## Measured from the pixels', '',
    `- Background colour covers ${pct(f.empty)} of the screen.`, `- ${f.saturated} saturated colour${f.saturated === 1 ? '' : 's'} cover at least 0.5% each (more than 5 tends to look busy).`, `- ${pct(f.busy)} of the screen is on a strong edge (a rough measure of how busy it is).`,
    `- Main colours: ${f.palette.slice(0, 8).map((p) => `${p.hex} ${pct(p.share)}`).join(', ')}.`, '', '## Judged', ''];
  for (const c of SCREEN_CHECKS) { const a = r.answers[c.id]; L.push(`- **${c.question}** ${a ? `${a.verdict === 'pass' ? 'Yes' : a.verdict === 'fail' ? 'No' : 'Not sure'} (judged by ${a.by === 'person' ? 'a person' : a.by})${a.note ? `: ${a.note}` : ''}` : 'Not answered.'}`); }
  L.push('', 'Not checked on a screenshot: text contrast, sizes, accessibility, keyboard use and speed need the page itself. Capture it in Page audits when you can.');
  return L.join('\n');
}
