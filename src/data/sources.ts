// Structured research library. Rules reference sources by id, so updating a
// URL or note here updates every recommendation that cites it.
// "verified" = the page was opened while building this library (2026-11-28).

export type SourceKind = 'standard' | 'guideline' | 'research' | 'article';

export interface Source {
  id: string;
  title: string;
  org: string;
  url: string;
  kind: SourceKind;
  note: string;
  verified: boolean;
}

/** Compact label used on citation chips. */
export const shortName = (s: Source) =>
  s.org.startsWith('W3C') ? 'WCAG' : s.org.startsWith('Nielsen') ? 'NN/g' : s.org.startsWith('U.S. FTC') ? 'FTC' : s.org.startsWith('Mathur') ? 'Mathur 2019' : s.org.startsWith('Harry') ? 'Brignull' : s.org.startsWith('Kohavi') ? 'Kohavi 2020' : s.org.startsWith('Google Search') ? 'Google' : s.org.startsWith('Baymard') ? 'Baymard' : s.org.split(' ')[0];

export const SOURCES: Source[] = [
  { id: 'wcag-target-min', title: 'Understanding SC 2.5.8 Target Size (Minimum)', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html', kind: 'standard', note: 'AA: pointer targets at least 24×24 CSS px, or sufficiently spaced.', verified: true },
  { id: 'wcag-target-enh', title: 'Understanding SC 2.5.5 Target Size (Enhanced)', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html', kind: 'standard', note: 'AAA: targets at least 44×44 CSS px.', verified: false },
  { id: 'wcag-new-22', title: "What's New in WCAG 2.2", org: 'W3C WAI', url: 'https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/', kind: 'standard', note: 'Nine new success criteria incl. 2.4.11, 2.5.8; 4.1.1 removed.', verified: true },
  { id: 'wcag-contrast', title: 'Understanding SC 1.4.3 Contrast (Minimum)', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html', kind: 'standard', note: '4.5:1 for normal text, 3:1 for large text (≥24px, or ≥18.66px bold).', verified: false },
  { id: 'wcag-non-text', title: 'Understanding SC 1.4.11 Non-text Contrast', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html', kind: 'standard', note: '3:1 for visual information required to identify components and states.', verified: false },
  { id: 'wcag-focus-visible', title: 'Understanding SC 2.4.7 Focus Visible', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html', kind: 'standard', note: 'AA: keyboard focus indicator must be visible.', verified: false },
  { id: 'wcag-focus-obscured', title: 'Understanding SC 2.4.11 Focus Not Obscured (Minimum)', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html', kind: 'standard', note: 'AA: focused item must not be entirely hidden by author content (sticky bars, banners).', verified: true },
  { id: 'wcag-focus-appearance', title: 'Understanding SC 2.4.13 Focus Appearance', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html', kind: 'standard', note: 'AAA: focus indicator ≥2px perimeter-equivalent area with 3:1 change in contrast.', verified: false },
  { id: 'wcag-name-role', title: 'Understanding SC 4.1.2 Name, Role, Value', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html', kind: 'standard', note: 'Controls need a programmatically determinable accessible name.', verified: false },
  { id: 'wcag-label-in-name', title: 'Understanding SC 2.5.3 Label in Name', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html', kind: 'standard', note: 'Accessible name must contain the visible label text (speech-input users).', verified: false },
  { id: 'wcag-use-of-color', title: 'Understanding SC 1.4.1 Use of Color', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html', kind: 'standard', note: 'Colour must not be the only means of conveying meaning.', verified: false },
  { id: 'wcag-animation', title: 'Understanding SC 2.3.3 Animation from Interactions', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html', kind: 'standard', note: 'AAA: motion triggered by interaction can be disabled.', verified: false },
  { id: 'wcag-status', title: 'Understanding SC 4.1.3 Status Messages', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html', kind: 'standard', note: 'Status changes (loading, success, error) must be announced without moving focus.', verified: false },
  { id: 'wcag-resize', title: 'Understanding SC 1.4.4 Resize Text', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html', kind: 'standard', note: 'Text can scale to 200% without loss of content or function.', verified: false },
  { id: 'wcag-reflow', title: 'Understanding SC 1.4.10 Reflow', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/reflow.html', kind: 'standard', note: 'Content works at 320 CSS px wide without 2-D scrolling.', verified: false },
  { id: 'wcag-timing', title: 'Understanding SC 2.2.1 Timing Adjustable', org: 'W3C WAI', url: 'https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html', kind: 'standard', note: 'Time limits must be adjustable; auto-dismissing content can fail this.', verified: false },
  { id: 'apple-hig-a11y', title: 'Human Interface Guidelines — Accessibility', org: 'Apple', url: 'https://developer.apple.com/design/human-interface-guidelines/accessibility', kind: 'guideline', note: 'Recommends a minimum 44×44 pt hit target for controls.', verified: false },
  { id: 'apple-hig-buttons', title: 'Human Interface Guidelines — Buttons', org: 'Apple', url: 'https://developer.apple.com/design/human-interface-guidelines/buttons', kind: 'guideline', note: 'Button roles (normal, primary, cancel, destructive) and labelling guidance.', verified: false },
  { id: 'material-a11y', title: 'Material Design — Accessibility: layout & typography', org: 'Google', url: 'https://m2.material.io/design/usability/accessibility.html#layout-and-typography', kind: 'guideline', note: 'Touch targets at least 48×48 dp (~9 mm).', verified: false },
  { id: 'material-buttons', title: 'Material Design 3 — Buttons', org: 'Google', url: 'https://m3.material.io/components/buttons/guidelines', kind: 'guideline', note: 'Emphasis levels: filled (highest), tonal, outlined, text (lowest).', verified: false },
  { id: 'material-motion', title: 'Material Design 3 — Easing and duration', org: 'Google', url: 'https://m3.material.io/styles/motion/easing-and-duration', kind: 'guideline', note: 'Short, purposeful durations for small components; easing tokens.', verified: true },
  { id: 'nng-ui-copy', title: 'UI Copy: UX Guidelines for Command Names and Keyboard Shortcuts', org: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/ui-copy/', kind: 'research', note: 'Lead commands with specific verbs; generic labels like "Next" can be vague.', verified: true },
  { id: 'nng-get-started', title: '"Get Started" Stops Users', org: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/get-started/', kind: 'research', note: 'Vague "Get Started" CTAs push information-seekers into sign-up flows and erode trust.', verified: true },
  { id: 'nng-popups', title: 'Popups: 10 Problematic Trends and Alternatives', org: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/popups/', kind: 'research', note: "Don't prompt before users can get value, or during critical tasks.", verified: true },
  { id: 'nng-overlay', title: 'Popups: Hated Since the 90s', org: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/overlay-overload/', kind: 'research', note: 'Survey: popups among most hated ad techniques; modal overlays most disruptive.', verified: true },
  { id: 'nng-response-times', title: 'Response Times: The 3 Important Limits', org: 'Nielsen Norman Group', url: 'https://www.nngroup.com/articles/response-times-3-important-limits/', kind: 'research', note: '0.1 s feels instant; 1 s keeps flow; >10 s needs progress feedback.', verified: true },
  { id: 'baymard-checkout', title: 'Cart & Checkout Usability Research', org: 'Baymard Institute', url: 'https://baymard.com/research/checkout-usability', kind: 'research', note: 'Large-scale checkout testing, incl. primary button placement and order review.', verified: true },
  { id: 'google-interstitials', title: 'Avoid intrusive interstitials and dialogs', org: 'Google Search Central', url: 'https://developers.google.com/search/docs/appearance/avoid-intrusive-interstitials', kind: 'guideline', note: 'Full-page and content-obscuring promotional dialogs are considered intrusive.', verified: true },
  { id: 'ftc-dark-patterns', title: 'Bringing Dark Patterns to Light (staff report)', org: 'U.S. FTC', url: 'https://www.ftc.gov/reports/bringing-dark-patterns-light', kind: 'research', note: 'Sept 2022 report on manipulative design incl. false urgency and scarcity.', verified: true },
  { id: 'mathur-2019', title: 'Dark Patterns at Scale: Findings from a Crawl of 11K Shopping Websites', org: 'Mathur et al., Princeton / UChicago (CSCW 2019)', url: 'https://arxiv.org/abs/1907.07032', kind: 'research', note: 'Documents fake countdowns, false scarcity and confirmshaming in the wild.', verified: false },
  { id: 'deceptive-design', title: 'Deceptive Patterns — Types', org: 'Harry Brignull / deceptive.design', url: 'https://www.deceptive.design/types', kind: 'article', note: 'Catalogue incl. confirmshaming, fake urgency, fake scarcity, nagging.', verified: false },
  { id: 'trustmary', title: 'CTA Button Examples', org: 'Trustmary', url: 'https://trustmary.com/lead-generation/cta-button-examples/', kind: 'article', note: 'Practitioner guidance: action verbs, specificity, contrast, place near social proof, A/B test.', verified: true },
  { id: 'evan-miller', title: 'Sample Size Calculator', org: 'Evan Miller', url: 'https://www.evanmiller.org/ab-testing/sample-size.html', kind: 'article', note: 'Reference for two-proportion sample size; use to cross-check this tool.', verified: false },
  { id: 'kohavi-2020', title: 'Trustworthy Online Controlled Experiments', org: 'Kohavi, Tang & Xu (Cambridge UP, 2020)', url: 'https://experimentguide.com/', kind: 'research', note: 'Guardrail metrics, sample-ratio mismatch checks, peeking risks.', verified: false },
];

export const sourceById = (id: string) => SOURCES.find((s) => s.id === id);
