// From a finding to the studio that can work on it: a finding about the main button opens that
// button in CTA Studio (its label, colours, size and type as captured); a pricing or paywall finding
// opens the page in Paywall & Checkout. Only what was captured is carried over; the rest of the
// button (context, states, triggers) starts from CTA Studio's defaults and says so.
import type { Issue, PageAudit } from './engine';
import type { Capture } from '../live/capture';
import type { FactButton } from '../live/facts';
import { newProject, type Project } from '../lib/storage';
import { mainCta } from '../live/visual';

export type StudioTarget = { kind: 'cta'; button: FactButton; device: string } | { kind: 'paywall' } | null;

/** Findings about the main call to action (not "no main action": there's no button to open). */
const CTA_RULES = /^cta-(?!none)/;
/** Findings from the pricing and checkout module. */
const PAYWALL_RULES = /^(p|x)-/;

const overlaps = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function studioFor(issue: Issue, cap: Capture, audit: PageAudit): StudioTarget {
  if (CTA_RULES.test(issue.id)) {
    for (const d of [...issue.devices].reverse()) {
      const shot = cap.shots.find((s) => s.device === d); const boxes = issue.boxes[d] ?? [];
      if (!shot) continue;
      const buttons = shot.facts.buttons.filter((b) => b.x !== undefined && b.y !== undefined && b.w && b.h);
      // The button the finding marks; else the page's main call to action, which the cta- rules are about.
      const hit = buttons.find((b) => boxes.some((x) => overlaps(x, { x: b.x!, y: b.y!, w: b.w!, h: b.h! }))) ?? mainCta(shot.facts);
      if (hit) return { kind: 'cta', button: hit, device: d };
    }
    return null;
  }
  if (PAYWALL_RULES.test(issue.id) || (audit.specialised && issue.category === 'conversion')) return cap.mode === 'figma' ? null : { kind: 'paywall' };
  return null;
}

/** "rgb(15, 118, 110)" or "#0f766e" → "#0f766e"; anything else → undefined. */
export function hex(c?: string): string | undefined {
  if (!c) return undefined;
  if (/^#[0-9a-f]{6}$/i.test(c)) return c.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${c.slice(1).split('').map((x) => x + x).join('')}`.toLowerCase();
  const m = c.match(/^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/i);
  if (!m || (m[4] !== undefined && parseFloat(m[4]) === 0)) return undefined;
  return `#${[m[1], m[2], m[3]].map((x) => Math.min(255, +x).toString(16).padStart(2, '0')).join('')}`;
}

/** A CTA Studio project holding the captured button, named after the page. */
export function ctaProjectFrom(b: FactButton, pageTitle: string, issueTitle: string): Project & { fromAudit: string } {
  const p = newProject(`${b.label} · ${pageTitle}`.slice(0, 80));
  const v = p.variants[0];
  const bg = hex(b.bg), fg = hex(b.color);
  v.name = 'As captured';
  v.copy = { ...v.copy, label: b.label, ariaLabel: '', supporting: '', valueProp: '' };
  v.visual = {
    ...v.visual,
    ...(bg ? { bg, borderColor: bg } : {}), ...(fg ? { fg } : {}),
    ...(b.w ? { width: Math.round(b.w) } : {}), ...(b.h ? { height: Math.round(b.h) } : {}),
    ...(b.size ? { fontSize: Math.round(b.size) } : {}),
    ...(b.filled === false ? { variant: 'outline' as const } : {}),
    icon: 'none',
  };
  return { ...p, fromAudit: `Opened from the audit finding “${issueTitle}”. Label, colours, size and text size are as captured; context, states and triggers are CTA Studio defaults: set them before trusting the analysis.` };
}

export const OPEN_CTA_EVENT = 'cs:open-cta';
