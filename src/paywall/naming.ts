import type { Paywall } from './types';

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'paywall';
export const paywallFileName = (p: Paywall, ext: string) => `${slug(p.name)}.${ext}`;
