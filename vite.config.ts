import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Two builds:
//  - default (`npm run build`): code-split for the web (GitHub Pages). Heavy parts load on demand.
//  - single file (`npm run build:single`): everything inlined into one index.html for offline use / artifacts.
const single = process.env.SINGLE === '1';

export default defineConfig({
  base: './',
  plugins: [react(), ...(single ? [viteSingleFile()] : [])],
  build: single ? { outDir: 'dist-single' } : {
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom'] } } },
  },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts?(x)', 'figma-plugin/tests/**/*.test.ts'] },
} as any);
