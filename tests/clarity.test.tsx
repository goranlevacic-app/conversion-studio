// Accessibility & clarity pass (Nov 2026 audit, "Next" items).
import { describe, it, expect, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, within } from '@testing-library/react';
import App from '../src/App';
import { CompareView } from '../src/components/paywall/CompareView';
import { TestLab } from '../src/components/paywall/TestLab';
import { newPaywall } from '../src/paywall/templates';
import type { Paywall } from '../src/paywall/types';

globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as unknown as typeof ResizeObserver;
afterEach(() => { cleanup(); localStorage.clear(); });
const boot = () => { localStorage.setItem('conversion-studio/onboarded/v1', '1'); render(<App />); };

describe('landmarks and skip links', () => {
  it('has exactly one main region and skip links to content and the preview', () => {
    boot();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Skip to content' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Skip to preview' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Preview' })).toBeTruthy();
  });
  it('CTA studio template cards have no control inside another control', async () => {
    boot();
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'CTA Studio' }));
    const heading = await screen.findByText('…or start from a template', {}, { timeout: 4000 });
    const card = heading.parentElement!.querySelector('li')!;
    const real = [...card.querySelectorAll('button')].filter((b) => !b.closest('[inert]'));
    expect(real).toHaveLength(1); // the preview button sits in an inert, aria-hidden wrapper beside it
    expect(real[0].querySelector('button')).toBeNull();
    expect(card.querySelector('[inert][aria-hidden="true"]')).toBeTruthy();
  });
  it('the header score button’s name contains its visible text', () => {
    boot();
    const b = screen.getByRole('button', { name: /^Score \d+, (Strong|Good, with gaps|Draft|Needs work|Significant issues)\. Open insights$/ });
    expect(b.getAttribute('aria-label')).toBeNull();
  });
});

describe('score panel: summary first', () => {
  it('shows the 3 weakest dimensions, all 13 on request, and explains the colours', () => {
    boot();
    const list = () => within(document.getElementById('dim-list')!).getAllByRole('listitem');
    expect(list()).toHaveLength(3);
    const toggle = screen.getByRole('button', { name: 'Show all 13' });
    fireEvent.click(toggle);
    expect(list()).toHaveLength(13);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const legend = screen.getByRole('list', { name: 'What the bar colours mean' });
    expect(legend.textContent).toMatch(/80\+ strong.*65–79.*50–64.*under 50/);
  });
});

describe('one-click versions', () => {
  it('Compare offers to duplicate when both sides are the same design', () => {
    let items: Paywall[] = [newPaywall('saas-3tier')];
    const dup = (id: string) => { const src = items.find((x) => x.id === id)!; const c = { ...src, id: 'copy', name: `${src.name} (B)` }; items = [...items, c]; rerender(ui()); return c.id; };
    const ui = () => <CompareView items={items} initialA={items[0].id} onClose={() => {}} onDuplicate={dup} onEdit={() => {}} />;
    const { rerender } = render(ui());
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate as version B' }));
    expect((screen.getByRole('combobox', { name: 'Version B' }) as HTMLSelectElement).value).toBe('copy');
    expect(screen.getByRole('button', { name: 'Edit version B' })).toBeTruthy();
  });
  it('Test makes copies for repeated versions', () => {
    let items: Paywall[] = [newPaywall('saas-3tier')];
    const dup = (id: string, suffix = 'B') => { const c = { ...items.find((x) => x.id === id)!, id: `copy-${suffix}`, name: `Copy ${suffix}` }; items = [...items, c]; rerender(ui()); return c.id; };
    const ui = () => <TestLab items={items} active={items[0]} updateById={() => {}} flash={() => {}} onDuplicate={dup} />;
    const { rerender } = render(ui());
    expect((screen.getByRole('button', { name: 'Create study' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Make copies for the repeated versions' }));
    expect((screen.getByRole('combobox', { name: 'Version B' }) as HTMLSelectElement).value).toBe('copy-B');
    expect((screen.getByRole('button', { name: 'Create study' }) as HTMLButtonElement).disabled).toBe(false);
  });
});
