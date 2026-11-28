import type { CTAConfig, Evaluation } from './types';
import { tokens } from './style';
import { iconSvg, ICON_PATHS } from './icons';
import { accessibilityChecks } from './accessibility';
import { advise } from './advisor';
import { CATEGORIES } from './scoring';
import { sourceById } from '../data/sources';
import { describeRule } from './triggers';
import { sampleSize, type PlanInput } from './stats';
import { effectiveSize } from './geometry';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'cta';

export function cssVariables(c: CTAConfig, prefix = 'cta'): string {
  const t = tokens(c);
  const lines = {
    bg: t.background, 'bg-hover': t.backgroundHover, 'bg-active': t.bgActive, fg: t.fg, border: t.border, 'border-width': `${t.borderWidth}px`,
    radius: `${t.radius}px`, 'pad-x': `${t.padX}px`, 'pad-y': `${t.padY}px`, gap: `${t.gap}px`, height: `${t.height}px`, 'min-target': `${t.minTarget}px`,
    'font-family': t.fontFamily, 'font-size': `${t.fontSize}px`, 'font-weight': String(t.fontWeight), 'letter-spacing': `${t.letterSpacing}em`,
    shadow: t.shadow, 'shadow-hover': t.shadowHover, 'focus-color': t.focusColor, 'focus-width': `${t.focusWidth}px`, 'focus-offset': `${t.focusOffset}px`,
    duration: `${t.duration}ms`, easing: t.easing, 'press-scale': String(t.pressScale), 'disabled-bg': t.disabledBg, 'disabled-fg': t.disabledFg,
    'success-bg': t.successBg, 'error-bg': t.errorBg,
  };
  return `:root {\n${Object.entries(lines).map(([k, v]) => `  --${prefix}-${k}: ${v};`).join('\n')}\n}`;
}

export function cssFor(c: CTAConfig, cls = 'cta'): string {
  const t = tokens(c);
  const p = `--${cls}`;
  return `${cssVariables(c, cls)}

.${cls} {
  display: inline-flex; align-items: center; justify-content: center; gap: var(${p}-gap);
  box-sizing: border-box; width: ${t.width}; max-width: 100%;
  min-height: max(var(${p}-height), var(${p}-min-target)); min-width: var(${p}-min-target);
  padding: var(${p}-pad-y) var(${p}-pad-x);
  background: var(${p}-bg); color: var(${p}-fg);
  border: var(${p}-border-width) ${t.borderStyle} var(${p}-border); border-radius: var(${p}-radius);
  font: var(${p}-font-weight) var(${p}-font-size)/1.25 var(${p}-font-family); letter-spacing: var(${p}-letter-spacing);
  text-transform: ${t.textTransform}; text-decoration: none; white-space: normal; text-align: center;
  box-shadow: var(${p}-shadow); cursor: pointer; position: relative;
  transition: background var(${p}-duration) var(${p}-easing), box-shadow var(${p}-duration) var(${p}-easing), transform var(${p}-duration) var(${p}-easing);
  -webkit-tap-highlight-color: transparent;
}
@media (hover: hover) {
  .${cls}:hover { background: var(${p}-bg-hover); box-shadow: var(${p}-shadow-hover);${c.interaction.hover === 'lift' ? ' transform: translateY(-1px);' : ''} }
}
.${cls}:active { background: var(${p}-bg-active); transform: scale(var(${p}-press-scale)); }
.${cls}:focus { outline: none; }
.${cls}:focus-visible { outline: var(${p}-focus-width) solid var(${p}-focus-color); outline-offset: var(${p}-focus-offset); }
.${cls}[aria-disabled="true"], .${cls}:disabled { background: var(${p}-disabled-bg); color: var(${p}-disabled-fg); box-shadow: none; cursor: not-allowed; transform: none; }
.${cls}[aria-busy="true"] { cursor: progress; }
.${cls}[data-state="success"] { background: var(${p}-success-bg); color: #fff; }
.${cls}[data-state="error"] { background: var(${p}-error-bg); color: #fff; }
.${cls}__icon { flex: none; display: inline-flex; }
.${cls}__spinner { width: 1em; height: 1em; border: 2px solid currentColor; border-right-color: transparent; border-radius: 50%; animation: ${cls}-spin .7s linear infinite; }
@keyframes ${cls}-spin { to { transform: rotate(360deg); } }
.${cls}-support { margin: 8px 0 0; font: 400 13px/1.4 var(${p}-font-family); color: #5b6274; }
.${cls}-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
@media (max-width: 480px) { .${cls} { ${c.context.placement === 'sticky-footer' || c.context.placement === 'checkout' || c.visual.layout === 'full' ? 'width: 100%;' : 'max-width: 100%;'} } }
${c.interaction.respectReducedMotion ? `@media (prefers-reduced-motion: reduce) {
  .${cls} { transition: none; }
  .${cls}:active, .${cls}:hover { transform: none; }
  .${cls}__spinner { animation-duration: 2s; }
}` : ''}
${c.context.placement === 'sticky-footer' ? `/* WCAG 2.4.11: keep focused elements clear of the sticky bar */\nhtml { scroll-padding-bottom: calc(max(var(${p}-height), var(${p}-min-target)) + 32px); }` : ''}`.trim();
}

