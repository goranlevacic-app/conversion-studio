# Conversion Studio for Figma

A Figma plugin that connects your Figma files with [Conversion Studio](https://goranlevacic-app.github.io/conversion-studio/).

| Tab | What it does |
|---|---|
| **Send to audit** | Sends the selected frames (sections expand into their frames; no selection = every frame on the page) to the app's **Audit** workspace. Figma renders each frame itself (`exportAsync`, 2× for phone-sized frames), so fonts, images, effects and vectors are exactly as designed, and the layer tree goes along: text styles, fills and strokes, corner radii, Auto Layout (direction, gap, padding, alignment, sizing), constraints, component instances with variant properties, and prototype links. Missing fonts are reported. *Open in Conversion Studio* opens the app and hands the data over with `postMessage` once the app answers (nothing goes through a server; the app asks before importing); *Download file instead* saves a `.csfigma.json` to import in the app. |
| **Import design** | Builds an app export (*Export → Figma plugin file*) as editable layers: a variable collection with Light and Dark modes, text styles, reusable components (button, plan card, feature row, badge, trust item, input, payment method), desktop and mobile paywall screens, every checkout step, a confirmation screen, a clickable prototype (plan → checkout steps → confirmation, with Back links), and every design decision as a **Dev Mode annotation** with its reasoning, trade-off and sources. |
| **Score selection** | Select any paywall or pricing frame. The plugin reads its text (plans, prices, trial, renewal terms, testimonials, payment methods…), pre-fills the audit questions, and you correct them. It then scores the design with the same engine as the app (13 dimensions, ethics check) and can add the top issues as Dev Mode notes. |
| **Tokens** | Two-way sync in the W3C design tokens format: export this file’s variables for the app (*Style → Import tokens*), or import the app’s token export into a “Conversion Studio tokens” variable collection. |
| **Code Connect** | Select a main component or component set and generate a `@figma/code-connect` mapping file (`*.figma.tsx`) from its text, boolean and variant properties. Publish with `npx figma connect publish`. |

## Install (Figma desktop app)

1. Download this folder (or the `conversion-studio-figma-plugin.zip` release) and unzip it.
2. In Figma: **Plugins → Development → Import plugin from manifest…** and choose `manifest.json`.
3. Run it from **Plugins → Development → Conversion Studio**.

The plugin has no network access. *Send to audit* passes data only to the Conversion Studio tab it opens (or a file you download). Development plugins run only for you; to share it with your team, publish it privately to your organisation from the same menu.

## Build from source

```bash
npm install
npm run build:figma      # bundles src/ → dist/code.js (includes the app’s scoring engine) and copies ui.html
npm run typecheck:figma  # type-checks against @figma/plugin-typings
```

The scoring engine is shared with the app (`../src/paywall`), so scores match exactly.

## Notes

- Scores are design-quality estimates from published research and standards, not measured conversion rates.
- “Score selection” reads text heuristically. Always review the pre-filled answers before scoring.
- If the design’s font isn’t installed, the builder uses Inter and says so.
