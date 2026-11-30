// @vitest-environment node
// esbuild needs a real Node environment (jsdom breaks its TextEncoder check), so render to a string.
import { describe, it, expect } from 'vitest';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformSync } from 'esbuild';
import { newPaywall } from '../src/paywall/templates';
import { reactLibrary } from '../src/paywall/reactExport';

describe('React component library export', () => {
  it('compiles as TSX and renders the design’s plans, toggle and table', () => {
    for (const id of ['saas-3tier', 'app-paywall', 'ecom-checkout'] as const) {
      const p = newPaywall(id);
      const code = transformSync(reactLibrary(p), { loader: 'tsx', format: 'cjs', jsx: 'automatic' }).code;
      const mod: { exports: Record<string, unknown> } = { exports: {} };
      new Function('require', 'module', 'exports', code)((m: string) => (m === 'react' ? React : m === 'react/jsx-runtime' ? jsxRuntime : null), mod, mod.exports);
      const html = renderToStaticMarkup(React.createElement(mod.exports.Paywall as React.FC<{ onChoose: () => void }>, { onChoose: () => {} }));
      for (const pl of p.plans) expect(html).toContain(`aria-label="${pl.name}"`);
      expect(html).toContain('--cs-accent');
      if (p.features.enabled && p.features.rows.length) expect(html).toContain('Compare plans');
    }
  });
});