export function htmlSnippet(c: CTAConfig, cls = 'cta'): string {
  const icon = iconSvg(c.visual.icon, c.visual.iconSize);
  const iconSpan = icon ? `<span class="${cls}__icon">${icon}</span>` : '';
  const aria = c.copy.ariaLabel.trim() ? ` aria-label="${esc(c.copy.ariaLabel)}"` : '';
  const describedBy = c.copy.supporting ? ` aria-describedby="${cls}-support"` : '';
  const inner = c.visual.iconPos === 'left' ? `${iconSpan}<span class="${cls}__label">${esc(c.copy.label)}</span>` : `<span class="${cls}__label">${esc(c.copy.label)}</span>${iconSpan}`;
  return `<button type="button" class="${cls}"${aria}${describedBy}>${inner}</button>
${c.copy.supporting ? `<p id="${cls}-support" class="${cls}-support">${esc(c.copy.supporting)}</p>` : ''}
<p class="${cls}-sr" role="status" aria-live="polite"></p>`;
}

export function htmlDocument(c: CTAConfig): string {
  const cls = 'cta';
  return `<!DOCTYPE html>
<html lang="${c.copy.locale || 'en'}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(c.copy.label)} — CTA</title>
<style>
body { font-family: system-ui, sans-serif; padding: 48px; background: ${c.visual.surfaceBg}; }
${cssFor(c, cls)}
</style>
</head>
<body>
${htmlSnippet(c, cls)}
<script>
// Interaction lifecycle: idle → loading → success | error
(function () {
  var btn = document.querySelector('.${cls}');
  var label = btn.querySelector('.${cls}__label');
  var live = document.querySelector('.${cls}-sr');
  var original = label.textContent;
  var busy = false;
  function set(state, text) { btn.dataset.state = state; label.textContent = text; }
  btn.addEventListener('click', function () {
    if (busy) return;${c.interaction.confirmStep ? `
    if (!confirm('${esc(c.copy.label)}? This cannot be undone.')) return;` : ''}
    busy = ${c.interaction.preventDoubleSubmit};
    btn.setAttribute('aria-busy', 'true');
    set('loading', ${JSON.stringify(c.interaction.loadingLabel || 'Loading…')});
    ${c.interaction.loading !== 'none' ? `btn.insertAdjacentHTML('afterbegin', '<span class="${cls}__spinner" aria-hidden="true"></span>');` : ''}
    ${c.interaction.announceStatus ? `live.textContent = ${JSON.stringify(c.interaction.loadingLabel || 'Loading')};` : ''}
    // Replace this timeout with your real request.
    setTimeout(function () {
      var sp = btn.querySelector('.${cls}__spinner'); if (sp) sp.remove();
      btn.removeAttribute('aria-busy');
      var ok = ${c.interaction.simulatedOutcome === 'success'};
      set(ok ? 'success' : 'error', ok ? ${JSON.stringify(c.interaction.successLabel)} : ${JSON.stringify(c.interaction.errorLabel)});
      ${c.interaction.announceStatus ? `live.textContent = label.textContent;` : ''}
      setTimeout(function () { set('idle', original); busy = false; }, 2500);
    }, ${c.interaction.simulatedLatencyMs});
  });
})();
</script>
</body>
</html>`;
}

function pascal(s: string) { return slug(s).split('-').map((w) => w[0]?.toUpperCase() + w.slice(1)).join('') || 'Cta'; }

