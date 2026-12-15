-- Hosted capture: capturing a page without the browser extension.
--
-- A signed-in user asks for a capture through the `capture-start` function, which calls
-- cs_capture_request() with the user's own token (so the limits below apply to them) and then starts
-- the "Hosted capture" GitHub workflow with only the job id. The workflow reads the address from here
-- with the service key, renders the page with the published Reader extension, uploads the result to the
-- private `captures` bucket under <user id>/<job id>.json.gz and marks the job done. The app downloads
-- the result, then deletes it. Results and jobs older than 7 days are removed by the workflow.
--
-- Run after 0001_init.sql. Safe to re-run.

create or replace function public.cs_capture_limits() returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'per_day', 20,        -- captures a user can start in 24 hours
    'active', 2,          -- queued or running at once, per user
    'sizes', 6,           -- sizes per capture
    'min_width', 280, 'max_width', 2560, 'max_height', 2000
  )
$$;

create table if not exists public.capture_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  url text not null check (length(url) <= 2000),
  sizes jsonb not null,
  options jsonb not null default '{}'::jsonb,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  progress text,
  error text,
  result_path text,
  run_url text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz
);
create index if not exists capture_jobs_user_created on public.capture_jobs (user_id, created_at desc);
alter table public.capture_jobs enable row level security;

-- Users read their own jobs. Nobody writes them directly: requests go through cs_capture_request(),
-- and only the runner (service key, which bypasses row-level security) updates them.
drop policy if exists "capture jobs: own" on public.capture_jobs;
create policy "capture jobs: own" on public.capture_jobs for select to authenticated using (user_id = auth.uid());
revoke all on public.capture_jobs from anon, authenticated;
grant select on public.capture_jobs to authenticated;

/** True for addresses a capture must not open: this machine, private networks and link-local ranges. */
create or replace function public.cs_private_host(h text) returns boolean language sql immutable as $$
  select h is null or h = '' or h = 'localhost' or h ~ '\.(localhost|local|internal|lan|home|corp)$'
    or h ~ '^(127|10|0)\.' or h ~ '^192\.168\.' or h ~ '^169\.254\.' or h ~ '^172\.(1[6-9]|2[0-9]|3[01])\.'
    or h ~ '^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.'
    or h ~ '^\[' or h ~ '^[0-9]+$' or h !~ '\.'
$$;

/** Records a capture request for the signed-in user after checking the address, the sizes and the limits. Returns the job id. */
create or replace function public.cs_capture_request(p_url text, p_sizes jsonb, p_options jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.cs_capture_limits();
  host text;
  s jsonb;
  w int; h int;
  id uuid;
begin
  if me is null then raise exception 'Sign in to capture pages without the extension.'; end if;
  if p_url is null or p_url !~* '^https?://[^/?#\s]+' or length(p_url) > 2000 then raise exception 'Enter a web address that starts with http:// or https://.'; end if;
  host := lower(substring(p_url from '^[a-zA-Z]+://(?:[^@/?#]*@)?(\[[^\]]*\]|[^:/?#]+)'));
  if public.cs_private_host(host) then raise exception 'That address is on a private network. Hosted capture can only open public websites.'; end if;
  if jsonb_typeof(p_sizes) <> 'array' or jsonb_array_length(p_sizes) = 0 then raise exception 'Choose at least one size.'; end if;
  if jsonb_array_length(p_sizes) > (lim ->> 'sizes')::int then raise exception 'Choose at most % sizes for one hosted capture.', lim ->> 'sizes'; end if;
  for s in select * from jsonb_array_elements(p_sizes) loop
    w := (s ->> 'width')::int; h := (s ->> 'height')::int;
    if w is null or h is null or w < (lim ->> 'min_width')::int or w > (lim ->> 'max_width')::int or h < 200 or h > (lim ->> 'max_height')::int
    then raise exception 'Sizes must be between % and % pixels wide.', lim ->> 'min_width', lim ->> 'max_width'; end if;
  end loop;
  if jsonb_typeof(coalesce(p_options, '{}'::jsonb)) <> 'object' or length(coalesce(p_options, '{}'::jsonb)::text) > 20000 then raise exception 'Capture options are not valid.'; end if;
  perform pg_advisory_xact_lock(hashtext('cs_capture:' || me::text));
  if (select count(*) from public.capture_jobs where user_id = me and status in ('queued', 'running') and created_at > now() - interval '30 minutes') >= (lim ->> 'active')::int
  then raise exception 'You already have % captures in progress. Wait for one to finish.', lim ->> 'active'; end if;
  if (select count(*) from public.capture_jobs where user_id = me and created_at > now() - interval '24 hours') >= (lim ->> 'per_day')::int
  then raise exception 'You have reached today''s limit of % hosted captures. The extension has no limit.', lim ->> 'per_day'; end if;
  insert into public.capture_jobs (user_id, url, sizes, options) values (me, p_url, p_sizes, coalesce(p_options, '{}'::jsonb)) returning capture_jobs.id into id;
  return id;
end $$;

/** Marks one of the caller's jobs failed (the function calls this when GitHub refuses to start the run). */
create or replace function public.cs_capture_fail(p_id uuid, p_error text)
returns void language sql security definer set search_path = public as $$
  update public.capture_jobs set status = 'failed', error = left(p_error, 500), finished_at = now()
  where id = p_id and user_id = auth.uid() and status = 'queued'
$$;

revoke execute on function public.cs_capture_request(text, jsonb, jsonb), public.cs_capture_fail(uuid, text), public.cs_capture_limits(), public.cs_private_host(text) from public, anon;
grant execute on function public.cs_capture_request(text, jsonb, jsonb), public.cs_capture_fail(uuid, text), public.cs_capture_limits() to authenticated;

-- ---------------------------------------------------------------- results bucket (private)
insert into storage.buckets (id, name, public, file_size_limit)
values ('captures', 'captures', false, 52428800)
on conflict (id) do update set public = false;

drop policy if exists "captures: read own" on storage.objects;
create policy "captures: read own" on storage.objects for select to authenticated
  using (bucket_id = 'captures' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "captures: delete own" on storage.objects;
create policy "captures: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'captures' and (storage.foldername(name))[1] = auth.uid()::text);
