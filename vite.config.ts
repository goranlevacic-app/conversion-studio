import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { buildSync } from 'esbuild';
import { readdirSync, readFileSync } from 'fs';
import { zipSync, strToU8 } from 'fflate';

/** Publishes the page reader (collector.js) and the Chrome extension that runs it (conversion-studio-reader.zip). */
const collector = () => ({
  name: 'cs-collector',
  generateBundle(this: any) {
    const out = buildSync({ entryPoints: ['src/live/collectorEntry.ts'], bundle: true, minify: true, format: 'iife', write: false, target: 'es2019' });
    const code = out.outputFiles[0].text;
    this.emitFile({ type: 'asset', fileName: 'collector.js', source: code });
    const files: Record<string, Uint8Array> = { 'collector.js': strToU8(code) };
    for (const f of readdirSync('extension')) files[f] = new Uint8Array(readFileSync(`extension/${f}`));
    this.emitFile({ type: 'asset', fileName: 'conversion-studio-reader.zip', source: zipSync({ 'conversion-studio-reader': files }) });
  },
});

// Two builds:
//  - default (`npm run build`): code-split for the web (GitHub Pages), plus collector.js and the extension zip.
//  - single file (`npm run build:single`): everything inlined into one index.html for offline use / artifacts.
const single = process.env.SINGLE === '1';

export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [viteSingleFile()] : [collector()])],
  build: single ? { outDir: 'dist-single' } : {
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom'] } } },
  },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts?(x)', 'figma-plugin/tests/**/*.test.ts'] },
} as any);
