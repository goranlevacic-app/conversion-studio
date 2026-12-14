// Writes src/theme.css from design/tokens.mjs (npm run tokens).
import { writeFileSync } from 'node:fs';
import { themeCss } from '../design/tokens.mjs';
writeFileSync(new URL('../src/theme.css', import.meta.url), themeCss());
console.log('src/theme.css written');
