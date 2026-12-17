// Supabase Edge Function entry point (Deno). Deploy: supabase functions deploy monitor-alert
// or paste handler.ts and this file into Edge Functions → Deploy a new function in the dashboard.
import { handle } from './handler.ts';

declare const Deno: { serve: (h: (req: Request) => Response | Promise<Response>) => void; env: { toObject: () => Record<string, string> } };
Deno.serve((req) => handle(req, Deno.env.toObject()));
