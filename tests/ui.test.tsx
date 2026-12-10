import { describe, it, expect, vi } from 'vitest';
import { afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, act, within } from '@testing-library/react';
import { CTAButton } from '../src/components/CTAButton';
import App from '../src/App';
import { defaultCTA, mergeCTA } from '../src/engine/defaults';

// jsdom lacks these browser APIs
afterEach(() => cleanup());
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} } as any;
window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })) as any;

describe('CTAButton lifecycle', () => {
  it('goes idle → loading → success and announces status', () => {
    vi.useFakeTimers();
    const onResult = vi.fn();
    const c = mergeCTA(defaultCTA(), { interaction: { simulatedLatencyMs: 500 } });
    render(<CTAButton config={c} onResult={onResult} />);
    const btn = screen.getByRole('button', { name: /start my free trial/i });
    fireEvent.click(btn);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('status').textContent).toMatch(/starting/i);
    fireEvent.click(btn); // double-submit is ignored
    act(() => { vi.advanceTimersByTime(600); });
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith('success');
    expect(btn.getAttribute('data-state')).toBe('success');
    vi.useRealTimers();
  });
  it('requires confirmation for destructive actions', () => {
    const c = mergeCTA(defaultCTA(), { context: { purpose: 'destructive' }, copy: { label: 'Delete project', dismissLabel: 'Cancel' }, interaction: { confirmStep: true } });
    render(<CTAButton config={c} />);
    fireEvent.click(screen.getByRole('button', { name: 'Delete project' }));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
  it('uses translations when previewing another locale', () => {
    render(<CTAButton config={defaultCTA()} locale="de" />);
    expect(screen.getByRole('button', { name: 'Kostenlos testen' })).toBeTruthy();
  });
});

describe('App', () => {
  it('renders, edits the label, scores update, and undo restores', async () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'CTA Studio' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Full workspace' }, { timeout: 4000 }));
    const input = screen.getByLabelText('Button label') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Submit' } });
    expect(screen.getAllByText(/is generic/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect((screen.getByLabelText('Button label') as HTMLInputElement).value).toBe('Start my free trial');
  });
  it('guided mode walks from start to review with fixes', async () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'CTA Studio' }));
    expect(await screen.findByText('What are you making?', undefined, { timeout: 4000 })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Describe your button'), { target: { value: 'Book a table on a restaurant mobile website' } });
    fireEvent.click(screen.getByRole('button', { name: /Create my button/ }));
    expect(screen.getByText('Design your button')).toBeTruthy();
    expect((screen.getByLabelText('Button text') as HTMLInputElement).value).toMatch(/book|table|reserve|availability/i);
    fireEvent.change(screen.getByLabelText('Button text'), { target: { value: 'Submit' } });
    fireEvent.click(screen.getByRole('button', { name: /Next: Review/ }));
    expect(screen.getByText('How good is it?')).toBeTruthy();
    expect(screen.getAllByText(/is generic/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Next: Test/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next: Export/ }));
    expect(screen.getByText('Take it with you')).toBeTruthy();
  });
  it('persists projects to localStorage', async () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(within(screen.getAllByRole('navigation', { name: 'Main' })[0]).getByRole('button', { name: 'CTA Studio' }));
    await screen.findByText('What are you making?', undefined, { timeout: 4000 });
    await act(async () => { await new Promise((r) => setTimeout(r, 400)); });
    const saved = JSON.parse(localStorage.getItem('cta-lab/projects/v1') || '[]');
    expect(saved.length).toBe(1);
    expect(saved[0].variants[0].copy.label).toBe('Start my free trial');
  });
});
