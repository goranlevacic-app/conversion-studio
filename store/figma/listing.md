# Figma Community listing — Conversion Studio

## Before publishing

Figma publishes a plugin under an id it issues. In the Figma desktop app choose **Plugins → Development → New plugin…**, copy the id it creates into `figma-plugin/manifest.json` (replacing `conversion-studio-local`), run `npm run build`, then publish from **Plugins → Development → Conversion Studio → Publish**.

## Listing

- **Name:** Conversion Studio
- **Tagline:** Audit frames for UX, accessibility and conversion, then bring the fixes back.
- **Tags:** accessibility, ux audit, design review, contrast, design tokens, conversion
- **Support contact:** https://github.com/goranlevacic-app/conversion-studio/issues
- **Images:** `cover.png` (1920×960), `icon.png` (128×128)
- **Network access:** none (the manifest declares `"allowedDomains": ["none"]`). The reason field is not needed.

### Description

Audit your frames the way Conversion Studio audits live pages, then bring the results back into Figma.

Send to audit: select frames or a section and send them to the free Conversion Studio web app. Figma renders them exactly as designed; their layers go along (text styles, colours, Auto Layout, constraints, component variants and prototype links). Frames with the same name at different widths are compared as one page.

You get findings across 12 categories, each marked measured or judgement, with the rule or research behind it: contrast, text size, tap targets, hierarchy, spacing, components, content, and conversion patterns for pricing and checkout screens.

Bring the audit back: each frame gets its findings as Dev Mode annotations, and an optimised copy appears next to it with the fixes that can be computed (contrast, minimum text size, tap targets, 4px spacing). Your originals are not changed apart from their notes.

Also included: build a design from Conversion Studio, score a selection, import and export design tokens, and Code Connect snippets.

Privacy: the plugin has no network access. Frames go only to the Conversion Studio tab it opens, or to a file you save.
