// Each test starts at a clean address: the app reads #/<workspace> routes on load.
import { beforeEach } from 'vitest';
beforeEach(() => { if (typeof window !== 'undefined' && window.location.hash) window.history.replaceState(null, '', window.location.pathname); });
