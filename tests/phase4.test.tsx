import { describe, it, expect, afterEach, beforeAll } from 'vitest';
import { cleanup, render, screen, fireEvent, within, act } from '@testing-library/react';
import App from '../src/App';
import { sanitizeExport, exportToCaptures } from '../src/live/figmaImport';
import { analyzeSystem, groupColours, deltaE, parseColor } from '../src/system/analyze';
import { notesFor, fixesFor, contrast, fixColour } from '../src/live/figmaNotes';
import { auditPage } from '../src/audit/engine';
import { compareAudits, patchesFor } from '../src/audit/optimise';
import { auditSection, reportDocument } from '../src/reports/html';
import { addToAudit } from '../src/audit/pages';
import { toCapture, DEVICE_SIZES } from '../src/live/capture';
import { figmaExport } from './helpers/figmaExport';
import m from './fixtures/audit/mobile.json';
import d from './fixtures/audit/desktop.json';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
beforeAll(() => { URL.createObjectURL = () => 'blob:test'; URL.revokeObjectURL = () => {}; });
afterEach(() => { cleanup(); localStorage.clear(); });
const PX = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const live = () => toCapture({ url: (d as { facts: { source: { url: string } } }).facts.source.url, shots: [m, d].map((s) => ({ ...(s as object), image: PX })) }, DEVICE_SIZES);
const figma = async () => exportToCaptures(sanitizeExport(figmaExport()));

describe('design system analysis', () => {
  it('counts what is used, groups near-duplicate colours and proposes tokens', async () => {
    const caps = [await live(), ...(await figma())];
    const r = analyzeSystem(caps);
    expect(r.pages).toHaveLength(3);
    expect(r.text.length).toBeGreaterThan(2);
    expect(r.buttons.length).toBeGreaterThan(1);
    expect(r.components).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Button' })]));
    expect(r.detached).toBeGreaterThan(0);
    expect(r.tokens.color.accent.$value).toMatch(/^#[0-9a-f]{6}$/);
    expect(Object.keys(r.tokens.space).every((k) => Number(k) % 4 === 0)).toBe(true);
  });
  it('merges colours people cannot tell apart', () => {
    expect(deltaE(parseColor('#333333')!, parseColor('#343434')!)).toBeLessThan(1);
    const g = groupColours([{ value: 'rgb(51, 51, 51)', count: 40 }, { value: 'rgb(52, 52, 53)', count: 3 }, { value: 'rgb(220, 38, 38)', count: 5 }]);
    expect(g).toEqual([{ keep: 'rgb(51, 51, 51)', members: [{ value: 'rgb(52, 52, 53)', count: 3 }], maxDelta: expect.any(Number) }]);
  });
});

describe('audit back into Figma', () => {
  it('computes fixes from the layers: contrast, text size, spacing; and numbered notes', async () => {
    const caps = await figma();
    const n = notesFor(caps.map((cap) => ({ cap, audit: auditPage(cap) })));
    expect(n.frames.map((f) => f.name)).toEqual(['Pricing / Mobile', 'Pricing / Desktop', 'Checkout / Mobile']);
    const fx = n.frames[0].fixes;
    const fine = fx.find((f) => f.op === 'textColor' && f.why.includes('Contrast'))!;
    expect(fine).toBeTruthy();
    expect(fx.some((f) => f.op === 'fontSize' && f.value === 12)).toBe(true);
    expect(fx.some((f) => f.op === 'spacing')).toBe(true);
    expect(n.frames[0].notes[0]).toMatch(/Conversion Studio audit: \d+\/100/);
    const fixed = fixColour({ r: 0.75, g: 0.77, b: 0.8 }, { r: 1, g: 1, b: 1 }, 4.5);
    expect(contrast(fixed, { r: 1, g: 1, b: 1 })).toBeGreaterThanOrEqual(4.5);
  });
  it('raises phone tap targets below 44px', () => {
    const root = { id: '1', name: 'F', type: 'FRAME', absoluteBoundingBox: { x: 0, y: 0, width: 390, height: 800 }, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }], children: [{ id: '2', name: 'Button', type: 'INSTANCE', absoluteBoundingBox: { x: 0, y: 0, width: 100, height: 32 }, children: [] }] };
    expect(fixesFor(root, true)).toEqual([expect.objectContaining({ nodeId: '2', op: 'minHeight', value: 44 })]);
    expect(fixesFor(root, false)).toEqual([]);
  });
});

describe('optimised preview comparison', () => {
  it('offers only fixes for issues the page has, and compares two audits', async () => {
    const cap = await live();
    const a = auditPage(cap);
    const ids = patchesFor(a).map((p) => p.id);
    expect(ids).toEqual(expect.arrayContaining(['focus', 'lang']));
    const fixed = { ...cap, shots: cap.shots.map((s) => ({ ...s, facts: { ...s.facts, lang: 'en' } })) };
    const c = compareAudits(a, auditPage(fixed));
    expect(c.resolved.map((i) => i.id)).toContain('a-lang');
    expect(c.added).toEqual([]);
  });
});

describe('shareable HTML report', () => {
  it('is one self-contained document with scores, roadmap, issues and limits', async () => {
    const cap = await live();
    const html = reportDocument('Audit', [await auditSection(cap, auditPage(cap))]);
    expect(html).toMatch(/^<!doctype html>/);
    expect(html).toMatch(/Roadmap: quick wins first/);
    expect(html).toMatch(/Limits of this audit/);
    expect(html).not.toMatch(/<script|src="http/);
  });
});

describe('navigation', () => {
  it('groups the paywall workspaces under one entry with a sub-switch, and opens Design System and Reports', async () => {
    await addToAudit(await figma());
    localStorage.setItem('conversion-studio/onboarded/v1', '1');
    render(<App />);
    const sw = screen.getAllByRole('navigation', { name: 'Main' })[0];
    expect(within(sw).getAllByRole('group').map((g) => within(g).getAllByRole('button').map((b) => b.textContent))).toEqual([['Overview'], ['Page audits', 'Design analysis', 'Design System', 'Reports'], ['User flows', 'Decisions'], ['Paywall & Checkout', 'CTA Studio'], ['Learn']]);
    fireEvent.click(within(sw).getByRole('button', { name: 'Paywall & Checkout' }));
    const sub = screen.getByRole('radiogroup', { name: 'Paywall & Checkout' });
    fireEvent.click(within(sub).getByRole('radio', { name: 'Strategy' }));
    expect(within(sw).getByRole('button', { name: 'Paywall & Checkout' }).getAttribute('aria-current')).toBe('page');
    await act(async () => { fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Design System' })); });
    expect(await screen.findByRole('heading', { name: 'Proposed tokens' }, { timeout: 8000 })).toBeTruthy();
    await act(async () => { fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'Reports' })); });
    expect(await screen.findByRole('button', { name: 'Download HTML report' }, { timeout: 8000 })).toBeTruthy();
  }, 25000);
});
