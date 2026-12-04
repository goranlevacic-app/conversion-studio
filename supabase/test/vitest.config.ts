import { defineConfig } from 'vitest/config';
// The database tests: node environment, no app setup. Skipped unless CS_PG points at a Postgres.
export default defineConfig({ test: { environment: 'node', include: ['supabase/test/**/*.test.ts'], root: '.' } });