export function reactComponent(c: CTAConfig): string {
  const name = 'CtaButton';
  const icon = c.visual.icon !== 'none' ? ICON_PATHS[c.visual.icon] : '';
  return `// ${name}.tsx — generated by CTA Intelligence Lab
// Styles: include the exported cta.css (HTML/CSS export) or the Tailwind variant.
import { useEffect, useRef, useState } from 'react';

type State = 'idle' | 'loading' | 'success' | 'error';

export interface ${name}Props {
  /** Perform the real action. Resolve on success, reject on failure. */
  onAction: () => Promise<void>;
  label?: string;
  loadingLabel?: string;
  successLabel?: string;
  errorLabel?: string;
  supportingText?: string;
  disabled?: boolean;
  /** Why the button is disabled — shown to all users. */
  disabledReason?: string;${c.interaction.confirmStep ? `
  /** Return true to proceed. Replace window.confirm with your own accessible dialog. */
  confirm?: () => Promise<boolean> | boolean;` : ''}
  resetAfterMs?: number;
}

export function ${name}({
  onAction,
  label = ${JSON.stringify(c.copy.label)},
  loadingLabel = ${JSON.stringify(c.interaction.loadingLabel)},
  successLabel = ${JSON.stringify(c.interaction.successLabel)},
  errorLabel = ${JSON.stringify(c.interaction.errorLabel)},
  supportingText = ${JSON.stringify(c.copy.supporting)},
  disabled = false,
  disabledReason = ${JSON.stringify(c.interaction.disabledReason)},${c.interaction.confirmStep ? `
  confirm = () => window.confirm(\`\${label}? This cannot be undone.\`),` : ''}
  resetAfterMs = 2500,
}: ${name}Props) {
  const [state, setState] = useState<State>('idle');
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const handleClick = async () => {
    if (disabled${c.interaction.preventDoubleSubmit ? " || state === 'loading'" : ''}) return;${c.interaction.confirmStep ? `
    if (!(await confirm())) return;` : ''}
    setState('loading');
    try {
      await onAction();
      setState('success');
    } catch {
      setState('error');
    }
    timer.current = window.setTimeout(() => setState('idle'), resetAfterMs);
  };

  const text = state === 'loading' ? loadingLabel : state === 'success' ? successLabel : state === 'error' ? errorLabel : label;
  const describedBy = [supportingText && 'cta-support', disabled && disabledReason && 'cta-disabled'].filter(Boolean).join(' ') || undefined;

  return (
    <div>
      <button
        type="button"
        className="cta"${c.copy.ariaLabel ? `\n        aria-label={${JSON.stringify(c.copy.ariaLabel)}}` : ''}
        aria-disabled={disabled || undefined}
        aria-busy={state === 'loading' || undefined}
        aria-describedby={describedBy}
        data-state={state}
        onClick={handleClick}
      >
        ${c.interaction.loading !== 'none' ? `{state === 'loading' && <span className="cta__spinner" aria-hidden="true" />}` : ''}
        ${icon && c.visual.iconPos === 'left' ? `{state === 'idle' && <Icon />}` : ''}
        <span className="cta__label">{text}</span>
        ${icon && c.visual.iconPos === 'right' ? `{state === 'idle' && <Icon />}` : ''}
      </button>
      {supportingText && <p id="cta-support" className="cta-support">{supportingText}</p>}
      {disabled && disabledReason && <p id="cta-disabled" className="cta-support">{disabledReason}</p>}
      ${c.interaction.announceStatus ? `<p className="cta-sr" role="status" aria-live="polite">{state === 'idle' ? '' : text}</p>` : ''}
    </div>
  );
}
${icon ? `
function Icon() {
  return (
    <span className="cta__icon">
      <svg width={${c.visual.iconSize}} height={${c.visual.iconSize}} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        <path d="${icon}" />
      </svg>
    </span>
  );
}` : ''}
`;
}

export function tailwindComponent(c: CTAConfig): string {
  const t = tokens(c);
  const solid = c.visual.variant === 'solid';
  const bgCls = solid && c.visual.gradient.enabled ? `bg-[linear-gradient(${c.visual.gradient.angle}deg,${c.visual.bg},${c.visual.gradient.to})]` : `bg-[${t.bg}]`;
  const classes = [
    'inline-flex items-center justify-center', `gap-[${t.gap}px]`, t.width === '100%' ? 'w-full' : t.width === 'auto' ? '' : `w-[${t.width}]`, 'max-w-full',
    `min-h-[${Math.max(t.height, t.minTarget)}px]`, `min-w-[${t.minTarget}px]`, `px-[${t.padX}px]`, `py-[${t.padY}px]`, bgCls, `text-[${t.fg}]`,
    t.borderWidth ? `border-[${t.borderWidth}px] border-[${t.border}]` : '', `rounded-[${t.radius}px]`, `text-[${t.fontSize}px]`, `font-[${t.fontWeight}]`, 'leading-tight',
    c.visual.textTransform === 'uppercase' ? 'uppercase' : '', solid && c.visual.shadow !== 'none' ? `shadow-${c.visual.shadow}` : '',
    `transition`, `duration-[${t.duration}ms]`, solid && !c.visual.gradient.enabled ? `hover:bg-[${t.bgHover}]` : !solid ? `hover:bg-[${t.bgHover}]` : 'hover:brightness-95',
    `active:scale-[${t.pressScale}]`, 'focus:outline-none', `focus-visible:outline focus-visible:outline-[${t.focusWidth}px] focus-visible:outline-offset-[${t.focusOffset}px] focus-visible:outline-[${t.focusColor}]`,
    'aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-busy:cursor-progress', c.interaction.respectReducedMotion ? 'motion-reduce:transition-none motion-reduce:active:scale-100' : '',
  ].filter(Boolean).join(' ');
  return `{/* Tailwind CSS v3+ (arbitrary values). Pair with the React component's state logic. */}
