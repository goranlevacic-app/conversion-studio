# Conversion Studio

Design, evaluate and test **paywalls, checkouts and calls-to-action**. Every design decision is explained: why it matters, which principles apply, what to improve, the trade-offs, the evidence level and the sources. Includes an ethics check for deceptive patterns.

**Live app:** https://goranlevacic-app.github.io/conversion-studio/

First-time visitors see a short landing page (value, pictures of the app, how findings are labelled, privacy) with two ways in: **Explore a sample project** (`#/sample`) and **Open the app** (`#/start`). Anyone who has used the app goes straight in. The single-file build leaves the landing page out.

The sidebar follows the work:

- **Audit**: Page audits, Analyses (the library), Design analysis, Design System, User flows.
- **Build**: Paywall & Checkout (Design · Strategy · Compare · Test) and CTA Studio.
- **Decide**: Decisions (backlog, decisions, experiments, scenarios, data) and Reports.
- **Learn** sits with Help and Settings: principles, exercises, rule accuracy and prediction accuracy.

### One loop (roadmap phase 2)

- **Navigation follows the work.** Overview; *Review*: Page audits, Analyses, User flows, Compare; *Decide and prove*: Decisions, Prove, Reports. Tools a finding opens (Paywall & Checkout, CTA Studio, Design System) sit lower down with Learn, Help and Settings.
- **One review per page.** *Issues* and *Design analysis* are two tabs of the same review (the switch at the top left keeps the page you're on); Design analysis no longer has its own sidebar entry.
- **Compare** (`src/audit/compare.ts`, `components/compare/`). Any analysis against another: the same page's earlier capture (picked by default), another of your pages, or a **reference page** (someone else's, marked from Page audits → Analysis or from Analyses; never counted in your totals, backlog or reports). Shows both first screens, the overall scores and their difference with the project's weights, the twelve areas side by side, and the problems only on one side or on both. The Overview's page list shows each page's change since its earlier capture ("+6 since 2 Dec").
- **Instant review, no install** (`startGuest` in `src/cloud/session.ts`, `supabase/migrations/0005_guest_capture.sql`). Without the extension and without an account, *Review it now, no account needed* opens a temporary guest session and captures the page on the hosted browser at a desktop and a phone size. The database limits guests to 2 sizes, 1 at a time, 2 a day each, and 150 a day for all guests together. A guest session is not an account: no sync, sharing or email.
- **Prove** (`src/decisions/proof.ts`, `components/prove/`). Every shipped decision with two questions: *is the fix live?* (a re-check of the live page as it is, without canvas edits, after the ship date: *Confirmed live*, *Still found*, *Fixed on the canvas only*, *Not re-checked since it shipped*) and *did the metric move?* (the linked A/B test, or a before/after measurement created from here and filled from PostHog or by hand, with its significance test: *Improved*, *Worse*, *No detectable change*, *Not enough data yet*). Monitoring and the history of re-checks are here too.

### Focus and trust (roadmap phase 1)

