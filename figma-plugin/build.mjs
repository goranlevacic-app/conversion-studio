// Builds the Figma plugin: bundles the main thread (with the shared scoring engine) and copies the UI.
import { build } from 'esbuild';
import { mkdirSync, copyFileSync } from 'node:fs';
mkdirSync(new URL('./dist', import.meta.url), { recursive: true });
await build({ entryPoints: [new URL('./src/code.ts', import.meta.url).pathname], bundle: true, outfile: new URL('./dist/code.js', import.meta.url).pathname, target: 'es2017', format: 'iife', minify: true, logLevel: 'info' });
// Builder alone, exposed on globalThis, for testing in a real Figma file.
await build({ entryPoints: [new URL('./src/builder.ts', import.meta.url).pathname], bundle: true, outfile: new URL('./test-build/builder.js', import.meta.url).pathname, target: 'es2017', format: 'iife', globalName: '__cs', minify: true, logLevel: 'error' });
copyFileSync(new URL('./src/ui.html', import.meta.url), new URL('./dist/ui.html', import.meta.url));
