# CTA Intelligence Lab

Design, simulate, evaluate and test calls-to-action **in context**: the right CTA, for the right person, in the right place, at the right moment.

> Scores are **heuristic design assessments** built from WCAG 2.2, platform guidelines and published usability research.
> They are not conversion predictions. Only controlled experiments with your users show real impact.

## Run

```bash
npm install
npm run dev        # local dev server
npm test           # 62 unit + component tests (vitest)
npm run build      # type-check + single-file production build → dist/index.html
```

Stack: React 18 · TypeScript (strict) · Tailwind CSS 3 · Vite · Vitest + Testing Library. No runtime dependencies besides React.

## What it does

| Area | Where |
|---|---|
| Visual, copy, interaction, context and trigger configuration (basic / advanced disclosure) | `components/ConfigPanel.tsx` |
| 12 realistic scenarios + custom screenshot upload, 3 viewports, light/dark, editable content | `scenarios/scenarios.tsx`, `components/Simulator.tsx` |
| Session simulator: clock, scroll, inactivity, journeys, exit intent, events, AND/OR conditions, delay, duration, frequency cap, dismiss/snooze, priority | `engine/triggers.ts` |
| Full interaction lifecycle: hover, press, focus, disabled, loading, success, error, confirmation, aria-live, post-activation "what happens next" | `components/CTAButton.tsx` |
| Weighted, transparent scoring (8 categories, editable weights) | `engine/scoring.ts`, `engine/rules.ts` |
| WCAG 2.2 checks with one-click fixes | `engine/accessibility.ts` |
| Copy analysis + purpose-aware alternative labels | `engine/copy.ts` |
| 5W1H contextual advisor | `engine/advisor.ts` |
| A/B comparison with diffs; experiment planner (sample size, Bonferroni, duration); results analysis (z-test, CI, SRM, guarded verdict) | `components/Workspace.tsx`, `engine/stats.ts` |
| Rule-based natural-language generator and refinement | `engine/generator.ts` |
| Export: HTML/CSS, React TSX, Tailwind, DTCG tokens, CSS variables, SVG, PNG, config JSON, a11y / evaluation / A/B / dev-spec reports | `engine/export.ts` |
| Projects, variants, undo/redo, presets & saved components, import/export (localStorage only) | `App.tsx`, `lib/storage.ts` |

## Behaviour lab (Decision Intelligence & Behavioural Testing)

| Area | Where |
|---|---|
| Event recorder (performance.now, IntersectionObserver, hidden-tab exclusion, approach/near-miss/pause detection) | `behavior/tracker.ts` |
| Per-session metrics & aggregates (time to visibility/hover/click/completion, hesitation proxies, errors, reversals) | `behavior/metrics.ts` |
| Statistics: geometric mean (n<25) / bootstrap median, Wilson, Mann–Whitney U, Fisher exact, t-CI | `behavior/bstats.ts` |
| Decision Factor model (45 factors, 5 categories) + Decision Friction Index (7 dimensions, custom weights) | `behavior/factors.ts` |
| Principles: Fitts (ID, personal calibration), Hick–Hyman, CLT, SDT, Fogg, choice architecture, fluency, recognition, progressive disclosure, trust & risk | `behavior/principles.ts` |
| What-if analysis with trade-offs | `behavior/whatif.ts` |
| Recommendations (problem, evidence by data type, factors, improvement, benefit, trade-offs, sources, confidence, before/after) | `behavior/recommend.ts` |
| Studies: consent, retention, between-subject balanced randomisation, within-subject balanced Latin square | `behavior/study.ts` |
| Reports: Markdown, PDF (jsPDF), sessions CSV, event-log CSV, re-importable JSON, design-rationale appendix | `behavior/report.ts` |
| UI: factor simulator, participant runner, dashboard, timeline replay, behavioural A/B, learning exercises | `components/behavior/*` |

Data types are always labelled: **measured**, **participant-reported**, **research-based calculation**, **heuristic**, **simulated**.
No participant data is ever generated; every measured number comes from someone completing the task.
Pointer movement and hover are behavioural proxies, not evidence of attention (Huang, White & Buscher, CHI 2012).
The Decision Friction Index is a transparent heuristic, not a validated psychological measurement.

**Multi-device studies:** sessions are stored in the browser that ran them. Run the standalone HTML on other devices, export the JSON, and import it into the main project.

## Scoring methodology

1. Each rule inspects a config and may emit a `Finding` with a **fixed deduction**, a severity, an **evidence level** and source ids.
2. Each category starts at 100 and subtracts its deductions (floor 0).
3. Overall = Σ(score × weight) / Σ weight. Default weights: hierarchy, copy, context, accessibility 15% each; placement, interaction, trigger, trust 10% each.
4. A critical accessibility or trust finding caps the overall score at 69.

Evidence levels: **standard** (WCAG), **research** (NN/g, Baymard, FTC, academic), **convention** (Apple HIG, Material, common practice), **hypothesis** (needs testing). No conversion statistics are used or invented.

## Extending

- **Add a rule:** `registerRule((c) => c.copy.label.includes('…') ? { …Finding } : null)` from `engine/rules.ts`, or add it to one of the rule arrays. It automatically appears in scores, recommendations and reports.
- **Update research:** edit `src/data/sources.ts`. Rules cite sources by id, so URL or note changes propagate everywhere. A test fails if a rule cites an unknown id.
- **Knowledge tables:** `PLACEMENT_FIT` and `JOURNEY_FIT` in `engine/rules.ts` encode convention-level fit between purpose, placement and journey stage.

## AI provider (optional)

The generator is deterministic and local (`ruleBasedProvider`). To use an LLM, implement `GeneratorProvider` from `engine/generator.ts`:

```ts
const llmProvider: GeneratorProvider = {
  async generate(prompt) { /* call your API, return GenerationResult (validate with evaluate()) */ },
  async refine(instruction, current) { /* return { config, changes } */ },
};
```

Keep API keys on a server you control; never ship them in the client bundle.

## Privacy

Everything runs in the browser. Projects, presets and settings live in `localStorage`. No analytics, no network calls, no personal data collected.

## Sources

See the in-app **Sources** tab or `src/data/sources.ts` (WCAG 2.2 Understanding documents, Apple HIG, Material Design, Nielsen Norman Group, Baymard Institute, Google Search Central, FTC "Bringing Dark Patterns to Light", Mathur et al. 2019, deceptive.design, Trustmary, Kohavi et al. 2020).