<button
  type="button"
  className="${classes}"
>
  ${c.visual.icon !== 'none' && c.visual.iconPos === 'left' ? `<svg className="shrink-0" width="${c.visual.iconSize}" height="${c.visual.iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="${ICON_PATHS[c.visual.icon]}" /></svg>` : ''}
  ${esc(c.copy.label)}
  ${c.visual.icon !== 'none' && c.visual.iconPos === 'right' ? `<svg className="shrink-0" width="${c.visual.iconSize}" height="${c.visual.iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="${ICON_PATHS[c.visual.icon]}" /></svg>` : ''}
</button>${c.copy.supporting ? `\n<p className="mt-2 text-[13px] text-slate-600">${esc(c.copy.supporting)}</p>` : ''}`;
}

/** W3C Design Tokens Community Group format. */
export function designTokens(c: CTAConfig): string {
  const t = tokens(c);
  const name = slug(c.name);
  const col = (v: string) => ({ $type: 'color', $value: v });
  const dim = (v: number) => ({ $type: 'dimension', $value: `${v}px` });
  return JSON.stringify({
    cta: {
      [name]: {
        color: { background: col(c.visual.bg), 'background-hover': col(t.bgHover), 'background-active': col(t.bgActive), text: col(t.fg), border: col(c.visual.borderColor), focus: col(t.focusColor), 'disabled-background': col(t.disabledBg), success: col(t.successBg), error: col(t.errorBg), ...(c.visual.gradient.enabled ? { 'gradient-end': col(c.visual.gradient.to) } : {}) },
        size: { height: dim(t.height), 'min-target': dim(t.minTarget), 'padding-x': dim(t.padX), 'padding-y': dim(t.padY), gap: dim(t.gap), radius: dim(t.radius), 'border-width': dim(t.borderWidth), 'focus-width': dim(t.focusWidth), 'focus-offset': dim(t.focusOffset), icon: dim(t.iconSize) },
        typography: { $type: 'typography', $value: { fontFamily: t.fontFamily, fontSize: `${t.fontSize}px`, fontWeight: t.fontWeight, letterSpacing: `${t.letterSpacing}em`, lineHeight: 1.25 } },
        motion: { duration: { $type: 'duration', $value: `${t.duration}ms` }, easing: { $type: 'cubicBezier', $value: t.easing }, 'press-scale': { $type: 'number', $value: t.pressScale } },
        shadow: { $type: 'shadow', $value: t.shadow },
      },
    },
  }, null, 2);
}

export function svgPreview(c: CTAConfig): string {
  const s = effectiveSize(c, 320);
  const t = tokens(c);
  const w = Math.round(s.width), h = Math.round(s.height);
  const pad = 16;
  const iconW = c.visual.icon !== 'none' ? c.visual.iconSize + c.visual.gap : 0;
  const label = c.visual.textTransform === 'uppercase' ? c.copy.label.toUpperCase() : c.copy.label;
  const textX = pad + w / 2 + (c.visual.iconPos === 'left' ? iconW / 2 : -iconW / 2);
  const iconX = c.visual.iconPos === 'left' ? textX - s.textW / 2 - iconW : textX + s.textW / 2 + c.visual.gap;
  const fill = c.visual.variant === 'solid' ? (c.visual.gradient.enabled ? 'url(#g)' : c.visual.bg) : 'none';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w + pad * 2}" height="${h + pad * 2}" viewBox="0 0 ${w + pad * 2} ${h + pad * 2}">
  <defs><linearGradient id="g" gradientTransform="rotate(${c.visual.gradient.angle - 90} .5 .5)"><stop offset="0" stop-color="${c.visual.bg}"/><stop offset="1" stop-color="${c.visual.gradient.to}"/></linearGradient></defs>
  <rect width="100%" height="100%" fill="${c.visual.surfaceBg}"/>
  <rect x="${pad}" y="${pad}" width="${w}" height="${h}" rx="${Math.min(t.radius, h / 2)}" fill="${fill}" stroke="${t.borderWidth ? t.border : 'none'}" stroke-width="${t.borderWidth}"/>
  <text x="${textX}" y="${pad + h / 2}" fill="${t.fg}" font-family="${esc(t.fontFamily)}" font-size="${t.fontSize}" font-weight="${t.fontWeight}" text-anchor="middle" dominant-baseline="central">${esc(label)}</text>
  ${c.visual.icon !== 'none' ? `<g transform="translate(${iconX} ${pad + h / 2 - c.visual.iconSize / 2}) scale(${c.visual.iconSize / 24})"><path d="${ICON_PATHS[c.visual.icon]}" fill="none" stroke="${t.fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></g>` : ''}
