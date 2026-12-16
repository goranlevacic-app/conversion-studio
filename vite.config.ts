import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { buildSync } from 'esbuild';
import { readdirSync, readFileSync } from 'fs';
import { zipSync, strToU8 } from 'fflate';

/** Publishes the page reader (collector.js), the Chrome extension that runs it (conversion-studio-reader.zip) and the Figma plugin zip. */
const collector = () => ({
  name: 'cs-collector',
  generateBundle(this: any) {
    const out = buildSync({ entryPoints: ['src/live/collectorEntry.ts'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2019' });
    const code = out.outputFiles[0].text;
    this.emitFile({ type: 'asset', fileName: 'collector.js', source: code });
    const files: Record<string, Uint8Array> = { 'collector.js': strToU8(code) };
    for (const f of readdirSync('extension')) files[f] = new Uint8Array(readFileSync(`extension/${f}`));
    this.emitFile({ type: 'asset', fileName: 'conversion-studio-reader.zip', source: zipSync({ 'conversion-studio-reader': files }) });
    // For the Chrome Web Store, which wants manifest.json at the root of the zip.
    this.emitFile({ type: 'asset', fileName: 'conversion-studio-reader-store.zip', source: zipSync({ ...files }) });
    // The Figma plugin (Send to audit, build designs, score frames, tokens, Code Connect), ready to import from its manifest.
    const plugin = buildSync({ entryPoints: ['figma-plugin/src/code.ts'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2017' }).outputFiles[0].text;
    this.emitFile({ type: 'asset', fileName: 'conversion-studio-figma-plugin.zip', source: zipSync({ 'conversion-studio-figma-plugin': { 'manifest.json': new Uint8Array(readFileSync('figma-plugin/manifest.json')), dist: { 'code.js': strToU8(plugin), 'ui.html': new Uint8Array(readFileSync('figma-plugin/src/ui.html')) } } }) });
  },
});

// Two builds:
//  - default (`npm run build`): code-split for the web (GitHub Pages), plus collector.js and the extension zip.
//  - single file (`npm run build:single`): everything inlined into one index.html for offline use / artifacts.
const single = process.env.SINGLE === '1';

/** The single-file copy opens straight into the app: the web landing page (and its markers) are left out. */
const noLanding = () => ({
  name: 'cs-no-landing',
  transformIndexHtml: (html: string) => html.replace(/\s*<!-- landing:start -->[\s\S]*?<!-- landing:end -->/g, ''),
});

export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [noLanding(), viteSingleFile()] : [collector()])],
  build: single ? { outDir: 'dist-single' } : {
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom'] } } },
  },
  test: { environment: 'jsdom', setupFiles: ['tests/setup.ts'], include: ['tests/**/*.test.ts?(x)', 'figma-plugin/tests/**/*.test.ts'] },
} as any);