From the [product improvement report](https://claude.ai/artifact/K8mHo6Q1UjBKrtXzmMz85y): earn trust in the findings and turn a long list into a few actions.

- **What the project is for.** New projects (and *Rename or set goal and audience…*) ask what the pages should make people do (sign-ups, purchases, paid subscriptions, leads, product use, reading), where visitors come from (phones, computers, both) and, optionally, who they are. The answer re-ranks findings and, while weights are still balanced, picks the matching score weights. It never hides a finding or changes a measurement (`src/project/goal.ts`). The Overview asks once until it is set.
- **Fix these first.** On the Overview and at the top of a page's issue list: three findings ranked by severity × evidence × how quick the fix is × relevance to the goal, one line per problem, each saying why it is there. Checks measured below the accuracy bar never start the list (`src/decisions/fixFirst.ts`).
- **Accuracy on every finding.** Each finding shows its check's measured accuracy: *Right 94%* once people have labelled 20 or more of its findings, *Not yet measured* before that (with the count so far). Checks below 90% are grouped under *Lower-confidence findings* and stay out of scores (`src/accuracy/trust.ts`).
- **Create ticket.** On a finding and in the backlog: a GitHub or Linear issue opens with the title and description filled in (problem, fix, where, evidence, check accuracy, how to know it's done, a link back); you press Create there, no token involved. Jira Cloud can't fill fields from a link, so *Copy for Jira* copies plain text. The app remembers that a ticket was drafted, and when; status doesn't come back (`src/decisions/tickets.ts`).
- **This week.** On the Overview: analyses saved, fixes confirmed by a re-check, findings still there, monitoring regressions, decisions recorded or shipped, experiments concluded, tickets drafted. Signed-in users can have it emailed each Monday (sent the first time the app is open after Monday, through the `monitor-alert` function, `kind: "digest"`; counts only). Sample records never count as progress.
- **Studios** (Paywall & Checkout, CTA Studio) moved out of the main groups to a *Studios* section above Learn; findings about pricing or the main button still open them with the page's content loaded.
- **Opt-in usage counts** (`src/lib/usage.ts`, `supabase/migrations/0004_usage_events.sql`). Off until someone says yes (Settings → *Help improve Conversion Studio*, or one question on the Overview after the first analysis). Sent: an event name from a fixed list, fixed-choice properties, a random id made on opting in, time and version; never addresses, titles, page content or typed text. Only to the Supabase project the site was built with. Rows can be added but not read through the API; the owner reads `usage_summary`, `usage_weekly` and `usage_first_finding` in the SQL editor for the roadmap's gates (median minutes to a first finding, actions per analysis, weekly active browsers).

### Analyses library

Every page audit (live page or Figma) and screenshot review is saved in this browser the moment it finishes. Page audits keep the whole capture (screenshots at every size, the page's structure and measurements) in IndexedDB; scores, findings and recommendations are worked out from that capture whenever it opens, and Design analysis edits are kept per page. A notice confirms the save and offers **Rename**. The app also asks the browser to keep this data when space runs low (`navigator.storage.persist`; browsers decide), and the library shows how much space is used.

**Analyses** (sidebar, under Audit; `src/audit/library.ts`, `components/library/LibraryWorkspace.tsx`):

- **Saved · Archived · Recently deleted** tabs, with search (name, page title, address), filters by type (live page, Figma design, screenshot review) and score band, and sorting (newest, oldest, name, score).
- **Per analysis:** open, rename (blank brings back the page's own title, which stays visible), duplicate (a real copy of the capture and its Design analysis edits; finding statuses and decisions stay with the original), archive / move back, delete.
- **Many at once:** select rows (or all shown) to archive, delete, restore or delete forever; "Delete all…" acts on what the current tab and filters show.
- **Safety:** every delete asks first and says what happens. Deleting moves to Recently deleted for 30 days, with **Undo** in the notice; "Delete forever" (or the 30 days running out) removes the capture, screenshots and edits, and says it can't be undone. A monitor never cleans up a capture waiting in Recently deleted.
- **Archived** analyses keep everything but are left out of Page audits' list, the Overview, the backlog, reports, Design analysis and the Design System. Opening one moves it back.
- In **Page audits**, the *Analysis* menu next to the page picker has Rename, Duplicate, Archive, Delete and *All analyses*.

### Visual design system

One source, `design/tokens.mjs`; `npm run tokens` writes `src/theme.css`, and Tailwind reads the same file. `tests/tokens.test.ts` checks WCAG contrast for every text role in both themes and that `theme.css` is current.

- **Type:** Aeonik (300, 400, 500, 700), Geist Mono for figures that line up. Scale 12 / 13 / 14 / 15 / 18 / 20 / 24 / 28 / 32 px; body text 14px, nothing smaller than 12px.
- **Colour:** neutral inks with a slight cool cast, one indigo accent (primary 600), and status colours by meaning only. Light is the default; dark is a full theme of its own, not an inversion.
- **Size and space:** controls 32 / 36 / 40px, a 4px grid, page padding 32px on desktop, sidebar 248px (one tone dimmer than the page, the current item a white card).
- **Corners:** 6px badges, 8px controls, 12px cards, 16px dialogs.
- **Density:** Settings → Appearance → Density. *Compact* sets a 15px root; type, spacing and controls are in rem, so everything tightens together (controls 28 / 32px).
- **Meaning without colour:** scores use one set of bands everywhere (85–100 Good, 65–84 Fair, 0–64 Poor; `scoreBand` in `components/ui.tsx`). A claim's basis has its own shape: *Measured* a solid dot, *Judged* a hollow ring, *Predicted* a dashed ring (`BasisChip`). Severity has a dot and a word.
- **Fonts and the licence:** the repository is public and Aeonik is licensed, so only an encrypted copy is committed (`design/fonts.enc`). `npm run build` (via `scripts/fonts.mjs`) decrypts it when the `FONTS_KEY` environment variable is set; the Pages workflow passes the `FONTS_KEY` Actions secret. Without the key the build still works and falls back to the system UI font. `node scripts/fonts.mjs --pack` re-encrypts after changing the files in `src/assets/fonts/` (ignored by git).

### Fix and re-check a finding

Every finding in Page audits ends in two actions, not only a decision:

- **Fix on the page** opens the design canvas at a size the finding was found at, with findings shown and the smallest element covering the finding selected, so its checks and one-click fixes are in front of you.
- **Re-check** captures the live page again at the audited sizes, with the canvas edits applied in the browser (Reader extension) or as it is (hosted capture), audits it with the same rules and records whether that rule still fires: *Fixed: no longer found* or *Still found*, with the evidence before and after and the overall score before and after (`src/audit/recheck.ts`). The result stays on the finding and appears on any decision about it in Decisions. Figma designs are re-checked by pasting the updated frames; sample pages can't be re-checked (the site is fictional).

### Optimised version says what it can't fix

*Optimised version* lists how many of the page's open findings its automatic preview covers, and names the rest, which need a fix by hand (Fix on the page, then Re-check).

### One count of open findings

Overview, Decisions and Page audits count findings the same way (`src/evidence/counts.ts`): **open** = not yet decided and not a note. Each place says what it left out (“Not counted: 1 decided, 2 notes”), and Page audits states the page's own open count.

### Project report

Reports builds one **project report**: a summary across the pages (average design score, open findings counted the shared way, the problems to fix first, one line each), every decision with its measured before/after (re-check results with the page score before and after; the result of its A/B or before/after test), every test, then each page and flow as an appendix (`src/reports/project.ts`). **Preview report** shows exactly what will be downloaded (about 1 s for the 3-page sample with the design analysis); download it as one HTML file or print it to PDF. Sample decisions and data are marked as such.

### From a finding to the studio

A finding about the main button (the `cta-` rules) offers **Open in CTA Studio**: the button opens there with its label, colours, size and text size as captured; its context, states and triggers are CTA Studio's defaults, and a note says so. Pricing and paywall findings offer **Open in Paywall Studio**, which rebuilds the pricing from the capture (`src/audit/studioLink.ts`).

### Colours you can trace

In Design analysis → Colour, choose a colour to outline every element that paints with it (its own text, background or border, including the near-identical shades merged into it) and list them (`elementsUsing` in `src/intel/colour.ts`, measured from computed styles).

### Large screens

From 1800px wide, working screens use a 1840px column, and Overview and Decisions line their headers up with it: content fills 87% of a 1920px screen and 72% of a 2560px one (measured). Overview's *Fix next* lists one line per problem, as the backlog does.

### Validation and teams

- **Test brief for Maze or Lyssna** (Page audits → More): the page's judged findings as test blocks (five-second, first-click, preference, usability task), each with the set-up, the questions, what would support or contradict the finding and a suggested number of participants, plus the screen to upload. Measured findings are listed as checks to re-run instead. It's a Markdown brief to set the test up by hand; nothing is sent to either tool (`src/audit/testBrief.ts`).
- **Comments on findings in Page audits**: in a shared project, each finding has the same comment thread as in Decisions, and the list shows comment counts. In a project that isn't shared, the finding says how to start.
- **Monitor alerts by email**: signed in, a monitor can email you when a run finds a regression (only to your own address, at most 20 a day). Needs the `monitor-alert` function and migration 0003 on the cloud project; the option appears only when they answer (supabase/README.md, step 5).
- **Screenshot review** (Add page → Review a screenshot): for screens that can't be captured. A picture has no code, so only its colours, how much of it is background and how busy it is are measured; eight judged checks (offer, main action, rivals, hierarchy, trust, prices, labels, consistency) are answered by you, or by an AI model that reads images with your own key, each answer labelled with who gave it (`src/audit/screenshot.ts`).
- Long dialogs now scroll inside, with their buttons always in view.

### One backlog row per problem

The same rule found on several pages (or flows, or designs) is one backlog row that names them: “3 pages: Home, Pricing, Sign-up” (`src/decisions/group.ts`). Opening it lists each page with its own score, decision and an Open link; one decision can cover all of them, or tick only some. The row's opportunity is the sum over its pages with traffic data; its priority is the highest among them. The sample backlog goes from 34 rows to 23.

### Every test in one place

Decisions → **Tests** lists every test in the project, whatever ran it (`src/decisions/tests.ts`): A/B and before/after experiments, sessions with people on paywall prototypes (Paywall & Checkout → Test), and live results imported for paywall designs. *New test* offers all three. Each record stays where it runs; the list only gathers them, with the status and result of each. Every hypothesis uses one form and reads as one sentence: *If we … for … then … because …* (`components/HypothesisFields.tsx`); sessions with people put a version, a measure and a direction in its “for” and “then” parts so the app can check it. The Overview counts tests, not only experiments.

### Share from anywhere

**Share** is in the top bar of every workspace. It opens one panel that compares the three ways work leaves this browser (team sharing, syncing your own devices, report links: who it's for, what goes, where it's kept, what you need) and sets up each one (`components/cloud/CloudPanel.tsx`). The project menu and Settings open the same panel. The paywall studio's link to one design is now called *Share design*.

### Page audits layout

- **The page gets the width.** Once a project has pages, the capture column is replaced by a **Page** menu (every page with its score, plus *Manage pages and monitors*) and an **Add page** dialog with the address field and the Figma import. With no pages yet, the capture column stays. At 1440px the captured page is shown at about 54% instead of about 36%.
- **Four things above the page:** the size picker, *Annotations*, *Edit on canvas* and **More** (inspect elements, optimised version, monitor, test live at this size, copy link, and the Markdown, CSV and JSON exports). The score at each size is in the size's tooltip and its coloured dot.
- **One size picker** (`components/audit/SizeSwitch.tsx`) in Page audits and Design analysis, grouped Mobile · Tablet · Desktop. In Design analysis, a size analysed on the widest copy of the page is marked with an asterisk and says so in its tooltip.
- **Phones** open an audit on its findings, with the page one tap away (*Design*); once a finding is chosen, only its marker is drawn.
- **Fix on the page** opens the canvas with its *Issues* list showing, so the finding stays in view while you edit.
- **One tab style and two widths:** section tabs are underlined tabs everywhere (smaller inside panels); working screens use a 1440px column and reading screens (Reports, shared summaries) a narrow one (`WIDTH` in `components/ui.tsx`).
- **Backlog:** “No traffic data yet” is said once above the list, with *Import analytics*. Rows show the opportunity score, or High / Medium / Low priority before data exists. On wide screens the chosen finding's detail sits beside the list; otherwise it opens under its row.

### First run

"Open the app" asks one question, **What do you want to check first?**, and each answer goes straight to the shortest path, saying up front what it needs:

- **A Figma design** → the Figma import in Page audits: copy frames in Figma, press Ctrl/⌘ V. No account, plugin or token.
- **A live page** → the address field in Page audits. Needs the Reader extension in desktop Chrome, or a free account for hosted capture. The very first capture uses the quick set (390, 768, 1440).
- **Nothing yet** → the sample project, with a guided walk: one finding, one decision, one planned test.

A **getting-started checklist** (open a page or design, read a finding, record a decision, plan or connect a test) ticks itself from saved work only (`src/onboarding/checklist.ts`): pages in the audit index, a finding detail opened, decisions and experiments a person made, imported analytics. Work in the sample ticks as "in the sample" and never as your own; what the sample created by itself never counts. On desktop it sits in the sidebar; on phones it floats, collapsed until opened. Close it any time; Help → *Show the getting-started checklist* brings it back. People who used the app before this never see it unless they open it.

Evidence uses one vocabulary everywhere: **Measured**, **Judged**, **Predicted**. For someone new, the first tag of each kind explains itself once, in place, and so does the first **Draft** score. Sample pages can't be labelled for rule accuracy.

The paywall tour is in Help (*Tour of the Paywall studio*). `node scripts/onboarding-timing.mjs` times the three paths from a cleared browser.

### Sample project

`#/sample` (the landing page, or the empty Overview) opens **Sample: Northwind Notes**, a fictional SaaS, as its own project: three captured pages (home, pricing and sign-up at 390, 768 and 1440px, with page copies), the audits, a mapped sign-up flow (Home → Pricing → Sign-up), two decisions and one planned A/B test. It's marked as a sample everywhere and opening it again switches to it rather than copying it. The data is `public/sample/northwind.json`, built from the deliberately flawed site in `sample-site/` by `node scripts/make-sample.mjs` (after `npm run build`). `node scripts/make-landing.mjs` then takes the landing page's pictures (`public/landing/`, including the 1200×630 Open Graph image) and writes the sample report (`public/sample/report.html`) from the real app.

> Scores are **heuristic design assessments** built from WCAG 2.2, platform guidelines and published usability research.
> They are not conversion predictions. Only controlled experiments with your users show real impact.

## Run

```bash
npm install
npm run dev        # local dev server
npm test           # unit + component tests (vitest)
npm run build      # type-check + code-split web build → dist/ (what GitHub Pages serves)
npm run build:single  # everything inlined into one file → dist-single/index.html (offline / artifact)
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

## Paywall & checkout studio

| Area | Where |
|---|---|
| Data model (plans, billing, pricing model, discounts, fees, features, trust, checkout steps, payments, add-ons, style, audience variations) | `paywall/types.ts` |
| Templates: SaaS 3-tier, app paywall, content paywall, e-commerce checkout, freemium upgrade | `paywall/templates.ts` |
| Price maths (savings, per-month, per-day, totals, renewal text; never invents tax) | `paywall/model.ts` |
| Interactive prototype: plan selection, billing toggle, checkout steps, inline validation, payment methods, add-ons, order summary, success; desktop / tablet / mobile | `components/paywall/PaywallPreview.tsx` |
| One-section-at-a-time editor | `components/paywall/PaywallEditor.tsx` |
| 14-dimension decision scoring (~50 rules) with why / principles / improvement / trade-offs / confidence / evidence / sources / one-click fix | `paywall/scoring.ts` |
| Ethics checklist (fake urgency, fake reference prices, drip pricing, hidden renewal, hard cancellation, fake reviews, unverified social proof, confirmshaming, loss threats, pre-selected add-ons) | `paywall/scoring.ts` → `ETHICS_CHECKS` |
| 12 behavioural principles (Hick, Fitts, loss aversion, anchoring, choice overload, decoy, social proof, price framing, perceived value, decision fatigue, risk & trust, defaults), each with ethical use, misuse and evidence limits | `paywall/principles.ts` |
| What-if psychology explorer (transparent heuristic formulas, shown in the UI) | `paywall/explorer.ts` |
| Exports: interactive HTML/CSS prototype, React component library (TSX), W3C DTCG tokens, developer spec, evaluation report (PDF/MD), Figma plugin file, design JSON; study reports from Test | `paywall/export.ts`, `paywall/reactExport.ts` |
| Onboarding: welcome + role picker, coachmark tour (data-tour anchors), info tips | `components/onboarding/*` |

**How scoring works.** Each dimension starts at 65 and each decision adds or subtracts a signed impact (clamped 0–100; higher = better handled, e.g. *Abandonment* 90 = low risk). The overall score is a weighted mean of 13 dimensions. Any deceptive pattern caps the overall score at 59 and the estimated conversion potential at 60. *Estimated conversion potential* is a heuristic composite, never a predicted rate.

**Audience variations** use behaviour and channel only (traffic source, new/returning, intent from behaviour, device). Demographic targeting is intentionally not supported, and prices stay the same for everyone.

### Navigation, history, sync and themes

- **One main switch**: Design · Strategy · Compare · Test (paywall designs) | Buttons (the CTA studio) · Learn. It sits in the single top bar on desktop and becomes a bottom tab bar under 1024 px. Each workspace puts its own controls (file menu, undo, share, export) into the top bar (`components/shell/Nav.tsx`). Device, region and issue-flag controls sit above the prototype.
- **One Learn area**: the behaviour lab links to Learn's exercises instead of duplicating them.
- **Version history** (`lib/history.ts`): an autosave at most every 10 minutes while the design changes (last 25), plus named versions (up to 30). Restore (the current state is saved first, and undo works) or open a version as a copy. The list shows which areas changed between versions.
- **Cloud sync** (`lib/sync.ts`, `lib/syncCrypto.ts`, Settings): a secret gist in the user's own GitHub account (fine-grained token with only *Gists: read and write*), **end-to-end encrypted**. Data is encrypted in the browser with AES-256-GCM, using a key derived from the user's passphrase with PBKDF2-HMAC-SHA256 (600,000 iterations, random 16-byte salt). The gist, its link and GitHub only ever see ciphertext; device names and timestamps are encrypted too. Sync works both ways and asks before overwriting when both sides changed. A wrong passphrase or a tampered file is rejected, and changing the passphrase re-encrypts the data and locks out the old key. Gists from the earlier unencrypted version are refused and can be moved to a new encrypted gist, which deletes the old one and its history. The token and derived key stay only in this browser.
- **Themes**: Match system / Light / Dark (Settings), applied before first paint.
- **Phone participant sessions**: the prototype is full width, controls are at least 44 px, the 1–7 scales fit a 360 px screen, and the layout respects safe areas.

### Accessibility & data safety

- One `main` region per screen, “Skip to content” and (in Design) “Skip to preview” links; axe-core reports no WCAG 2.2 A/AA or best-practice issues on any screen (desktop and 390 px).
- Controls are at least 24 × 24 px (WCAG 2.5.8); interface text is at least 11 px.
- Template testimonials and social-proof numbers are **to fill in**: no score penalty, tagged in the preview, and left out of every export until replaced and marked verified. Edited-but-unverified claims remain ethics issues.
- Saving problems (storage full or blocked) show a persistent banner. Help → *Back up everything* / *Restore from backup…* (validated, all-or-nothing).

### Workspaces: Design · Strategy · Compare · Test

- **Strategy** (`components/paywall/StrategyView.tsx`, `paywall/strategy.ts`): marketing intelligence saved with each design. Every point is labelled *research*, *benchmark*, *convention* or *your data*.
  - **Audience**: behaviour-based personas (job to be done, trigger, channel, intent, device, objections; no demographics). Each persona checks the design against its objections and can become an audience variation in one click.
  - **Value & copy**: value proposition fields → headline, subheadline and button options built only from your words (never invented proof), each with a copy check (length, buzzwords, pressure wording, reader focus, Flesch reading ease); *Use* applies it.
  - **Pricing & economics**: tier gaps, annual discount, trial length and freemium vs hard paywall (RevenueCat 2025–26 benchmarks, with scope); LTV, LTV:CAC and CAC payback from your numbers (Skok's rules of thumb, labelled as conventions).
  - **Funnel**: your analytics counts per step → step conversion, biggest leak, and the design decisions most likely involved.
  - **Upsell & cross-sell**: upgrade messages computed from plans and the comparison table, annual-switch savings, add-on checks.
  - **Benchmark**: your design next to competitors (added via *Audit an existing paywall*), with key terms, all 14 dimensions and where you're 10+ points behind.

- **Compare** (`components/paywall/CompareView.tsx`): two versions side by side as live prototypes, every dimension with its B − A difference, and the decisions that only one version triggers.
- **Test with people** (`components/paywall/TestLab.tsx`, `paywall/testing.ts`): consent → task → the real prototype → Single Ease Question and a confidence rating. 2–4 versions (multivariate: each compared with A, Bonferroni-corrected) with balanced assignment; an optional pre-registered hypothesis checked as supported / contradicted / inconclusive; click & tap map per screen and device; funnel, stop points and most common paths per version; recommendations and a Markdown report; completion (Wilson interval, Fisher exact), time (bootstrap median, Mann–Whitney), errors, declines, plan choice. Never declares a winner on speed alone. CSV export. Stored in this browser only.
- **Live results**: type in or import a CSV (GA4, Stripe, RevenueCat or any export) with column mapping and aggregation. Shows the real conversion rate with a 95% interval next to the estimate, Spearman rank agreement between estimates and reality once 3+ designs have data, a two-proportion test between two designs, and a sample-size planner.

### Share links

`lib/share.ts` compresses a design (deflate-raw + base64url) into the URL fragment (`#share=…`), which browsers never send to the server. Opening the link asks before adding a **copy**. Real results and participant data are never included. Works for paywall designs and CTA projects.

### Market-aware ethics check

Choose the market (Global, EU, UK, US federal, US-California) under Experience or on the Ethics tab. Ethics issues then cite that market's rules and sources (checked November 2026), for example UK drip-pricing and fake-review bans (DMCC Act, 6 April 2025), California SB 478 and the amended Automatic Renewal Law (AB 2863), the FTC reviews rule (16 CFR 465), and the EU withdrawal function (Directive 2023/2673, from 19 June 2026). Not legal advice.

### Full button editor

Copy → Main button → *Edit button in detail* opens the complete CTA studio editor for the paywall's button, with live preview and one-click fixes.

### Pricing per country

Pricing → *Countries & currencies*: add a price book per region (US, California, Eurozone, UK, Switzerland, Japan, India, Brazil, Australia), type today's exchange rate (never fetched or invented), convert with just-below (9.99 / 1,980), round or exact rounding, then adjust by hand. Preview any region with the *Region* switch above the canvas. Checks: missing regional prices, EU prices without VAT (Directive 98/6/EC), annual savings that drift across regions, and mixed price endings (Thomas & Morwitz 2005; Schindler & Kibarian 2001).

### Audit an existing paywall

Design menu → *Audit by answering questions…*: answer ~30 quick questions about a live page (yours or a competitor's) and it's rebuilt as a design and scored. `paywall/audit.ts` is shared with the Figma plugin.

### Design & UX Audit (Audit workspace)

The **Audit** workspace (first in the main switch) audits whole live pages, not only paywalls. Enter an address (or pick an open tab); Reader extension 2.2 captures it at phone, tablet and desktop sizes and also measures:

- **Performance** (fresh load, observers registered before any page script): Largest Contentful Paint, Cumulative Layout Shift with the shifting areas, Total Blocking Time and long tasks, page weight and requests. Measured once on your machine and connection without throttling; the app says so.
- **Keyboard** (DevTools protocol Tab presses): every focus stop, whether focus is visible (styles compared focused vs. not), positive tabindex, traps, coverage.
- **Structure and styles** (reader): landmarks, navigation, links, headings, images and alt text, forms and labels, dialogs, unnamed controls, text colours, sizes, button styles, corner radii, alignment edges, spacing.

`src/audit/engine.ts` turns this plus the per-device audit into findings in 12 categories (visual design, typography, colour, layout, components, UX, navigation, accessibility, responsive design, content, conversion, performance). Every issue has a problem, location (with boxes per device), evidence, basis (standard, research, convention, heuristic) and source, **measured vs judged**, severity, effort, impact, a recommendation and an expected improvement labelled as an estimate. Categories score 100 minus 30/15/6 per critical/major/minor issue; categories with nothing to check are “Not assessed”; the overall score is the mean of scored categories, labelled heuristic. Page types are detected (pricing, paywall, checkout, registration, sign-in, product, article, home); on pricing, paywall and checkout pages the paywall/checkout module runs too (without duplicating measured findings) and opens original-vs-optimised.

**Capture without the extension (hosted capture).** Signed-in people without the Reader extension (phones, Safari, Firefox, teammates) choose *Hosted browser*; with the extension installed, *Capture in* offers both. The published Reader extension runs in Chromium on a GitHub Actions runner, so the result is the same capture: the `capture-start` Supabase function checks the address (public websites only), the sizes (up to 6) and the limits (20 a day, 2 at once) in the database, then starts `.github/workflows/capture.yml` with only the job id. The workflow's three steps (`capture/hosted.mjs`) claim the job, render with no secrets in a sandboxed browser, and store the result in a private bucket; the app downloads it once, deletes it, and labels the capture *on a hosted browser* (no cookies or sign-ins; speed measured from a data centre). Setup: [supabase/README.md](supabase/README.md#4-hosted-capture-capturing-without-the-extension-optional).

**Cookie banners, element states and open menus (Reader extension 2.9).** Pages loaded by address have their cookie banner closed with *Reject all* / *Necessary only* when such a button is found (known consent platforms first, then buttons inside a cookie notice, including shadow DOM), never *Accept*; a banner with no reject button stays in the screenshots, and the audit says which happened. At the widest size, the main controls (largest buttons and button-styled links, two navigation links, a text link, two fields) have `:hover`, `:focus-visible` and `:active` forced through the DevTools protocol, as the Styles panel does: the *States* tab shows a crop per state and the style properties that changed, and buttons with no hover change are reported (measured, convention). Closed menus, accordions and `<details>` (`aria-expanded="false"` or `<summary>`, up to 4) are opened one at a time and pictured; one that navigates is undone and noted, and one that says it expands but shows nothing is reported (WAI-ARIA). Open states are only taken on pages loaded by address, never in your own tab. On the design canvas, a selected link offers *Capture that page and open it*: the linked page is captured at the same sizes (by the extension, or hosted), added to Pages and opened in the canvas, with *Back*.

**Viewport sizes.** Ten presets, each loaded fresh and rendered at its own width (never scaled from another capture): Mobile 320×568, 375×667, 390×844, 430×932 (touch, phone browser); Tablet 768×1024, 1024×768 (touch, iPad browser); Desktop 1280×800, 1440×900, 1600×900, 1920×1080; plus custom sizes (240–2560 × 320–2000). Quick set (390, 768, 1440), the nine ticked by default (320 is opt-in) (about 35 s), or all ten. Issues are *page-wide* (page code, loading: they count at every size) or *per size*. Per size: main button position and size, contrast, overflow, targets, form text, overlays, body size, line length and spacing, type scale, alignment edges, spacing rhythm, whitespace use on wide screens (content span vs. width), headline wrapping on phones. Across sizes: navigation available at every narrower size (links or a menu button), sections hidden at smaller sizes, sections in a different visual order, plans, prices and button labels that differ. Every size gets its own score (the same method as the overall score, using the issues at that size plus page-wide ones), shown on the size switcher and in the *Sizes* tab with first-screen CTA, sideways scrolling and width use. *Side by side* shows chosen sizes at one shared scale so their real proportions compare. *Test live at this size* (Reader extension 2.3) opens the real page in its own window with that exact viewport emulated (touch and phone browser for small sizes), scaled down only if your screen is smaller, for hands-on testing.

The workspace (`components/audit/AuditWorkspace.tsx`): pages on the left; the capture with zoom, pan, numbered markers, highlighted areas, the first-screen line and element inspection in the centre; scores, issues (filters by category, severity, effort, impact, measured/judged), issue details and the inspector on the right; device switch, side by side and exports on top. Export: a Markdown report (prioritised roadmap, scores, all issues, what passed, limits) and an issues CSV (`src/audit/report.ts`). Captures are kept in IndexedDB (in memory if the browser refuses it); the page list in local storage.

Tested in Chrome with the extension against a test site with planted problems; the captures are fixtures in `tests/fixtures/audit/`.

**Figma designs in the audit.** In the Figma plugin choose *Send to audit* (download it from the Audit workspace: `conversion-studio-figma-plugin.zip`). Figma renders the frames and sends their layers; the app asks before importing (`src/live/figmaImport.ts`). Frames with the same name at different widths (“Pricing / Mobile”, “Pricing / Desktop”) become one page with a size each, so all responsive comparisons work; a frame whose width matches a preset uses that preset's screen height for the first-screen line (otherwise a typical height, stated in the limits). Facts come from the layers with positions, fonts, colours and a style inventory, so the visual, typography, colour, layout, component, content and conversion checks run as on live pages. Design-only checks (counted from the layers, judged against conventions): missing fonts, Auto Layout coverage, spacing off the 4px scale, buttons that aren't component instances, default layer names. Code-level accessibility (alt text, labels, landmarks, keyboard) and performance are not assessed and the audit says so. The *Layers* tab shows the layer tree (search, Auto Layout and prototype badges) and a layer's properties (Auto Layout, constraints, component and variant props, font, fills, strokes, radius, effects, prototype targets, *Open in Figma*); clicking the design picks the layer under the pointer. The serializer (`figma-plugin/src/send.ts`) was run in a real Figma file; the test export mirrors its output.

### Phase 0: foundations

- **One analysis entry.** *Design Analysis* in the sidebar is the way to analyse a live page or Figma design. The paywall menu's old “Analyze…” item is now *Import a live page or Figma frame…* (rebuild it as an editable design) next to *Audit a live page or Figma design* (opens the Audit). The extension's toolbar button (*Audit this page*) opens the Audit, which asks before capturing the tab.
- **No single conversion number.** The paywall score panel shows *Quality by area* (value, pricing, trust, call to action, friction, checkout) instead of “Estimated conversion potential”; comparisons, benchmarks, exports and Test Lab use the design score. The scenario explorer's composite is called a *combined index*.
- **A link for every object** (`src/lib/route.ts`): `#/audit/<page>?size=…&issue=…`, `#/flows/<flow>?screen=…`, `#/system`, `#/reports`… Back and forward work; *Copy link* on flows and, for audited pages, *More → Copy link to this finding*. Data stays in the browser, so links open in the same browser; Reports are for sharing.
- **End-to-end tests in CI** (`e2e/run.mjs`): real Chrome with the extension unzipped from the built zip runs the audit, the optimised version, a recorded journey and the Figma hand-off against a test site with planted problems (`e2e/site/`). Runs on every push after the unit tests; failure screenshots are uploaded.
- **Ready to publish** (`store/`): Chrome Web Store and Figma Community listings, permission justifications, a privacy policy (`public/privacy.html`), store images generated from the real product (`node e2e/store-assets.mjs`), extension icons at 16/32/48/128, and `conversion-studio-reader-store.zip` with the manifest at its root.

### Design Intelligence: visual hierarchy and design quality (brief 3, phases 1 and 2)

The sidebar has a **Design Intelligence** group: Page audits, **Design analysis** (new), Design System and Reports. More analyses join it as they are built (plan: the "Brief 3" tab of the planning doc).

**Visual hierarchy** (`src/intel/hierarchy.ts`). The prediction runs on the page copy the capture keeps for each width, or on a Figma frame rebuilt from its layers.

1. **Elements.** It finds the elements that carry the page:
   - headings and text;
   - actions, including buttons drawn without button markup (a filled box of button proportions, or a Figma layer named as a button);
   - links, fields, images, media and icons.
2. **Measured inputs.** For each element it measures:
   - font size and weight, and contrast (text against what is behind it, or a button's fill against its surroundings);
   - area, and the space to the nearest element;
   - position, and whether the element is in the first screen.
3. **Prominence.** A documented weighting (`MODEL`, version 1) combines seven factors into prominence: size 40%, contrast 16%, type weight 10%, colour that stands out 10%, position 10%, element kind 8%, space around 6%. Space and colour scale with size.
4. **Tiers.** Elements at 78% of the top prominence or more are primary (at most 5); at 55% or more, secondary (at most 16).
5. **Order of attention.** The first screen in order of prominence (ties go to the top-left), then the first- and second-tier elements further down, from top to bottom.
6. **Problems.** Six checks:
   - actions competing for first place;
   - a main action that is easy to miss;
   - no single focal point;
   - decoration that outweighs the message;
   - a headline that doesn't stand out;
   - too much competing in the first screen.

   Each problem gives its evidence (the measured inputs), why it matters, a suggested change, alternatives, and how to validate it.

Everything is labelled as a prediction: it is not eye tracking. The workspace draws the tiers, the order, a heat map and the problems on the page itself. Clicking an element shows its factors and measured inputs. You can mark the intended order by clicking elements, and it is compared with the prediction (Spearman's ρ, with the elements out of place in red).

**Predicted vs real** (`src/reality/`, `src/components/intel/RealClicks.tsx`, `src/components/accuracy/PredictionAccuracy.tsx`). Predictions are checked against what visitors do, in three places:

- *Real clicks* (Visual hierarchy, right panel). Clicks per element for the page and the captured size's device (desktop, or phones and tablets), from PostHog autocapture (`$autocapture` clicks: `$el_text` and `elements_chain_href`, through the Reader extension; 7, 30 or 90 days, with page views) or from any tool's CSV (an element text and/or link column and a click count). Clicks are matched to the page's buttons and links by text, then link, then the start of the text; elements the data can't tell apart form one group. Agreement is Spearman's ρ over the elements that matter: every clicked one and as many of the top predicted (a long tail of unclicked links would otherwise agree trivially). It needs 4 elements and 50 matched clicks; ρ ≥ 0.6 agrees, 0.3–0.6 partly, below differs. Overestimated: among the top three predicted but under 5% of clicks; underestimated: 10% of clicks or more, predicted at least two places lower. Clicks on things the capture doesn't show are listed apart, and *Real clicks* draws each clicked element's share on the page. Clicks show what people act on, not everything they see, and the panel says so.
- *Before/after from PostHog* (Decisions → Experiments, before/after design). *Fill from PostHog* counts sessions that viewed the page in the periods before and after the ship date (the ship day left out; 7–56 days each; all devices, desktop, or phones and tablets) and how many of them converted: an event (e.g. `signed_up`) or a click on an element of the page by its text. The page comes from the decision's findings. The usual guards apply: a result below the planned sample isn't called, and before/after never marks a decision validated.
- *Prediction accuracy* (Learn). The attention model: each page and device with a real-clicks check that had enough data, its latest ρ and whether the predicted main action was the most clicked; averages are shown with a warning until 5 pages. Recommendations: concluded A/B tests linked to a decision, by the evidence behind its findings (measured, standard, research, convention, heuristic, hypothesis) and by category; a success rate from 5 tests in a group. Before/after results are listed apart as observations.

**PostHog sample data** (`src/analytics/posthogSample.ts`). Decisions → Data → PostHog → *Use sample data* answers every PostHog feature (page traffic, flow funnels, real clicks, before/after periods) with made-up numbers, without an account or the extension, so the features can be tried and tested anywhere. Answers are the same for the same question (seeded by page, period and device). The story: the project's audited pages plus a few common ones get 120–950 sessions a day (about 56% desktop), 2–6% convert (any event name), and a change shipped 21 days ago lifted conversions on every page by about 18%; on a page open in Visual hierarchy, clicks follow its predicted prominence, except one element ranked 4th–8th that people look for (4×) and the second-ranked one they pass over (a sixth), plus clicks on a cookie banner and a menu the capture doesn't show. Sample data is marked where it appears (the PostHog card, imported datasets, the clicks panel, filled experiments, flow funnels) and is never counted in Prediction accuracy. *Turn off sample data* on the same card.

**Design quality** (`src/intel/quality.ts`). The brief's twelve categories:

- visual hierarchy, composition and balance, typography, colour and contrast;
- layout and spacing, component consistency, design system maturity, accessibility;
- cognitive load, interaction design, responsive behaviour, conversion readiness.

Each category is scored from the audit's checks plus the hierarchy checks, with the audit's own method (`scoreWith` in `src/scoring/dimensions.ts`): penalties by severity, at least two checks for a score, and confidence from the share measured. Each category shows its criteria, what it doesn't cover, and every check that counted, labelled as measured, judged or predicted. After canvas edits, the last measured iteration is shown beside the original, category by category.

**Testing.**

- Unit tests (`tests/intel.test.ts`) cover the categories and their scoring, and the comparison with the intended order; `tests/reality.test.ts` the click matching and agreement (including the long-tail case), CSV reading, the PostHog queries, and calibration.
- The e2e test `reality` loads clicks from a PostHog stand-in, checks the verdict, the over- and underestimated elements, the overlay and a CSV import, the calibration in Learn, and a before/after experiment filled from PostHog; each screen is checked with axe.
- The e2e test `intel` runs the prediction on the test page, which flags its four side-by-side buttons. It also checks an element's factors, marks an intended order, and opens Design quality.
- On real pages: `bench/hierarchy.mjs` draws the prediction on screenshots. The "Hierarchy on real pages" workflow runs it on the 32 corpus pages at desktop and phone sizes and publishes the screenshots to the `hierarchy-results` branch.
- On the real pages it found further problems, now fixed:
  - expandable FAQ questions and menus counted as actions;
  - visually hidden skip links and closed phone menus were included;
  - badges were taken for actions.

  After the fixes, the first screen's leading elements read as expected on most pages. For example, on Asana: the headline, then the highlighted plan's Sign up, then Get started. These are reviewed by eye; no human labels yet.
- Tuning against a real Figma page (a product page) fixed several problems:
  - outlined secondary buttons outranked the filled main action;
  - small isolated words outranked the page title;
  - Figma-drawn buttons and fills weren't recognised;
  - badges were taken for buttons.

### Design Intelligence: composition and layout (brief 3, phase 3)

**Design analysis → Composition** measures the layout of the same page copy the hierarchy uses (`src/intel/composition.ts`), draws it on the page and lists findings with evidence, why it matters, a suggested change, alternatives and how to validate. Each finding says whether it is **measured** or **judged** against a stated limit (`LIMITS`).

| Analysis | How | Scored? |
|---|---|---|
| Alignment | Left edges shared by ≥ 3 blocks are lines; an edge 1–6px off a nearby line is a near miss. Row children, inline elements and elements placed by their container are skipped. | Yes, measured (`co-align`) |
| Vertical rhythm | Gaps between stacked blocks; the base unit (8, 4, 6 or 5px) that puts most of them on a scale. Flag below 70%. | Yes, measured (`co-rhythm`) |
| Grouping by proximity | A heading must sit clearly closer to its own content than to what is above (below ≥ 1.5 × above + 8px; under 12px above is an eyebrow). | Yes, measured (`co-proximity`) |
| Balance | Visual weight (prominence² × √area) in a 12×8 grid over the first screen; centre of weight, left share, share above the fold. | Judged (`co-balance`, offset > 35%) |
| Density | Share of the first screen covered by ink (text line boxes; large images and backgrounds left out). | Judged (`co-density`, > 62%) |
| Section transitions | Adjacent sections with the same background and no more space between them than 1.5× the page's typical gap. | Judged (`co-sections`) |
| Above and below the fold | A background change within 48px of the fold with nothing of the next section showing (a false floor). | Judged (`co-floor`) |
| Column grid | Best fit of 12/8/6/4/3/2 columns and 0–64px gutters to layout block edges. | **Shown, not scored** |
| Section spacing | Space at the top and bottom of each section, and how much of it is filled. | **Shown, not scored** |

Composition findings feed **Design quality** (composition, layout, cognitive load and conversion readiness).

**Tested on real pages.** The "Design analysis on real pages" workflow runs it over the 32 corpus pages at 1440×900 and 390×844 (screenshots with the overlay on the `hierarchy-results` branch). The first run showed two analyses that don't separate a good layout from a poor one: the grid fit placed 2–94% of block edges on 28 well-known pages, and section spacing varied 3–10× on 20 of them (heroes and footers on purpose). Both are now shown but not scored. The proximity check fired on 21 pages, mostly card titles with a badge just above and equal gaps; it now needs a clear difference (still 14 of 28 at 1.2×, so the margin was raised to 1.5×).

### Design Intelligence: typography and colour (brief 3, phase 4)

**Design analysis → Typography** extracts the type system the page uses (`src/intel/typography.ts`): families and the share of text each sets, weights, sizes with their roles (h1–h6, body, links), line height, letter spacing, characters per line, alignment and text contrast. It fits the sizes to the standard scales (×1.125 to ×1.618; a size is on a step within a quarter of the gap between steps, at most 3%, plus ¼px) and proposes a scale that keeps the body size, keeps every size already on a step, and merges the rest into the nearest step. The original and proposed sizes are shown side by side in the page's font, and the proposal can be previewed on the page. **Compare the captured widths** measures the type at every captured width (responsive typography).

| Check | Kind | Limit |
|---|---|---|
| `tp-scale` sizes follow a scale | measured | 8 or more sizes with under 60% on the closest scale |
| `tp-families`, `tp-weights` | judged | more than 3 families (≥ 2% of text) or 4 weights (≥ 1%) |
| `tp-leading` | judged | median body line height under 1.3× |
| `tp-measure` | judged | 30% of paragraphs over 90 characters a line |
| `tp-centred` | judged | centred paragraphs of 4 lines or more |
| `tp-headings` heading levels look like their level | measured | a lower level 2px larger, or h1–h3 smaller than body; navigation and footers left out |
| `tp-caps` | judged | small capitals (≤ 14px) with no letter spacing |

Brand personality is **not evaluated**: it needs people's impressions, not measurements.

**Design analysis → Colour** reads every text, fill and border colour (`src/intel/colour.ts`), groups the ones people would see as one (ΔE < 6), and measures how much of the page each covers by painting the visible backgrounds onto a grid (images left out). Roles come from usage: the primary is the colour of the main buttons (or the links), the secondary the next most used saturated colour, neutrals are greys; danger, success and warning are judged from hue and marked so. The tab shows the colour distribution map, harmony (described, not scored) and an editable token set: one token per colour as used, near-identical shades merged, no new colours. Edits are kept per page, previewed on the page, warned when they drift from the brand colour (ΔE > 20) or fail text contrast, and exported as Design Tokens JSON or CSS variables.

| Check | Kind |
|---|---|
| `cl-cta` the action colour is reserved for actions (saturated action colours only) | measured |
| `cl-cta-contrast` the main action against its background, 3:1 (WCAG 1.4.11); consent banners left out | measured |
| `cl-accent` saturated colour over 30% of the page | judged |
| `cl-links` links in text with no underline and under 3:1 against the text (WCAG 1.4.1) | measured |
| `cl-palette` more than 5 saturated colours | judged |
| `cl-near` colours used in several near-identical shades (each ≥ 5% as used as the main one) | measured |
| `cl-states` prominent buttons with and without hover styles; only when every stylesheet can be read | measured |

Both feed **Design quality** (typography, colour, accessibility, conversion, interaction, system).

**Tested on real pages.** The first run on the 28 reachable corpus pages showed: the minor second (×1.067) "explained" almost any set of sizes (24 of 28 pages), so it was dropped and the tolerance tied to the step size; footer and menu headings (small h2/h3 by convention) made heading levels look inverted on 11 pages, so navigation and footers are left out; hover styles couldn't be read from other sites' stylesheets, so that check now only runs when every sheet is readable and only on prominent labelled buttons; white and black buttons were "sharing" their colour with every card, so only saturated action colours are checked; cookie banners were taken for the main action. A second run found the scale check firing on 12 of 28 pages (well-known pages explain 50–100% of their sizes, fluid headings landing between steps), so it now needs 8 or more sizes and under 60%; and pale or dark tints (#ece9e2, #201515) were taken for brand colours, so neutrals are now decided by chroma rather than HSL saturation.


### Design Intelligence: components and the extracted design system (brief 3, phase 5)

**Design analysis → Components** finds the components on the rendered page (`src/intel/components.ts`): buttons, text inputs, selects, checkboxes/radios/switches, navigation, tabs, accordions, modals, tables, badges, cards, tooltips and notifications. Semantic markup and ARIA roles decide most types; badges (small, bounded, a word or two, not interactive) and cards (bounded boxes of content, repeated side by side, or with a heading and an image or action) are found by their look. Each instance's visible style is measured (fill, text colour, border including inset-shadow strokes, radius, padding, height, type, shadow) and instances with the same style form a **variant**. Near-duplicates (within ΔE 6, 3px of radius, 4px of height and padding, 1px of text) merge into the more used variant. The library draws each variant from its measured style and shows its states: hover (read from stylesheets, when they can be read), focus (measured by focusing the control and comparing its style, its first child's and its parent's before and after) and whether a disabled instance was seen. Buttons drawn as plain text (menu items, toggles) and cookie-banner controls are listed but not compared as styles.

| Check | Kind |
|---|---|
| `cp-duplicates` near-duplicate variants | measured |
| `cp-variants` more styles than roles (buttons > 6, inputs > 3, selects > 3, badges > 5, cards > 6, tabs > 2) | judged |
| `cp-radius` more than 4 corner radii across buttons, inputs, badges and cards | judged |
| `cp-padding` same type, height and text size with horizontal padding more than 4px apart | measured |
| `cp-focus` controls that look the same focused | measured |
| `cp-names` controls with no accessible name, or inputs named only by placeholder | measured |
| `cp-targets` controls under 24×24px with another target within a 24px circle (WCAG 2.5.8 and its spacing exception) | measured |
| `cp-complexity` a button, badge, input or checkbox built from more than 25 elements | judged |

On a Figma frame, names, focus, targets and markup complexity belong to the built page and are not evaluated. Components that only appear after interaction (closed menus, modals, tooltips, errors) aren't on the captured page; pressed, loading and error states aren't evaluated.

**Extracted design system** (`src/intel/designSystem.ts`), in the same tab: colour tokens (from Colour, with its edits), type styles from the proposed scale (body size and ratio editable), the spacing scale (base unit from the measured rhythm, editable; the multiples of it used by gaps and component padding), corner radii consolidated into none/sm/md/lg/pill (values within 2px merge first; each editable), the column grid, and the component library: one style per variant with tokens that reference the colour, spacing and radius tokens where the values match, plus its states. Exported as Design Tokens JSON (`$type`/`$value`, with references; Tokens Studio for Figma and Style Dictionary read it) or CSS custom properties and component classes. Edits are kept per page.

Components feed **Design quality** (component consistency, design system maturity, interaction, accessibility, layout).

**Tested on real pages.** On the first run over the 28 reachable corpus pages, plain-text `<button>`s (menu items, footer links, FAQ toggles) were treated as styled buttons: they made button styles look excessive on 15 pages and small targets on 13. They are now listed apart, cookie-banner controls are left out, and the target check applies WCAG's spacing exception (counting only visible targets). That brought the style count to 6 pages and small targets to 3. The focus test reads the parent too (focus rings drawn with `:focus-within`) and runs with transitions switched off, so a ring that animates in is read at its end state; it still fires on 12 pages, mostly one or two controls each.

### Design Intelligence: the design decision engine (brief 3, phase 6)

**Design analysis → Element intent** (named so it isn’t confused with Decide → Decisions) judges each significant element of the page in its context (`src/intel/decisions.ts`). The context is the page type (landing, home, pricing, product, checkout, sign-up, article, documentation, application screen), the audience, the visitor's goal and the business objective. Each is entered by you or inferred from the page (the address, prices and plan names, password fields, articles and code blocks, the main action's words, business or developer language) and shown with its evidence and confidence. Your entries are kept per page.

The elements judged: the main action (the most prominent action in the first screen; among near-equals, one that converts beats a log-in link), the headline, up to three secondary actions, the lead visual, the top navigation, forms, plan cards, and elements the hierarchy found outweighing the message. For each, seven questions: what it is for, why it is here, whether its prominence is right, whether it supports the visitor's goal and the business objective, whether it adds unnecessary load, and whether it is consistent with its neighbours. Each answer is **Fits**, **Concern** or **Not evaluated**, and is labelled **Observed** (measured), **Inferred intent** or **Predicted behaviour**. The facts, the inferred intent and the predicted behaviour of each element are shown apart.

The same element is judged differently in different contexts: a dominant main action fits a landing page, and is a concern on an application screen or article. On a pricing page the plans lead, so the action only needs to be among the first eight things seen. Repeats of the main action across plan cards count as one choice, and each plan's own action isn't a rival. The main action's label is only checked against a goal you entered: checking it against a guessed goal would be circular.

Each recommendation has the brief's ten parts: problem, evidence, why it matters, proposal, alternatives, expected impact (a direction, never a number), complexity (with the reason), confidence (with the reason, lowered when the page type is only a guess), trade-offs and how to validate.

**AI second opinion** (optional): sends only that element's evidence to the engine chosen under Ask: the model in the browser, or your own key (decision 2). The answer is labelled as an unverified opinion, and any number or size of effect in it that the evidence doesn't contain is pointed out as the model's invention.

Not evaluated: whether the copy says the right thing (it needs people, or the AI opinion), and the size of any effect (only an experiment measures it).

**Tested on real pages.** Three runs over the 28 reachable corpus pages (26 inferred as pricing pages, 2 as home pages) shaped the rules:
- Pricing pages lead with plans, so the main action only needs to be among the first eight things seen. Actions in one row of plan columns, and repeats of the main action's label, count as one choice.
- Cookie-banner buttons, skip links, floating chat launchers and plain-text menu items aren't the page's own actions.
- Log-in links and controls (billing toggles, themes, "copy", "close") are never taken as the main action.
- Prices set as headings aren't headlines.
- Display sizes off the type scale only count against a page that has no scale.

On the final run the main action is the expected one on 23 of 26 desktop pages (reviewed by eye). The three misses: a newsletter “Subscribe” chosen over the plan actions, an element whose only label is “cta”, and “Contact sales” chosen over “Try it free”.

### Design Intelligence in the canvas (brief 3, phase 7)

The design canvas (Page audits → Edit on canvas) is now the place to act on the analyses.

- **Left panel.** Four tabs:
  - **Layers:** the element tree, as before.
  - **Sections:** the page's full-width sections, with their height, how much of each is filled, and their spacing. Click one to isolate it.
  - **Issues:** every Design Intelligence finding and decision recommendation, grouped by category. Each shows how many alternatives can be applied, or whether one was applied or rejected. Click one to select its elements.
  - **System:** the detected design system (colours, type, spacing, radii, grid, components).
- **Canvas.**
  - Free zoom: −/+ buttons, + and − keys, Ctrl/⌘ + wheel over the canvas or the page; 0 or the percentage fits it again; 100% shows actual size.
  - Panning: the Pan button, H, or holding Space while dragging.
  - Isolate dims everything except the selected element or section, scrolls it to the top and zooms it to the width (Escape exits).
- **Right panel.**
  - **Intelligence:** the selected element's decision evaluation (facts, inferred intent, predicted behaviour, the seven answers, recommendations with impact, complexity, confidence and validation), the findings on it, and the proposals that touch it. With nothing selected, it lists every proposal for the page.
  - **Impact:** what the edits did (below).

**Proposals** (`src/intel/proposals.ts`) turn findings into one to three concrete alternatives. Each is a set of style edits built from the page's own values: its primary colour, its type scale, its consolidated radii, and the measured offsets and gaps. Each alternative comes with its trade-off. They cover:

| Proposal | Alternatives |
|---|---|
| Make the main action lead | filled in the primary colour (only when it isn't already), larger, more space around it |
| Let the other actions step back | outline buttons, text links |
| Make the headline stand out | one or two steps up the type scale |
| Quieten what outweighs the message | softer, smaller |
| Line height, line length, centred paragraphs, small capitals | 1.5 or 1.6; 65 or 75 characters; left-aligned; 0.06em letter spacing |
| Text sizes off the scale | the proposed scale |
| Main action contrast | a deeper fill of the same hue reaching 3:1 (computed), or a contrasting border |
| Links told apart by colour alone | underlined, or underlined and semibold |
| Small targets | at least 24×24px, or 44×44px |
| Scattered radii, near-duplicate variants, uneven padding | the consolidated radii; the main style; the most used padding per size |
| Near-aligned edges, headings away from their content | snap to the line; move the space above the heading |

You can apply an alternative (one undo step), reject a proposal, revert an applied one (exactly the properties it set), or customise it (its elements are selected in Properties). Compare with original works as before. Proposal states are kept per canvas.

Recommendations that can't be a style edit on the copy aren't offered as alternatives; they stay as advice in Design analysis. Examples are new wording, fewer navigation items, and focus styles that need a stylesheet rule.

**Impact** (`src/intel/reanalyse.ts`). The original copy is analysed once, off-screen. The edited copy is analysed again after each change; this runs 0.6s after the last edit and can be switched off. The difference shows:
- the overall and per-category design quality before and after;
- for each category that moved, the findings resolved, new or changed (for example, “3 actions compete for first place” is now “2 actions compete for first place”);
- decision recommendations no longer needed or newly raised;
- key metrics, each with what moved it: the main action's prominence and place in the order of attention, the headline's place, first-screen coverage, gaps on the spacing scale, sizes on the type scale, text below the contrast minimum, button styles, corner radii and the number of findings.

While a change is still being analysed, the panel says so and dims the old figures.

**Tested on real pages.** The real-page workflow applies each proposal's first alternative on its own, re-analyses, records what moved, and undoes it. Results on the 28 reachable corpus pages at desktop width (phone in brackets):
- **Resolved their finding on (almost) every page:**
  - links: 8 of 8 (8 of 8);
  - padding: 6 of 6 (5 of 5);
  - small capitals: 5 of 5 (3 of 3);
  - line length: 4 of 4.
- **Resolved it most of the time:**
  - near-duplicate styles: 7 of 9 (7 of 7);
  - radii: 5 of 8 (5 of 5);
  - centred text: 3 of 3 (9 of 9).
- **Overall score fell:** on at most one page for any proposal at desktop width, two at phone width.

The visual-hierarchy proposals do less with their first alternative alone:
- **Main action larger:** resolves its finding on 5 of 11 pages. It usually adds a button style, which is now said in its trade-off.
- **Headline one step up:** resolves 1 of 5.
- **Quieten what outweighs the message:** resolved nothing while its first alternative was a softer visual, because the analysis weighs images by size. “Smaller” now comes first, and “Softer” says it will show little measured change.

The whole check takes a median of 0.9s per page (7s at most), for every proposal together. Findings from the live-page audit don't change until the edited page is measured live (Changes → Measure on the live page). What the changes do for people stays a prediction until tested.

### Figma copy and paste with full fidelity


Paste a Figma selection (Ctrl/⌘ C in Figma, then Ctrl/⌘ V in Conversion Studio). The layers are read in full and rebuilt as editable HTML, and the import is checked against Figma's own geometry. When a Figma rendering is available, it is also compared pixel by pixel. Nothing in the design is optimised, resized or restructured on import.

**Reading the scene** (`src/figma/scene.ts`). The source is Figma's NodeChange records, decoded with the schema that travels with each clipboard. They are read into a scene that keeps:

- Each layer's exact transform relative to its parent, including rotation.
- Size, name, visibility, opacity, blend mode and stacking order.
- Fills and strokes:
  - solid fills;
  - linear, radial, angular and diamond gradients, each with its own transform;
  - images, with their scale mode, crop and the hash Figma stores them by;
  - stroke weight, alignment, per-side weights, dashes, caps and joins.
- Independent corner radii, effects (shadows, layer and background blur), clipping, and masks (alpha, outline, luminance).
- Vector networks, decoded into regions with their own fills and winding rules, and boolean operations.
- Auto Layout:
  - direction, gap, padding and alignment;
  - hug, fixed and fill sizing, and wrap;
  - absolute children;
  - constraints, and minimum and maximum sizes.
- Text:
  - mixed styles per character range, links, case and decoration;
  - paragraph spacing and truncation;
  - Figma's own line layout, and its glyph outlines.
- Components and instances:
  - each instance's contents come from its main component;
  - overrides are matched by layer path, and component properties (text, visibility, swaps) are applied;
  - Figma's derived sizes and text layout are applied per instance.

**Rendering** (`src/figma/render.ts`). Every layer becomes one element, so the canvas can select, inspect, move, resize and edit it, and the analysis reads real elements.

- Auto Layout becomes flexbox with Figma's settings, and constraints become CSS anchors.
- Rotated layers use the exact matrix.
- Vectors and boolean results become SVG. Booleans are drawn with masks from their operands.
- Strokes are drawn as an outline or inset shadows, because in Figma strokes don't take space.
- Gradients are converted from Figma's transform exactly. A radial gradient that isn't axis-aligned is drawn as an SVG.
- Text is real text with Figma's glyph outlines drawn over it. It looks exactly as Figma laid it out, even when the font isn't installed. Editing its words or type shows the live text instead.

**Checking** (`src/figma/validate.ts`). Each frame is rendered in a hidden frame in the browser, and every layer's box is measured against the box Figma computed.

- An Auto Layout frame whose children land more than 1px away is placed at Figma's coordinates instead ("pinned"), and it is listed in the report.
- The audit's screenshot is the same rendering, drawn through an SVG foreignObject.
- With Figma's own rendering, the two are compared pixel by pixel (within 24/255 per channel), and a difference map is kept.

**Import report** (canvas → *Import report*, and the import dialog). It lists:

- the share of layers at Figma's geometry, and the pixel match where there was a comparison;
- each font and whether this browser has it;
- images missing from the copy;
- layers placed at Figma's coordinates;
- layers that still differ, with their offsets;
- every property not carried over or approximated, with the layers concerned.

On the canvas, *Figma's rendering* can be laid over the canvas, at 50% or as a difference. Suggested improvements are never applied on import; they stay in the audit and the canvas's Analysis tab.

**Checked on a real Figma file.** A client product page (1,482 visible layers, 380 component instances, nested variants, component properties, wrap, negative gaps, mirrored images) now renders with every layer within 1px of Figma's geometry; one icon frame is pinned. Getting there fixed: hidden Auto Layout frames being shown; component property values in Figma's newer format (`varValue`); an outer instance's overrides losing to a nested one's; padding omitted from the file (0, not mirrored); Figma's "Auto" spacing (`SPACE_EVENLY` in the file) and its centring of a single item; negative gaps; an unset counter-axis gap (the same as the gap); "strokes included in layout"; rotated layers inside Auto Layout; mirrored layers (CSS matrix syntax, translation applied once); empty hugging frames keeping their size. Each has a regression test in `tests/figmaScene.test.ts`.

**Opening a .fig file** (Import from Figma → Open a .fig file; Figma → File → Save local copy) reads the same data as a paste, and carries the images, so nothing is missing. The e2e `figFile` opens one; `FIG=path node e2e/run.mjs figFile` checks any file and prints its import report.

**What the clipboard doesn't carry, and the alternatives**

- **Image bytes.** A paste has image references only. With a Figma personal access token (Import from Figma → token), the images come from Figma's API by hash, and Figma renders each pasted frame for the pixel comparison. The token stays in the browser and is sent only to api.figma.com.
- **The plugin** (*Send to audit*) now sends the full scene as well, read with Figma's Plugin API (`figma-plugin/src/scene.ts`). It includes:
  - image bytes;
  - Figma's computed outlines for vectors, boolean results, strokes and text;
  - Figma's own PNG of each frame, which the app compares the canvas against.

**Tests**

- On real Figma clipboard payloads (`tests/fixtures/figma-clipboard`, sources in NOTICE.md), in `tests/figmaScene.test.ts`:
  - text with glyph outlines in the right place;
  - vector regions with their own fills;
  - groups, and instances with overrides and variants.
- Gradient conversion, and the plugin exporter against a stand-in for the Plugin API (`figma-plugin/tests/scene.test.ts`), including unsafe input.
- The e2e `figmaRich` pastes a whole document with Auto Layout, instances, vectors, text and missing images. All 8 frames render with 100% of layers within 1px of the geometry in the file; the test passes at 95% or more. The text is edited and the report checked.

**Limits.**

- The document in `figmaRich` was written by OpenPencil, not by Figma, so that test shows the import agrees with the geometry in the file. It does not show agreement with Figma's renderer. The pixel comparison against Figma's own rendering runs on real designs, through the plugin or a token.
- Not reproduced:
  - smoothed corners;
  - "strokes included in layout";
  - strokes on boolean shapes;
  - image adjustments;
  - variable font axes;
  - grid Auto Layout, which is placed at Figma's positions;
  - noise and texture paints.
- Each of these is named in the report when a design uses it.

### Phase 5: canvas analysis, one-click fixes, compare and iterations

Above the design canvas, five layers can be switched on and off; the *Analysis* tab in the inspector lists what they find.

- **Findings:** the audit's findings at the current width, pinned where they were marked on the captured page. These come from the original capture and don't move with edits.
- **Accessibility:** text contrast, target size, missing labels and missing alt text, measured on the copy as it is now, so the marks follow your edits (`src/canvas/layers.ts`, using the same checks as the *Component* tab).
- **Spacing:** edges 1–3px off an edge that three or more elements share and sibling gaps that are almost equal. These are judged from the layout, and a near-miss can be intentional.
- **Hierarchy:** headings and text of 20px and up, labelled with level, size and weight.
- **Attention (predicted):** a heat map from a simple model that weighs size, contrast, element kind and position. It is labelled as a prediction everywhere it appears, and is not eye tracking.

The other Phase 5 features:

- **One-click fixes** (`src/canvas/fixes.ts`) change CSS only and go into the normal edit history: one fix is one undo step, and "Fix all" is also one step. The fixes available:
  - Contrast: the nearest lightness of the same hue that reaches 4.5:1 (or 3:1 for large text).
  - Target size: a minimum height and width of 24px, or 44px for touch.
  - Line length: a max-width of 66ch.
  - Line spacing: 1.5.
  - Body size: the page's own body size or 16px.
  - Hierarchy: the next size up from the page's own type scale.
  - Labels and alt text have no CSS fix, and the panel says so. The *Component* tab has the same Fix button on each failing check.
- **Compare with original** shows the copy as captured beside the edited copy at the same width. The two scroll together.
- **Combining versions:** select two or more saved versions to combine them, oldest first. Where two versions set the same property differently, the newer one wins, and the message gives the number of conflicts.
- **Measured iterations:** each *Measure on the live page* run is recorded with its overall score, findings and critical count, next to the original (*Versions* tab). Every row is a real capture and audit; nothing is projected.
- **Tests:**
  - Unit tests (`tests/canvasPhase5.test.ts`) cover the contrast search, the fixes, combining versions and storing iterations.
  - End-to-end (`canvasLayers`): fix the grey hero text, undo and redo, the other layers, compare, and combine two versions. The `canvas` scenario checks that a live measurement is recorded as an iteration.

### Phase 9: paste from Figma

Select frames, components or elements in Figma, press Ctrl/⌘ C, then Ctrl/⌘ V anywhere in Conversion Studio (or *Paste from clipboard* under *Import from Figma*). The selection is offered for import like a plugin export, then audited and opened like one (canvas included).

- **Decoding** (`src/live/figmaPaste.ts`): Figma's clipboard HTML carries `(figmeta)` (the file key) and `(figma)`: a `fig-kiwi` header, a compressed Kiwi schema and the compressed message. The schema travels with the data, so the message is decoded with Figma's own schema (`kiwi-schema`, `fflate`, and `fzstd` for zstd-compressed messages). Read: frames, groups, rectangles, ellipses, text (characters, font, size, weight, line height, letter spacing, alignment), fills, strokes, radii, effects, Auto Layout (direction, gap, padding, wrap), components and instances (contents from the main component with its overrides, variant properties), and prototype links. Positions come from each layer's transform; rotation is not applied.
- **Labelled as pasted.** A paste has no rendered pixels: image fills are references only. The picture used for the audit is drawn here from the layers (`drawLayers`), with images as crossed placeholders and effects and vectors left out; fonts not installed locally are drawn with a substitute and listed. The import dialog and *What this audit can't see* say so, and the plugin remains the way to get Figma's own rendering.
- **Not Figma data:** a pasted picture is explained (it can't be audited as a design) rather than analysed. If Figma changes its clipboard format, decoding fails with a message pointing to the plugin.
- **Tests:** real clipboard payloads copied from Figma (fixtures from the Grida project, Apache-2.0, in `tests/fixtures/figma-clipboard`) for frames, groups, ellipses, strokes and a component set with an overridden instance; an end-to-end paste of a phone screen encoded with Figma's own schema from those payloads (`e2e/figmaClip.mjs`).

### Phase 10: scoring framework and the nine-field issue format

- **Twelve dimensions** (`src/scoring/dimensions.ts`): visual design quality, visual hierarchy, usability, accessibility, design system consistency, navigation efficiency, interaction quality, cognitive load, responsive design, conversion readiness, user trust, platform compliance. Each has written criteria and a note of what it doesn't cover. Every check maps to one primary dimension and optionally secondary ones (`RULE_DIMS`, readable in the file). A dimension starts at 100 and loses 30 / 15 / 6 points per critical / high / medium finding, half that where the finding counts as a second dimension. With fewer than two checks producing a result, the dimension is **not evaluated** and says why. Confidence is high with 4+ checks of which 60%+ are measured, medium with 3+ checks (or 2 with half measured), otherwise low. Checks below the accuracy bar don't count.
- **Weights per project** (`src/scoring/weights.ts`): Balanced, E-commerce and checkout, SaaS marketing site, Content and media, Web app or product UI, Accessibility first, or custom (0 to 3 per dimension). Weights change the overall only; the overall is the weighted mean of evaluated dimensions. The audit's own `overall` is the equal-weight mean; the app shows the project's weighted figure (pages list, Overview, results header, HTML report).
- **Nine fields per issue** (`src/scoring/issueCard.ts`): issue, location, evidence, impact, recommendation, implementation (how, who, effort), priority (critical / high / medium / low), confidence (high for measured checks, medium for judgements backed by a standard or research, low otherwise or when the check is experimental; labelled precision added when known), validation (re-measure for measured checks; A/B test, usability, tree or first-click test, keyboard and screen-reader walkthrough or design review for judged ones, by area). Implementation and validation are derived from the check's area and how it was made, using the tables in that file.
- **Where:** the Audit's *Dimensions* tab (with *By check area* for the previous view), *Change weights*, the issue detail, the Markdown and HTML reports, the CSV (extra columns), and a new *Structured data (JSON)* export.

### Interface: navigation, Overview and visual language

- **Navigation by task** (`components/shell/Nav.tsx`): the sidebar groups the workspaces as *Overview*; *Analyze* (Page audits, User flows); *Act* (Decisions, Reports); *Design* (Paywall & Checkout, CTA Studio, Design System); *Learn*. Under the project switcher, *Analyze a page* and *Figma* start an analysis. Help and Settings sit at the bottom. Between 1024 and 1279px the sidebar shows icons only; below 1024px the same navigation opens as a drawer from the menu button (the old bottom tab bar is gone). The top bar shows where you are (project / workspace), the workspace's own controls and *Ask*.
- **Overview** (`components/overview/Overview.tsx`): pages audited, open findings by severity, decisions and experiments; *Fix next* (open findings ranked by severity × confidence, each opening the finding in its audit); open findings by area; the pages table with score and monitoring status; recent activity from captures, decisions, experiments, monitoring runs and flows. Every figure is counted from the project's data. An empty project gets three steps instead of zeros. The welcome screen opens it for new users; returning users come back to the workspace they last used.
- **Shared patterns** (`components/ui.tsx`): `PageHeader` (title, one-line description, actions, optional `PageTabs`), `Card`, `Stat`, `EmptyState`, `Badge`, and refined buttons, segmented controls and dialogs. Decisions, Reports and Design System use page headers. The Audit's left column is *Capture a page* (with Figma import folded away) and a *Pages* list; the export buttons are one *Export* menu. Below 1280px the Audit switches between Pages, Design and Results.
- **Visual language** (`src/theme.css`): calmer graphite neutrals and an indigo accent in both themes, one sans typeface throughout (the serif display headings are gone), sentence-case section labels instead of uppercase micro-labels, checkboxes in the accent colour, and quieter borders and shadows. The theme now follows the system setting by default.

### Phase 4: design canvas

*Edit on canvas* on an audited page opens an editable copy of it (`src/canvas/`, `components/canvas/DesignCanvas.tsx`).

- **The copy.** Reader extension 2.8 keeps a frozen copy of the page at every captured size (`SNAPSHOT_FN` in `extension/background.js`; 2.7 kept only the widest): the rendered DOM after the scroll pass, scripts and event handlers removed, iframes replaced by sized placeholders, addresses made absolute, style rules inserted by scripts written out, form values kept. Each element carries `data-cs-id` and a selector for the live page. Pages over 6 MB of HTML are refused with a message. The app cleans the copy again (`prepareHtml`) and shows it in a sandboxed iframe without scripts, at any of the nine sizes (real width and height, scaled to fit). The canvas shows the copy taken at the chosen width; edits are kept against the widest copy and translated to the others through the live-page selectors they share, and a width without its own copy is flagged. Captures made before 2.8 can take copies later from the canvas. Menus, carousels and anything drawn by JavaScript stay as captured.
- **Editing.** Select on the page or in the layer tree (Shift adds to the selection, Alt+↑/↓ goes to the parent or first child). Properties: text, size, weight, line height, letter spacing, alignment, text and background colour, border, radius, shadow, opacity, padding, margins, width, height, display and flex settings. Under each field, the values the page already uses, most used first. Move by dragging the grip or with the arrow keys (Shift for 10px), resize from the corner, duplicate (Ctrl+D), delete (Delete). Undo and redo (Ctrl+Z, Ctrl+Shift+Z) take one action at a time. Edits are kept per page in this browser (`conversion-studio/canvas/v1`) and survive a reload. Named versions can be saved and restored.
- **Component panel.** For the selected element: its role, measured values from the copy (size, font, colours, contrast, padding, lines and characters per line from the rendered lines), the checks those values support with their basis (WCAG 2.2 1.4.3, 2.5.8, 1.3.1/3.3.2, 1.1.1 marked *Standard*; touch size, line length, line height, body size and heading size marked *Guideline*), and the audit findings marked on that element at a captured size. When an image or gradient is behind text, contrast is reported as not measurable rather than guessed.
- **Changes.** Every change is listed (element, property, before, after; changes put back are left out) and exports as CSS with the live page's selectors or as JSON. *Measure on the live page* loads the real page again at the audited sizes, applies the changes in your browser (`EDIT_FN`; values are checked, no `url()`, `@import` or braces), captures and audits it: a new page with before/after scores, comparable side by side.
- **Figma frames** open in the same canvas, rebuilt from their layers (image fills, effects and vectors are placeholders). *Export changes for the plugin* turns text colour, font size, minimum height and auto-layout spacing into fixes the plugin applies to a copy of the frame; other changes become notes on it.
- **Fidelity, measured** (`npm run bench:canvas`, in CI with `--gate`, results in `bench/canvas-results.json`): on the four benchmark pages and two test-site pages, 100% of selectors find the same element on the live page, 100% of element boxes in the copy are within 4px of the live page at 390, 768 and 1440, and 20 of 20 edits land on each page. Those are static test pages. The real-page workflow runs the same check on 32 public pages: with only a desktop copy (2.7), 13 of 32 pages had 95%+ of elements within 4px at 1440 and 5 of 32 at 390, and 537 of 640 edits landed; with the per-size copies of 2.8 and a scroll pass on the live side, 14 of 32 pages reach 95% at 1440 (18 reach 80%), 7 of 32 at 390 and 9 at 768, and 549 of 640 edits land. Pages that stay far off (Dropbox, Netlify, Slack, Atlassian, Basecamp) shift whole sections, most likely from content and heights set by JavaScript after load, banners that differ between visits, or A/B variants; the canvas flags that the copy is a copy without scripts. Results are on the `corpus-results` branch. `node bench/canvas.mjs https://your-site/` runs the check on any page.

### Phase 3: grounded assistant, hypotheses, decision evidence, scenarios, rule accuracy

- **Ask the project** (top bar → *Ask*; `src/ai/`). Answers come only from the project's evidence: findings, pages, decisions, experiments, imported traffic, funnels and monitor results. For each question the most relevant items are picked within a small model's window, each with an id (`[F3]`, `[D1]`, `[T2]`…), and the model must cite one after every claim. The app then checks every sentence (`src/ai/check.ts`): cited ids must exist, and every number must appear in what it cites. Sentences that fail are greyed out with the reason, and an answer that is mostly unsupported is withheld; the evidence it was given is shown instead. The assistant never creates findings. AI text is always labelled with the model and where it ran.
  - **Models:** in the browser with WebLLM (Qwen 2.5 1.5B by default, Llama 3.2 1B, Qwen 2.5 3B; downloaded once, needs WebGPU; nothing leaves the device), or your own key for any OpenAI-compatible API: Gemini, with a warning to accept before sending because Google uses free-tier prompts to improve its products; OpenAI; OpenRouter; Groq; Ollama on your computer; or any other. Keys stay in the tab unless you choose to remember them, and are never synced or backed up.
  - **Precision:** each answer records how many claims passed the check; people can confirm or reject each citation, and the panel shows both rates. `npm run eval:ai` (with `AI_BASE_URL`, `AI_KEY`, `AI_MODEL`) runs a fixed question set against a real model and reports the share of supported claims; `AI_MIN` turns it into a gate.
- **Hypothesis drafting** (Experiments → plan from a decision; `src/ai/hypothesis.ts`): change, audience (device and pages), metric (from the page type) and expected direction are drafted by rules from the decision's findings. The baseline rate, visitors per day and the smallest change 4 weeks can detect come from imported data. *Reword with AI* only replaces the draft if the model adds no numbers. A person reviews and saves it.
- **Evidence for and against** each decision (`src/decisions/intelligence.ts`). *For*: findings still detected, with their priority; traffic on the page; a winning A/B test. *Against*: findings no longer detected (possibly fixed), reasons that are only judgement, pages few people see, a losing or broken test, regressions a monitor saw after shipping. *Open*: shipped without a test, missing data, other decisions on the same finding.
- **Scenarios** (Decisions → *Scenarios*; `src/decisions/scenario.ts`): set the device mix, a traffic multiplier, the evidence required and the smallest change worth testing, from presets or by hand. The backlog re-ranks by priority × share of visitors on the affected devices × the page's share of sessions, with how far each item moved and how long an A/B test would take. Assumptions are labelled as such.
- **Rule accuracy programme** (Learn → *Rule accuracy*; `src/accuracy/`, `bench/`):
  - *Labels:* mark any audit finding Correct, Wrong or Unsure, and record problems the audit missed. Precision per rule comes with a 95% Wilson interval; with several reviewers, the majority decides each finding and ties count as disputed. Cohen's κ shows how often two reviewers agree, and labels can be exported and merged.
  - *Bar:* a rule with 20 or more labels and under 90% precision is *below the bar*: its findings are still listed but marked experimental and left out of scores. Rules with fewer labels show "not measured yet".
  - *Benchmark:* `npm run bench` captures four clean pages and eight seeded problems through the real app and extension. It records whether each seeded problem was found, whether the rule also fires on the clean page, and agreement with axe-core for the five rules both tools check. Results are in `bench/results.json`, and CI fails if a rule falls below `bench/baseline.json`. First run: 7 of 8 seeded rules found every seeded case with no false alarms on the clean pages, and axe-core agreed on every page. The miss is tap targets that shrink until they no longer look like buttons: the engine stops treating them as buttons.

### Phase 2: team sharing, analytics connections, continuous audit, report links

- **Team sharing (Supabase Free)**, optional and off until a cloud is connected (`supabase/README.md`: create a project, run `supabase/migrations/0001_init.sql`, set `SUPABASE_URL` / `SUPABASE_ANON_KEY` repository variables, add an SMTP provider before inviting people). Sign in by email link (PKCE) or code. Project menu → *Share with your team*: save the project to the cloud, invite by email as editor or viewer, change roles, leave, delete from the cloud; projects shared with you open on any device.
  - **Sync** (`src/cloud/sync.ts`): two-way per project, every object compared with the last synced version by hash. Changed on both sides: this device's version is kept and sent, and counted. Deletions travel as markers. Viewers only receive. Runs every minute while visible, on focus and after decisions change. Pages travel as summaries (scores, findings, a small preview); screenshots never leave the device. Teammates' pages open as a summary in the Audit and their findings feed the Backlog.
  - **Security:** row-level security on every table (`supabase/test/rls.test.ts` checks it on a real Postgres in CI): members only, roles enforced, nobody can add themselves, a project always keeps an owner, size and count caps protect the free tier. The app refuses service-role or secret keys. Sign-in and sync state stay out of backups and device sync.
  - **Comments** on decisions and findings (Backlog, Decisions, shared page summaries), resolvable, with counts.
  - **Report links** (Reports → *Share a link*): the HTML report published for anyone with the link (`#/r/<token>`, shown in a sandbox without scripts), opens counted, withdraw any time. *Keep it up to date* rebuilds it when the project syncs from a device that has the pages captured (at most every 10 minutes).
- **Analytics connections** (Decisions → Data → *Connect analytics*):
  - **PostHog** through Reader extension 2.6: the personal API key is stored in the extension, checked with a test query, sent only to the PostHog host entered, and never readable by the page. Imports sessions per path (HogQL over `$pageview`, sessions with an optional conversion event).
  - **Google Analytics 4** with Google sign-in in the browser (read-only token, in memory for its hour): choose a property, import sessions and converted sessions (sessions × session key event rate) per page path. Needs an OAuth client ID (`VITE_GOOGLE_CLIENT_ID` or pasted in the app).
  - Built to PostHog's and Google's documented APIs; the PostHog path is tested end to end against a stand-in API, not yet against a live account.
- **Opportunity map** (Flows → *Traffic*, `src/flows/traffic.ts`): the main path with sessions per step from imported data (labelled as reach, not a funnel) or an ordered PostHog funnel with drop-off per step and the biggest drop marked; each step's friction is the summed priority of its flow and page findings.
- **Continuous audit** (`src/monitor/`): *Monitor this page* on a captured live page; the current capture is the first run. Due monitors (daily or weekly) are re-captured by the extension while the app is open in the browser that runs them. Each run is compared with the previous one: new critical or major problems, category drops of 10+ points, page drops of 5+, LCP 25% and 500 ms slower, CLS +0.05, TBT +200 ms; resolved problems are listed. Regressions show in the Audit's *Monitoring* list with a badge, a message and an optional browser notification. Monitors are shared with the project; teammates see results, and one browser runs them. Nothing runs while the app is closed (a scheduled runner outside the browser is the next step).

### Phase 1: projects, evidence, decisions, experiments, data

- **Projects** (`src/project/store.ts`). The switcher at the top of the sidebar (top bar on phones) holds one product's work together: audited pages, flows, paywall designs, CTA projects, Test Lab studies, decisions, experiments and data all carry a `projectId` and every workspace lists the active project's objects. Anything saved before projects existed belongs to *My first project*, so nothing moves on upgrade. A link to a page or flow in another project switches to it. A project can only be deleted when it is empty.
- **One evidence model** (`src/evidence/finding.ts`, `collect.ts`). Audit issues, flow issues and paywall scoring decisions become one `Finding` shape. Priority = severity points × confidence. The severity points are the same ones the Audit deducts for its category scores (critical 30, major 15, minor 6, note 0; the engine imports them), and confidence is a fixed factor per kind of evidence (measured 1, standard 0.9, research 0.8, convention 0.65, judgement 0.5, hypothesis 0.35). These are our weights, not probabilities, and the formula is shown on every finding.
- **Decisions workspace** (sidebar → Insights → Decisions):
  - *Backlog*: every finding in the project, ranked, with filters by source, hide decided or notes, and multi-select to decide on several at once.
  - *Decisions*: the ledger (`src/decisions/store.ts`). Each decision records what will be done, why, a snapshot of the findings it is based on, and a dated history. Moves made by hand: proposed → accepted → shipped, or dropped (a note is required). *Validated* and *refuted* only come from a concluded A/B test: a significant win or loss at the planned sample size, with no sample-ratio mismatch. *Make a decision…* is also on every audit issue and flow issue.
  - *Experiments* (`src/decisions/experiments.ts`, on `src/engine/stats.ts`): hypothesis (change, audience, metric, reason), A/B or before/after, sample size per version and duration from baseline rate, smallest change worth detecting, traffic, α and power. It warns when a test would run longer than 8 weeks or shorter than a full week, says what change is detectable in 4 weeks, and points to a moderated test when traffic is too low. Results entry shows the lift, the 95% interval and p, and a guarded verdict. A before/after comparison is reported as a difference, never as proof, and doesn't validate a decision.
  - *Data* (`src/decisions/data.ts`): import a page-traffic CSV (one row per page: page/path/URL plus sessions/visitors/users/views; conversions optional; GA4 comment lines, quoted thousands, totals rows and duplicate paths handled). Instructions for PostHog (a SQL insight) and GA4. Opportunity = priority × the page's share of sessions, shown with its formula; findings on pages without data are listed after, marked *no traffic data*. A decision's page data can fill in an experiment plan.
- **Tests:** `tests/phase1.test.tsx` (project scoping, scoring formula, the audit and backlog using the same points, adapters, CSV reading, opportunity order, a sample size cross-checked against the standard calculation, before/after without the split check, ledger rules, the workspace end to end) and the `decide` e2e scenario (new project, audit, backlog, data import, decision).

### Optimised version, Figma round trip, Design System, Reports

- **Optimised version (live, measured).** On a captured page, *Optimised version* lists the fixes that apply to its issues (text contrast, minimum text sizes, tap targets on touch sizes, visible focus, line length, unticking paid extras, hiding covering banners, page language). Reader extension 2.5+ loads the page again at the same sizes, applies them as style changes in your browser (`PATCH_FN` in `extension/background.js`; the app sends fix names only), captures and audits it. The comparison (`src/audit/optimise.ts`, `components/audit/OptimiseLive.tsx`) shows both renders side by side and the scores per size and category before and after, with resolved, still-open and new issues, all measured on the patched render. The preview is stored as its own audit page.
- **Back to Figma.** On a Figma page, *Export to Figma* saves `.csnotes.json` (`src/live/figmaNotes.ts`): numbered findings per frame and the fixes computable from the layers (WCAG contrast colour, 12px minimum text, 44px tap targets on phone frames, spacing snapped to 4px). In the plugin (*Send to audit → Bring the audit back*) the notes become Dev Mode annotations on the original frames, and an optimised duplicate is placed next to each frame with the fixes applied (`figma-plugin/src/notes.ts`; originals unchanged). Tested in a real Figma file.
- **Design System** workspace (`src/system/analyze.ts`): text and background colours, text sizes and fonts, spacing on the 4px scale, corner radii, button styles (rendered), same label with different styles, Figma components and hand-drawn buttons, across all chosen pages. Near-duplicate colours (ΔE < 5, CIE76) and text sizes 1px apart are flagged to merge. Proposed W3C design tokens (colours by role, type scale, spacing, radii) download as JSON that the Figma plugin's Tokens tab imports.
- **Reports** workspace (`src/reports/html.ts`, `src/reports/design.ts`): one self-contained HTML report for the chosen pages and flows; prints to PDF; the same content as JSON (`conversion-studio-design-report`). Per page: scores, annotated screenshots for the narrowest and widest size, then the **design analysis** run on the page's own copy at its widest width (design quality per category; visual hierarchy with the predicted order of attention; composition: sections, grid, spacing rhythm, balance, density; typography with the extracted and proposed scale; colour roles with swatches; components and button styles; element decisions with the context, entered or inferred), the **proposals** with their alternatives and trade-offs, and the **predicted change** with the first alternative of each applied to the copy and analysed again (measured on the copy; a prediction for the live page). **Original and proposed** pictures are real captures: with *Original and proposed pictures* ticked, the Reader extension captures the page again at that width with the proposals applied in the browser (a close-up of the first changed area and the first screen and a half); captured design-canvas edits are always included. Then a **roadmap by effort and impact** (quick wins, major projects, fill-ins, reconsider) across audit issues and design findings (for design findings effort and impact are estimated from severity and whether a style-only proposal exists, and marked so), and a **testing plan**: standard requirements verified by re-auditing; judgements and predictions as experiments with a hypothesis, method (a five-second or first-click test for visual changes, then an A/B test), primary metric from the visitor goal, guardrails and success criterion, with sample sizes for example baselines (two-sided, 95% confidence, 80% power). Every issue with evidence and basis, what passed, flows with route and effort, and limits follow. Markdown and CSV per page, Markdown per flow.
- **Navigation:** a left sidebar (desktop) opens with a **Design Analysis** section: *Analyze live website* and *Analyze Figma design* are one-click entry points from anywhere (`startAnalysis()` / the `cs:analyze` event); they open the Audit with the address field focused, or the Figma import highlighted. Below: Audit · Flows (Audit), Paywall & Checkout (its own Design / Strategy / Compare / Test switch) · CTA Studio (Studios), Decisions · Design System · Reports · Learn (Insights). The project switcher sits above Design Analysis. The sidebar collapses to icons with tooltips and remembers it; on phones the workspaces are bottom tabs and the two analysis buttons sit in the top bar.

### User flows (Flows workspace)

Maps how people move between pages or screens and checks the route to a goal (`src/flows/`, `components/flows/FlowsWorkspace.tsx`). Three sources: **Crawl** a live site from a start page (same host, up to 15 pages, 1–3 links deep, optional path filter; pricing, sign-up and checkout links are followed first; connections are the links each page actually contains); **Record** a journey (Reader extension 2.4 opens a window, you click through as a customer, it notes every page and the link or button that led there, then each page is captured fresh); **Figma** prototypes (frames sent with *Send to audit*; connections from their prototype links; one width class at a time, starting at the prototype's starting point). Captured pages are added to the Audit too.

The diagram lays screens out by distance from the start, with thumbnails, the route highlighted and dead ends, pass-through steps and unreachable screens marked; screens can be opened in the Audit and their role corrected. Choose start and goal: the shortest route; per step the choices on the first screen (Hick–Hyman decision time), form fields, whether the way on is below the first screen, and a Keystroke-Level Model time estimate (operators K 0.28s, P 1.1s, B 0.2s, H 0.4s, M 1.35s, scroll 1s; labelled as an estimate for a practised user). Checks: no route, dead ends, unreachable screens, pass-through steps, long routes, many form fields (Baymard), crowded decision steps, account required before prices (Baymard), paywall before any value, steps after choosing a plan, and in designs missing error, confirmation and processing states. The optimised route skips pass-through steps and defers optional fields, with before/after totals from the same model. Export: a Markdown flow report.

### Analyze a live design (web page, Figma frame or HTML)

Design menu → *Analyze a live page or Figma file…* (also in the new-design dialog and Strategy → *Analyze a competitor…*).

- **Web page, by address — production capture (Reader extension 2):** type the address, choose sizes (Mobile 390×844, Tablet 768×1024, Desktop 1440×900, any custom size later), press *Analyze page*. The extension (`extension/`, shipped as `conversion-studio-reader.zip` with the reader `collector.js`) drives the page with the Chrome DevTools protocol, the one Puppeteer and Playwright use: per size it sets device metrics, a phone/tablet user agent and touch, loads the page fresh (so layouts chosen at load time are real), waits for scripts, scrolls to trigger lazy content, takes a full-page screenshot (up to 6,000px; longer pages are marked as cut) and runs the reader for DOM positions and computed styles. Chrome shows a “started debugging this browser” bar meanwhile. *Capture a tab that's already open* does the same on a tab you have logged into or brought to a triggered paywall, without reloading. The extension's toolbar popup shows its status, opens Conversion Studio, and *Analyze this page* sends the current tab to the app, which asks you to confirm before capturing it. Everything stays in your browser; screenshots are kept in IndexedDB (not in backups or sync).
- **Capture studio** (`components/paywall/CaptureStudio.tsx`, audit in `src/live/visual.ts`): switch sizes, add a custom size, or see all side by side. Each size is audited on its own: main button position (first screen or how far down), size, contrast, covered by fixed layers, rival buttons; headline order, type sizes, fonts; plans visible without scrolling, recommended plan, price prominence; body size, line length and spacing, WCAG contrast; first-screen checklist (headline, price, button, trust); sideways overflow (with the zoom-out it causes on phones, so sizes are judged as seen), form fields under 16px, small targets, banners covering the screen; trust signals; pre-ticked boxes, timers, small-print terms. Across sizes: plans missing on some sizes, different button labels or prices, the button in the first screen on some sizes only. Findings are numbered markers on the screenshot with highlighted areas; *Inspect elements* outlines the main button, buttons, headline, prices, plan cards, fields, checkboxes and fixed layers with their measurements, issues and recommendations. Every finding states its basis: standard, research, convention or heuristic.
- **Original vs optimised:** the production screenshot beside an optimised rebuild (real plans, prices, features and claims from the page; nothing invented). Each applicable recommendation can be switched on or off; heuristic UX and conversion-potential scores are shown for both and labelled as predictions. Measured results come only from running both versions in *Test*. Layout changes that only make sense on the real page are listed for the design tool.
- **Web page, by bookmarklet:** drag the *Analyze with Conversion Studio* button to your bookmarks bar once, open the pricing or checkout page and click it. It reads the page as rendered in your browser (texts with colours and sizes, buttons, plan cards, form fields, checkboxes, a 1.2 s check for ticking timers) and opens the analysis here. The data travels in the link's `#fragment`, which browsers never send to a server. Sites can't be read directly from the app because browsers block cross-site reads (CORS); *Try reading directly* works only for the few that allow it. Content inside iframes (often the payment form) isn't readable and is reported as such.
- **Figma, by copy and paste (no token):** select one screen, several screens, a section or the screens of a prototype in Figma, press Ctrl/Cmd+C, and paste into the *Figma* tab. Figma's clipboard carries a compressed binary scene with its own schema (“fig-kiwi”); `src/live/kiwi.ts` decodes it in the browser by interpreting that schema (no generated code), and `figmaScene.ts` rebuilds the layers: positions, component instances from the component copies Figma includes (overrides, text and visibility properties, variants) and prototype connections. This relies on Figma's internal format: if it changes, the paste falls back to fetching the copied nodes over the API (current clipboards include their ids) when a token is set, or asks for a link.
- **Figma, by link (token):** a frame, section or prototype link plus a personal access token with the `file_content:read` scope. A prototype link (`/proto/…`) is followed from its starting point, fetching each screen its connections reach (up to 24). A section becomes a flow of its frames. The token is sent only to api.figma.com and kept only if you tick *Remember*. Buttons, checkboxes and inputs are recognised by layer names.
- **Flows and prototypes:** several screens are analyzed together. Each screen gets a role (plans, checkout details, payment, confirmation, other) guessed from its content, which you can correct. Flow checks: steps from the plans to payment along the prototype, a way to close or skip the paywall (and guilt-trip wording), a higher amount or fee appearing after the plans (drip pricing), an account required before paying, and for prototypes: dead ends, screens unreachable from the start, main buttons without a connection, checkout screens without a way back. The per-screen measurements are merged with the screen named in each example, and the answers take the checkout steps, late fees, account and decline from the flow. Code: `src/live/flow.ts`. Tested with real clipboard payloads from [gridaco/grida](https://github.com/gridaco/grida) (Apache-2.0, in `tests/fixtures/figma/`).
- **HTML:** paste or upload saved HTML. Without layout, contrast, sizes and tap targets can't be measured; the report says so.

The review shows **measured checks** (text contrast, small print, tap targets 44/24 px, pre-ticked boxes, ticking timers, competing main buttons, iframes) and an **evidence table**: every audit answer is marked *found on the page*, *guessed* or *not found*, with the text it came from. Check and edit the answers, then the page is rebuilt as a design with its real plan names, prices, features and button labels, scored, and the live report stays on the Score tab. Code: `src/live/` (`collect.ts` is self-contained so the bookmarklet can carry it). Tested on linear.app and notion.com pricing pages.

### Automated accessibility check

Score tab → *Run automated accessibility check*: every stage (paywall, each checkout step with and without errors, confirmation) is rendered at true size and tested with **axe-core** (WCAG 2.0–2.2 A/AA), plus keyboard order, positive-tabindex, error-to-field linking and error announcement checks. Automated checks find only part of the problems; the report says so.

### Figma

- **Figma plugin** (`figma-plugin/`, see its README): build an app export as editable Figma layers (variables Light/Dark, text styles, components, desktop + mobile screens, every checkout step, a clickable prototype, decisions as Dev Mode annotations), score any selected frame, two-way token sync, and Code Connect file generation.
- **App side:** Export → *Figma plugin file*; Style → *Import tokens* (W3C DTCG from Figma, Tokens Studio or a design system).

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
5. **Drafts are capped at 75.** A button whose supporting text or value proposition is still the template's (and not confirmed as true with "These claims are true for my product"), or a paywall with template placeholders still to fill in (testimonial, social-proof number…), is labelled **Draft** and capped at 75, with the items listed. A blank template no longer scores like a finished design.

Evidence levels: **standard** (WCAG), **research** (NN/g, Baymard, FTC, academic), **convention** (Apple HIG, Material, common practice), **hypothesis** (needs testing). No conversion statistics are used or invented.

## Design system

The interface follows shadcn/ui principles (semantic tokens, a variant/size API, one radius base) without adding its dependencies; components live in `src/components/ui.tsx`.

- **Tokens:** `design/tokens.mjs` is the single source. `npm run tokens` writes `src/theme.css` (CSS variables for light and dark); `tailwind.config.js` reads the same file. Roles: `background`, `foreground`, `card`, `muted`, `subtle-foreground`, `border`, `border-strong`, `input`, `ring`, `primary`, `hover`, `selected`, and the status roles `destructive`, `serious`, `warning`, `success`, `info` (each with `-foreground` for text on the fill and `-text` for text on surfaces).
- **Scales:** type 11/12/13/14/16/20/24/28/36 px (Geist, Geist Mono); radius from one base (10px); shadows `xs`/`sm`/`md`/`lg`/`frame` per theme; motion 120/160/240 ms, switched off under `prefers-reduced-motion`; z-index layers for sticky, dropdown, overlay, modal, popover and toast.
- **Components:** `Btn`/`buttonCls` (primary, default, outline, secondary, ghost, destructive, link × xs/sm/md/lg/icon), `Field`, `Text`, `Select`, `Toggle`, `Segmented`, `Tabs`, `PageTabs`, `Badge`, `Alert`, `Modal` (focus trap, Escape, focus restore), `Menu` (arrow, Home/End keys), `Toaster`, `Spinner`, `Skeleton`, `EmptyState`, `Card`, `Stat`, `Kbd`, `Separator`. Pages use these rather than their own styling.
- **States:** one global `:focus-visible` ring (2px, `ring` token, ≥3:1), hover via `bg-hover`, selection via `bg-selected`/`aria-pressed`, disabled at 50% with `cursor-not-allowed`.
- **Checks:** `tests/tokens.test.ts` measures WCAG contrast for every text/surface pair, status text on its own tint and foregrounds on fills in both themes (4.5:1 text, 3:1 borders, inputs and focus rings), and fails if `theme.css` is stale. `node e2e/run.mjs tour` screenshots every screen in light and dark and runs axe-core (WCAG 2.2 A/AA) on each; it fails on any violation. Set `TOUR_W=390` for the phone layout.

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