</svg>`;
}

export function configJSON(c: CTAConfig): string {
  return JSON.stringify({ $schema: 'cta-intelligence-lab/config@1', ...c }, null, 2);
}

const cite = (ids: string[]) => ids.map((id) => sourceById(id)).filter(Boolean).map((s) => `[${s!.org}: ${s!.title}](${s!.url})`).join('; ');

export function accessibilityReport(c: CTAConfig): string {
  const checks = accessibilityChecks(c);
  const icon = { pass: '✅', fail: '❌', warn: '⚠️', info: 'ℹ️' };
  return `# Accessibility report — “${c.copy.label}”

Automated heuristic checks against WCAG 2.2 and platform guidelines. Generated ${new Date().toISOString().slice(0, 10)}.
Automated checks cannot replace testing with assistive technology and disabled users.

| | Check | WCAG | Result |
|---|---|---|---|
${checks.map((ch) => `| ${icon[ch.status]} | ${ch.name} | ${ch.wcag} | ${ch.value ?? ch.status} |`).join('\n')}

## Issues
${checks.filter((ch) => ch.finding).map((ch) => `### ${ch.finding!.title}
- **Severity:** ${ch.finding!.severity} · **Evidence:** ${ch.finding!.evidence}
- ${ch.finding!.detail}
- **Fix:** ${ch.finding!.suggestion}
- Sources: ${cite(ch.finding!.sources) || '—'}`).join('\n\n') || 'No issues detected by automated checks.'}

## Manual checks still required
- Test with VoiceOver / TalkBack / NVDA: name, role, state changes are announced.
- Tab through the page: focus order is logical and the focus ring is visible on every surface.
- Zoom to 200% and 400%; check for clipping and horizontal scroll.
- Test with Windows High Contrast / forced-colors mode.
`;
}

export function evaluationReport(c: CTAConfig, e: Evaluation): string {
  return `# CTA evaluation report — “${c.copy.label}”

> **Heuristic design assessment, not a conversion prediction.** Scores reflect how well the configuration follows
> standards, research-backed guidance and conventions. Only a controlled experiment with your users shows real impact.

**Overall: ${e.overall}/100**

## Context
- Purpose: ${c.context.purpose} · Platform: ${c.context.platform} · Placement: ${c.context.placement} · Journey: ${c.context.journey}
- Audience: ${c.context.user.visitor}, ${c.context.user.auth}, intent ${c.context.user.intent}, trust ${c.context.user.trust}, commitment ${c.context.user.commitment}

