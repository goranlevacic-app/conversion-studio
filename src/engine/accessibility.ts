import type { CTAConfig, Finding } from './types';
import { contrast, isLargeText, adjustForContrast, bestTextOn } from './color';
import { effectiveSize, platformIsTouch } from './geometry';
import { mergeCTA } from './defaults';

/** Colours the label is actually rendered on (both gradient stops for gradients). */
export function textBackgrounds(c: CTAConfig): string[] {
  const v = c.visual;
  if (v.variant !== 'solid') return [v.surfaceBg];
  return v.gradient.enabled ? [v.bg, v.gradient.to] : [v.bg];
}

export function textContrast(c: CTAConfig): number {
  return Math.min(...textBackgrounds(c).map((bg) => contrast(c.visual.fg, bg)));
}

/** Contrast of the component boundary against its surface (solid fill or border). */
export function boundaryContrast(c: CTAConfig): number {
  const v = c.visual;
  const fills = v.variant === 'solid' ? textBackgrounds(c).map((bg) => contrast(bg, v.surfaceBg)) : [1];
  const border = v.borderWidth > 0 && v.borderStyle !== 'none' ? contrast(v.borderColor, v.surfaceBg) : 1;
  return Math.max(Math.min(...fills), border);
}

export interface A11yCheck {
  id: string;
  name: string;
  wcag: string;
  status: 'pass' | 'fail' | 'warn' | 'info';
  value?: string;
  finding?: Finding;
}

