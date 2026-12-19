-- Instant review: someone with neither the Reader extension nor an account can capture one page on the
-- hosted browser, from a temporary guest session (Supabase anonymous sign-in, the JWT's is_anonymous
-- claim). Guests get far lower limits than accounts: 2 sizes per capture, 1 at a time, 2 a day each,
-- and a daily total for all guests together (cs_guest_daily_cap, 150 by default; change it below).
--
-- Also needed: Authentication -> Sign In / Providers -> "Allow anonymous sign-ins" in the Supabase
-- dashboard. Without it the app says reviews without an account aren't switched on, and nothing else
-- changes. Run after 0002_capture_jobs.sql. Safe to re-run.

alter table public.capture_jobs add column if not exists guest boolean not null default false;
create index if not exists capture_jobs_guest_created on public.capture_jobs (created_at) where guest;

create or replace function public.cs_guest_daily_cap() returns int language sql immutable as $$ select 150 $$;

/** Records a capture request after checking the address, the sizes and the limits: an account's, or a guest's (much lower). Returns the job id. */
create or replace function public.cs_capture_request(p_url text, p_sizes jsonb, p_options jsonb default '{}'::jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  lim jsonb := public.cs_capture_limits();
  host text;
  s jsonb;
  w int; h int;
  id uuid;
  guest boolean := coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
begin
  if me is null then raise exception 'Sign in to capture pages without the extension.'; end if;
  if guest then lim := lim || jsonb_build_object('per_day', 2, 'active', 1, 'sizes', 2); end if;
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
  then raise exception '%', case when guest then format('That''s today''s %s reviews without an account. Sign in for up to 20 a day, or use the Reader extension (no limit).', lim ->> 'per_day') else format('You have reached today''s limit of %s hosted captures. The extension has no limit.', lim ->> 'per_day') end; end if;
  if guest then
    perform pg_advisory_xact_lock(hashtext('cs_capture:guests'));
    if (select count(*) from public.capture_jobs where capture_jobs.guest and created_at > now() - interval '24 hours') >= public.cs_guest_daily_cap()
    then raise exception 'Reviews without an account are used up for today on this server. Sign in, or use the Reader extension.'; end if;
  end if;
  insert into public.capture_jobs (user_id, url, sizes, options, guest) values (me, p_url, p_sizes, coalesce(p_options, '{}'::jsonb), guest) returning capture_jobs.id into id;
  return id;
end $$;

revoke execute on function public.cs_guest_daily_cap() from public, anon, authenticated;
revoke execute on function public.cs_capture_request(text, jsonb, jsonb) from public, anon;
grant execute on function public.cs_capture_request(text, jsonb, jsonb) to authenticated;

-- Guest sessions use the "authenticated" role, like accounts. They are for hosted capture only, so a
-- restrictive policy keeps them out of everything shared: projects, members, invites, items, comments,
-- reports, profiles and alerts. (Restrictive policies are ANDed with the existing ones; accounts are
-- unaffected. Security-definer triggers, such as the profile made for every new user, still run.)
create or replace function public.cs_is_guest() returns boolean language sql stable as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;
grant execute on function public.cs_is_guest() to anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles', 'projects', 'project_members', 'invites', 'items', 'comments', 'reports', 'report_stats', 'alert_log'] loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "no guests" on public.%I', t);
      execute format('create policy "no guests" on public.%I as restrictive for all to authenticated using (not public.cs_is_guest()) with check (not public.cs_is_guest())', t);
    end if;
  end loop;
end $$;