## Category scores
| Category | Weight | Score |
|---|---:|---:|
${CATEGORIES.map((cat) => `| ${cat.label} | ${e.weights[cat.id]}% | ${e.categories.find((x) => x.category === cat.id)!.score} |`).join('\n')}

Method: each category starts at 100; each finding deducts a fixed number of points (listed below). Overall = weighted mean.${e.findings.some((f) => f.severity === 'critical' && ['accessibility', 'trust'].includes(f.category)) ? ' A critical accessibility/trust issue caps the overall score at 69.' : ''}

## Strengths
${e.strengths.map((s) => `- ${s.title}`).join('\n') || '- —'}

## Prioritised recommendations
${e.findings.map((f, i) => `${i + 1}. **[${f.severity}] ${f.title}** (−${f.deduction}, ${f.category}, evidence: ${f.evidence}${f.wcag ? `, WCAG ${f.wcag}` : ''})
   ${f.detail}
   → ${f.suggestion}${f.sources.length ? `\n   Sources: ${cite(f.sources)}` : ''}`).join('\n') || 'None.'}

## Conflicting decisions
${e.conflicts.map((f) => `- **${f.title}**: ${f.detail}`).join('\n') || '- None detected'}

## Contextual guidance
${advise(c).map((a) => `- **${a.q}** (${a.evidence}): ${a.text}`).join('\n')}
`;
}

export interface ExperimentPlan extends PlanInput {
  hypothesis: string; primaryMetric: string; secondaryMetrics: string; guardrails: string; audience: string;
}

export function abPlan(variants: CTAConfig[], plan: ExperimentPlan): string {
  const ss = sampleSize({ ...plan, variants: variants.length });
  return `# A/B test plan

**Hypothesis:** ${plan.hypothesis || '—'}

| Item | Value |
|---|---|
| Primary metric | ${plan.primaryMetric} |
| Secondary metrics | ${plan.secondaryMetrics} |
| Guardrail metrics | ${plan.guardrails} |
| Target audience | ${plan.audience} |
| Variants | ${variants.map((v) => `${v.name} (“${v.copy.label}”)`).join(' vs ')} |
| Traffic allocation | ${(plan.allocation * 100).toFixed(0)}% of eligible traffic, split equally |
| Baseline conversion | ${(plan.baseline * 100).toFixed(2)}% |
| Minimum detectable effect | ${(plan.mde * 100).toFixed(1)}% relative (→ ${(plan.baseline * (1 + plan.mde) * 100).toFixed(2)}%) |
| Significance (α) | ${plan.alpha}${variants.length > 2 ? ` (Bonferroni-adjusted to ${ss.alphaAdj.toFixed(4)} for ${variants.length - 1} comparisons)` : ''} |
| Power (1−β) | ${plan.power} |
| Sample size | ${isFinite(ss.perVariant) ? ss.perVariant.toLocaleString() : '—'} per variant · ${isFinite(ss.total) ? ss.total.toLocaleString() : '—'} total |
| Estimated duration | ${isFinite(ss.days) ? `${ss.days} days` : '—'} at ${plan.dailyTraffic.toLocaleString()} eligible visitors/day${isFinite(ss.days) && ss.days < 7 ? ' (run ≥ 7 days to cover weekly cycles)' : ''} |

## Rules of engagement
- Fix the sample size in advance; don't stop when the result first looks significant (peeking inflates false positives).
- Check for sample-ratio mismatch before reading results.
- Ship only if the primary metric wins **and** no guardrail metric degrades.
- Heuristic scores from CTA Intelligence Lab are design-quality estimates, not evidence of impact.

## Variant differences
${variants.slice(1).map((v) => `### ${variants[0].name} → ${v.name}\n${diffConfigs(variants[0], v).map((d) => `- ${d.path}: \`${d.a}\` → \`${d.b}\``).join('\n') || '- (identical)'}`).join('\n\n')}
`;
}