export function accessibilityChecks(c: CTAConfig): A11yCheck[] {
  const v = c.visual;
  const ix = c.interaction;
  const checks: A11yCheck[] = [];
  const touch = platformIsTouch(c);
  const size = effectiveSize(c);

  // 1. Text contrast (1.4.3)
  const tc = textContrast(c);
  const large = isLargeText(v.fontSize, v.fontWeight);
  const need = large ? 3 : 4.5;
  if (tc < need) {
    const bgs = textBackgrounds(c);
    checks.push({ id: 'text-contrast', name: 'Text contrast', wcag: '1.4.3 (AA)', status: 'fail', value: `${tc.toFixed(2)}:1 (needs ${need}:1)`, finding: {
      ruleId: 'a11y.text-contrast', category: 'accessibility', severity: 'critical', evidence: 'standard', wcag: '1.4.3 (AA)',
      title: `Label contrast ${tc.toFixed(2)}:1 is below ${need}:1`, detail: `${large ? 'Large' : 'Normal'}-size text needs at least ${need}:1 against its background${bgs.length > 1 ? ' (checked against both gradient stops)' : ''}.`,
      suggestion: 'Increase contrast between label and background.', deduction: 40, sources: ['wcag-contrast'],
      fixLabel: 'Fix text colour', fix: (x) => {
        const worst = textBackgrounds(x).sort((a, b) => contrast(x.visual.fg, a) - contrast(x.visual.fg, b))[0];
        const best = bestTextOn(worst);
        const fg = textBackgrounds(x).every((bg) => contrast(best, bg) >= need) ? best : adjustForContrast(x.visual.fg, worst, need);
        return mergeCTA(x, { visual: { fg } });
      },
    } });
  } else checks.push({ id: 'text-contrast', name: 'Text contrast', wcag: '1.4.3 (AA)', status: 'pass', value: `${tc.toFixed(2)}:1` });

  // 2. Non-text contrast / boundary (1.4.11) — advisory for buttons identified by text
  const bc = boundaryContrast(c);
  if (bc < 3 && (v.variant === 'outline' || v.variant === 'solid')) {
    checks.push({ id: 'boundary', name: 'Boundary / non-text contrast', wcag: '1.4.11 (AA)', status: 'warn', value: `${bc.toFixed(2)}:1`, finding: {
      ruleId: 'a11y.boundary', category: 'accessibility', severity: 'medium', evidence: 'standard', wcag: '1.4.11 (AA)',
      title: `Button shape contrast ${bc.toFixed(2)}:1 vs surface`, detail: 'A boundary is not strictly required when the text label identifies the control, but a low-contrast fill or border makes the clickable area hard to perceive for low-vision users.',
      suggestion: 'Aim for 3:1 between button fill/border and the surface.', deduction: 12, sources: ['wcag-non-text'],
      fixLabel: v.variant === 'outline' ? 'Darken border' : 'Adjust fill', fix: (x) => x.visual.variant === 'outline'
        ? mergeCTA(x, { visual: { borderColor: adjustForContrast(x.visual.borderColor, x.visual.surfaceBg, 3), borderWidth: Math.max(1, x.visual.borderWidth) } })
        : (() => { const bg = adjustForContrast(x.visual.bg, x.visual.surfaceBg, 3); return mergeCTA(x, { visual: { bg, borderColor: bg, gradient: { ...x.visual.gradient, to: adjustForContrast(x.visual.gradient.to, x.visual.surfaceBg, 3) }, fg: bestTextOn(bg) } }); })(),
    } });
  } else checks.push({ id: 'boundary', name: 'Boundary / non-text contrast', wcag: '1.4.11 (AA)', status: v.variant === 'ghost' || v.variant === 'text' ? 'info' : 'pass', value: v.variant === 'ghost' || v.variant === 'text' ? 'No boundary (text-identified)' : `${bc.toFixed(2)}:1` });

  // 3. Target size (2.5.8 AA, 2.5.5 AAA, platform)
  const minSide = Math.min(size.width, size.height);
  const platformMin = c.context.platform === 'kiosk' ? 60 : c.context.platform === 'native-mobile' ? 44 : touch ? 44 : 24;
  if (minSide < 24) {
    checks.push({ id: 'target', name: 'Target size', wcag: '2.5.8 (AA)', status: 'fail', value: `${Math.round(size.width)}×${Math.round(size.height)}px`, finding: {
      ruleId: 'a11y.target-min', category: 'accessibility', severity: 'critical', evidence: 'standard', wcag: '2.5.8 (AA)',
      title: `Target ${Math.round(minSide)}px is below the 24×24px minimum`, detail: 'WCAG 2.2 requires pointer targets of at least 24×24 CSS px unless sufficiently spaced.',
      suggestion: 'Raise min-height / min-width (padding can enlarge the hit area).', deduction: 40, sources: ['wcag-target-min'],
      fixLabel: `Set min target ${touch ? 44 : 24}px`, fix: (x) => mergeCTA(x, { visual: { minTarget: touch ? 44 : 24, height: Math.max(x.visual.height, touch ? 44 : 24) } }),
    } });
  } else if (minSide < platformMin) {
    checks.push({ id: 'target', name: 'Target size', wcag: '2.5.8 (AA) · platform', status: 'warn', value: `${Math.round(size.width)}×${Math.round(size.height)}px`, finding: {
      ruleId: 'a11y.target-platform', category: 'accessibility', severity: 'medium', evidence: 'convention', wcag: '2.5.5 (AAA)',
      title: `Target ${Math.round(minSide)}px passes AA but is below the ${platformMin}px platform guidance`, detail: c.context.platform === 'kiosk' ? 'Public kiosks are used standing, often by first-time users; generous targets are a common convention.' : 'Apple HIG recommends 44×44pt; Material recommends 48×48dp; WCAG 2.5.5 (AAA) asks for 44×44px.',
      suggestion: `Use at least ${platformMin}px for touch.`, deduction: 14, sources: ['apple-hig-a11y', 'material-a11y', 'wcag-target-enh'],
      fixLabel: `Set ${platformMin}px min target`, fix: (x) => mergeCTA(x, { visual: { minTarget: platformMin, height: Math.max(x.visual.height, platformMin) } }),
    } });
  } else checks.push({ id: 'target', name: 'Target size', wcag: '2.5.8 (AA)', status: 'pass', value: `${Math.round(size.width)}×${Math.round(size.height)}px` });

  // 4. Focus visible (2.4.7) & focus contrast (2.4.13 AAA)
  if (!ix.focusVisible || v.focusWidth <= 0) {
    checks.push({ id: 'focus', name: 'Focus indicator', wcag: '2.4.7 (AA)', status: 'fail', finding: {
      ruleId: 'a11y.focus', category: 'accessibility', severity: 'critical', evidence: 'standard', wcag: '2.4.7 (AA)',
      title: 'No visible keyboard focus indicator', detail: 'Keyboard users cannot see which control is focused.', suggestion: 'Use a :focus-visible ring of at least 2px with 3:1 contrast.',
      deduction: 35, sources: ['wcag-focus-visible', 'wcag-focus-appearance'], fixLabel: 'Add 3px focus ring',
      fix: (x) => mergeCTA(x, { interaction: { focusVisible: true }, visual: { focusWidth: 3, focusOffset: 2, focusColor: adjustForContrast(x.visual.focusColor, x.visual.surfaceBg, 3) } }),
    } });
  } else {
    const fc = contrast(v.focusColor, v.surfaceBg);
    if (fc < 3 || v.focusWidth < 2) checks.push({ id: 'focus', name: 'Focus indicator', wcag: '2.4.13 (AAA)', status: 'warn', value: `${v.focusWidth}px · ${fc.toFixed(2)}:1`, finding: {
      ruleId: 'a11y.focus-appearance', category: 'accessibility', severity: 'medium', evidence: 'standard', wcag: '2.4.13 (AAA)',
      title: 'Focus ring is thin or low-contrast', detail: `Ring is ${v.focusWidth}px at ${fc.toFixed(2)}:1 against the surface. 2.4.13 asks for ≥2px and a 3:1 change.`,
      suggestion: 'Use a ≥2px ring with ≥3:1 contrast against adjacent colours.', deduction: 10, sources: ['wcag-focus-appearance'], fixLabel: 'Strengthen focus ring',
      fix: (x) => mergeCTA(x, { visual: { focusWidth: Math.max(2, x.visual.focusWidth), focusColor: adjustForContrast(x.visual.focusColor, x.visual.surfaceBg, 3) } }),
    } });
    else checks.push({ id: 'focus', name: 'Focus indicator', wcag: '2.4.7 / 2.4.13', status: 'pass', value: `${v.focusWidth}px · ${fc.toFixed(2)}:1` });
  }

  // 5. Focus not obscured (2.4.11) — sticky / floating placements
  if (c.context.placement === 'sticky-footer' || c.context.placement === 'fab') {
    checks.push({ id: 'obscured', name: 'Focus not obscured', wcag: '2.4.11 (AA)', status: 'warn', finding: {
      ruleId: 'a11y.obscured', category: 'accessibility', severity: 'low', evidence: 'standard', wcag: '2.4.11 (AA)',
      title: 'Sticky CTA can hide focused content', detail: 'Fixed bars and floating buttons can cover elements that receive keyboard focus underneath them.',
      suggestion: 'Add scroll-padding-bottom equal to the bar height so focused elements scroll clear of it.', deduction: 5, sources: ['wcag-focus-obscured'],
    } });
  } else checks.push({ id: 'obscured', name: 'Focus not obscured', wcag: '2.4.11 (AA)', status: 'pass', value: 'In-flow placement' });

  // 6. Accessible name (4.1.2) & label in name (2.5.3)
  const label = c.copy.label.trim();
  const aria = c.copy.ariaLabel.trim();
  if (!label && !aria) {
    checks.push({ id: 'name', name: 'Accessible name', wcag: '4.1.2 (A)', status: 'fail', finding: {
      ruleId: 'a11y.name', category: 'accessibility', severity: 'critical', evidence: 'standard', wcag: '4.1.2 (A)',
      title: 'Button has no accessible name', detail: 'Screen readers will announce only “button”.', suggestion: 'Provide a visible label or aria-label.',
      deduction: 50, sources: ['wcag-name-role'], fixLabel: 'Add aria-label', fix: (x) => mergeCTA(x, { copy: { ariaLabel: x.context.purpose === 'purchase' ? 'Add to cart' : 'Continue' } }),
    } });
  } else if (label && aria && !aria.toLowerCase().includes(label.toLowerCase())) {
    checks.push({ id: 'name', name: 'Label in name', wcag: '2.5.3 (A)', status: 'fail', value: `“${aria}”`, finding: {
      ruleId: 'a11y.label-in-name', category: 'accessibility', severity: 'high', evidence: 'standard', wcag: '2.5.3 (A)',
      title: 'aria-label does not contain the visible label', detail: `Speech-input users say “${label}”, but the accessible name is “${aria}”.`,
      suggestion: 'Start the aria-label with the visible text, or remove the override.', deduction: 25, sources: ['wcag-label-in-name'],
      fixLabel: 'Remove aria-label override', fix: (x) => mergeCTA(x, { copy: { ariaLabel: '' } }),
    } });
  } else checks.push({ id: 'name', name: 'Accessible name', wcag: '4.1.2 / 2.5.3', status: 'pass', value: `“${aria || label}”` });

  // 7. Colour dependency (1.4.1) — destructive meaning conveyed by red only
  if (c.context.purpose === 'destructive' && !/delete|remove|cancel|erase|discard|deactivate|close|leave/i.test(label) && v.icon !== 'trash') {
    checks.push({ id: 'color-only', name: 'Use of colour', wcag: '1.4.1 (A)', status: 'fail', finding: {
      ruleId: 'a11y.color-only', category: 'accessibility', severity: 'high', evidence: 'standard', wcag: '1.4.1 (A)',
      title: 'Destructive intent conveyed by colour only', detail: 'If only the red colour signals danger, colour-blind and screen-reader users miss it.', suggestion: 'Say it in the label (“Delete project”) and/or add an icon.',
      deduction: 20, sources: ['wcag-use-of-color'], fixLabel: 'Add trash icon + label', fix: (x) => mergeCTA(x, { visual: { icon: 'trash', iconPos: 'left' }, copy: { label: 'Delete project' } }),
    } });
  } else checks.push({ id: 'color-only', name: 'Use of colour', wcag: '1.4.1 (A)', status: 'pass', value: 'Meaning in text' });

  // 8. Reduced motion (2.3.3 AAA)
  const animated = ix.hover === 'lift' || ix.pressScale < 1 || c.trigger.appear !== 'none' || ix.easing === 'spring';
  if (animated && !ix.respectReducedMotion) {
    checks.push({ id: 'motion', name: 'Reduced motion', wcag: '2.3.3 (AAA)', status: 'warn', finding: {
      ruleId: 'a11y.motion', category: 'accessibility', severity: 'medium', evidence: 'standard', wcag: '2.3.3 (AAA)',
      title: 'Animations ignore prefers-reduced-motion', detail: 'Users with vestibular disorders can be affected by motion they did not ask for.', suggestion: 'Disable transforms/slide-ins under prefers-reduced-motion: reduce.',
      deduction: 12, sources: ['wcag-animation'], fixLabel: 'Respect reduced motion', fix: (x) => mergeCTA(x, { interaction: { respectReducedMotion: true } }),
    } });
  } else checks.push({ id: 'motion', name: 'Reduced motion', wcag: '2.3.3 (AAA)', status: 'pass', value: animated ? 'Respected' : 'No motion' });

  // 9. Status messages (4.1.3)
  if (ix.loading !== 'none' && !ix.announceStatus) {
    checks.push({ id: 'status', name: 'Loading / status announced', wcag: '4.1.3 (AA)', status: 'fail', finding: {
      ruleId: 'a11y.status', category: 'accessibility', severity: 'high', evidence: 'standard', wcag: '4.1.3 (AA)',
      title: 'Loading, success and error are not announced', detail: 'Screen-reader users won’t know the action is processing or whether it succeeded.', suggestion: 'Use aria-busy on the button and an aria-live="polite" region for results.',
      deduction: 20, sources: ['wcag-status'], fixLabel: 'Announce status', fix: (x) => mergeCTA(x, { interaction: { announceStatus: true } }),
    } });
  } else checks.push({ id: 'status', name: 'Loading / status announced', wcag: '4.1.3 (AA)', status: ix.loading === 'none' ? 'info' : 'pass', value: ix.loading === 'none' ? 'No async state' : 'aria-live' });

  // 10. Disabled state explanation (convention)
  if (!ix.disabledReason.trim() && ['form', 'checkout'].includes(c.context.placement)) {
    checks.push({ id: 'disabled', name: 'Disabled state', wcag: 'Advisory', status: 'warn', finding: {
      ruleId: 'a11y.disabled', category: 'accessibility', severity: 'low', evidence: 'convention',
      title: 'No explanation for the disabled state', detail: 'Disabled buttons in forms are often skipped by keyboard focus and give no reason. Many teams keep the button enabled and validate on submit instead.',
      suggestion: 'Explain what is missing, or keep it enabled and show inline errors.', deduction: 5, sources: ['wcag-status'],
      fixLabel: 'Add disabled reason', fix: (x) => mergeCTA(x, { interaction: { disabledReason: 'Complete the required fields to continue' } }),
    } });
  } else checks.push({ id: 'disabled', name: 'Disabled state', wcag: 'Advisory', status: 'pass', value: ix.disabledReason ? 'Explained' : 'n/a' });

  // 11. Text scaling (1.4.4) — fixed height / width clipping
  if (size.overflow || (v.layout === 'fixed' && size.contentW * 1.3 > v.width)) {
    checks.push({ id: 'scaling', name: 'Text scaling (200%)', wcag: '1.4.4 (AA)', status: size.overflow ? 'fail' : 'warn', finding: {
      ruleId: 'a11y.scaling', category: 'accessibility', severity: size.overflow ? 'high' : 'low', evidence: 'standard', wcag: '1.4.4 (AA)',
      title: size.overflow ? 'Label overflows the fixed width' : 'Fixed width leaves little room for text scaling or translation', detail: 'Fixed-width buttons clip when text is enlarged or translated.',
      suggestion: 'Use content-adaptive width with min-width, or allow wrapping.', deduction: size.overflow ? 20 : 5, sources: ['wcag-resize'],
      fixLabel: 'Switch to content width', fix: (x) => mergeCTA(x, { visual: { layout: 'content' } }),
    } });
  } else checks.push({ id: 'scaling', name: 'Text scaling (200%)', wcag: '1.4.4 (AA)', status: 'pass', value: v.layout === 'fixed' ? 'Fits' : 'Adaptive' });

  // 12. Reflow (1.4.10)
  if (v.layout === 'fixed' && v.width > 320) {
    checks.push({ id: 'reflow', name: 'Responsive reflow (320px)', wcag: '1.4.10 (AA)', status: 'warn', finding: {
      ruleId: 'a11y.reflow', category: 'accessibility', severity: 'medium', evidence: 'standard', wcag: '1.4.10 (AA)',
      title: `Fixed width ${v.width}px exceeds a 320px viewport`, detail: 'At 400% zoom or on narrow phones, the button forces horizontal scrolling.', suggestion: 'Add max-width: 100%.',
      deduction: 10, sources: ['wcag-reflow'], fixLabel: 'Use full width on small screens', fix: (x) => mergeCTA(x, { visual: { layout: 'content' } }),
    } });
  } else checks.push({ id: 'reflow', name: 'Responsive reflow (320px)', wcag: '1.4.10 (AA)', status: 'pass', value: 'OK' });

  // 13. Keyboard (2.1.1) — native button is assumed; flag custom confirm step without focus mgmt
  checks.push({ id: 'keyboard', name: 'Keyboard operable', wcag: '2.1.1 (A)', status: 'pass', value: 'Native <button>, Enter/Space' });

  // 14. Timing (2.2.1)
  if (c.trigger.durationMs > 0 && c.trigger.durationMs < 20000) {
    checks.push({ id: 'timing', name: 'Auto-dismiss timing', wcag: '2.2.1 (A)', status: 'warn', value: `${c.trigger.durationMs / 1000}s`, finding: {
      ruleId: 'a11y.timing', category: 'accessibility', severity: 'medium', evidence: 'standard', wcag: '2.2.1 (A)',
      title: `CTA disappears after ${c.trigger.durationMs / 1000}s`, detail: 'Users who read slowly or navigate by keyboard/screen reader may not reach it in time.',
      suggestion: 'Keep it until dismissed, or pause the timer on hover/focus (≥20s).', deduction: 12, sources: ['wcag-timing'],
      fixLabel: 'Keep until dismissed', fix: (x) => mergeCTA(x, { trigger: { durationMs: 0, dismissible: true } }),
    } });
  } else checks.push({ id: 'timing', name: 'Auto-dismiss timing', wcag: '2.2.1 (A)', status: 'pass', value: c.trigger.durationMs ? `${c.trigger.durationMs / 1000}s` : 'Persistent' });

  return checks;
}

export function accessibilityFindings(c: CTAConfig): Finding[] {
  return accessibilityChecks(c).flatMap((ch) => (ch.finding ? [ch.finding] : []));
}