export function devSpec(c: CTAConfig, appendix = ''): string {
  const t = tokens(c);
  const s = effectiveSize(c);
  return `# Implementation spec — ${c.name} (“${c.copy.label}”)

## Anatomy
\`<button type="button">\` → [icon ${c.visual.iconPos}] label · supporting text (aria-describedby) · polite live region

## Dimensions
| Token | Value |
|---|---|
| Height / min target | ${t.height}px / ${t.minTarget}px (rendered ≈ ${Math.round(s.width)}×${Math.round(s.height)}px) |
| Width | ${t.width} (max-width: 100%; full width ≤480px for sticky/checkout/full) |
| Padding | ${t.padY}px ${t.padX}px · gap ${t.gap}px |
| Radius | ${t.radius}px |
| Type | ${t.fontWeight} ${t.fontSize}px/1.25 ${t.fontFamily}, ${t.textTransform} |
| Icon | ${c.visual.icon} ${c.visual.iconSize}px, ${c.visual.iconPos} |

## States
| State | Background | Text | Other |
|---|---|---|---|
| Default | ${t.background} | ${t.fg} | shadow ${t.shadow} |
| Hover (pointer only) | ${t.backgroundHover} | ${t.fg} | ${c.interaction.hover} |
| Pressed | ${t.bgActive} | ${t.fg} | scale(${t.pressScale}) |
| Focus-visible | — | — | ${t.focusWidth}px solid ${t.focusColor}, offset ${t.focusOffset}px |
| Disabled | ${t.disabledBg} | ${t.disabledFg} | aria-disabled="true"; reason: “${c.interaction.disabledReason || '—'}” |
| Loading | default | “${c.interaction.loadingLabel}” | aria-busy="true", ${c.interaction.loading}${c.interaction.preventDoubleSubmit ? ', clicks ignored' : ''} |
| Success | ${t.successBg} | “${c.interaction.successLabel}” | ${c.interaction.successBehavior} |
| Error | ${t.errorBg} | “${c.interaction.errorLabel}” | keep focus on button |

## Motion
${t.duration}ms ${t.easing}.${c.interaction.respectReducedMotion ? ' Disable transforms under `prefers-reduced-motion: reduce`.' : ''}

## Display logic
- Conditions (${c.trigger.combinator}): ${c.trigger.rules.map(describeRule).join(` ${c.trigger.combinator} `) || 'always'}
- Delay ${c.trigger.delayMs / 1000}s · duration ${c.trigger.durationMs ? c.trigger.durationMs / 1000 + 's' : 'persistent'} · cap ${c.trigger.frequencyCap || '∞'}/session · ${c.trigger.dismissible ? `dismissible (${c.trigger.dismissBehavior})` : 'not dismissible'} · priority ${c.trigger.priority} · appear: ${c.trigger.appear}

## Localisation
${Object.entries({ [c.copy.locale]: c.copy.label, ...c.copy.translations }).map(([k, v]) => `- ${k}: “${v}”`).join('\n')}
Allow ≥30% label growth; never use fixed widths for translated labels.

## Accessibility acceptance criteria
${accessibilityChecks(c).map((ch) => `- [${ch.status === 'pass' || ch.status === 'info' ? 'x' : ' '}] ${ch.name} (${ch.wcag})${ch.value ? `: ${ch.value}` : ''}`).join('\n')}

## Analytics (no personal data)
Track \`cta_impression\`, \`cta_click\`, \`cta_success\`, \`cta_error\`, \`cta_dismiss\` with \`{ cta_id: "${slug(c.name)}", variant, placement: "${c.context.placement}" }\`.
${appendix ? '\n' + appendix + '\n' : ''}`;
}

export function diffConfigs(a: CTAConfig, b: CTAConfig): { path: string; a: string; b: string }[] {
  const out: { path: string; a: string; b: string }[] = [];
  const walk = (x: any, y: any, p: string) => {
    if (p === 'id' || p === 'name') return;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) {
      for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], p ? `${p}.${k}` : k);
    } else if (JSON.stringify(x) !== JSON.stringify(y)) {
      out.push({ path: p, a: Array.isArray(x) ? (p.endsWith('rules') ? x.map(describeRule).join(' · ') : JSON.stringify(x)) : String(x), b: Array.isArray(y) ? (p.endsWith('rules') ? y.map(describeRule).join(' · ') : JSON.stringify(y)) : String(y) });
    }
  };
  walk(a, b, '');
  return out.filter((d) => !(d.path.endsWith('rules') && d.a === d.b));
}

export const fileName = (c: CTAConfig, ext: string) => `${slug(c.name)}-${slug(c.copy.label)}.${ext}`;
export { pascal };
