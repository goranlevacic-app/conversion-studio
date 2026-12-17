-- Monitor alerts by email: when a monitored page gets worse, the browser that ran the monitor asks the
-- `monitor-alert` function to email the signed-in user. The email only ever goes to the caller's own
-- address (read from their session by the function), and cs_alert_allowed() caps it per user.
--
-- Run after 0001_init.sql. Safe to re-run.

create table if not exists public.alert_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  sent_at timestamptz not null default now()
);
create index if not exists alert_log_user_sent on public.alert_log (user_id, sent_at desc);
alter table public.alert_log enable row level security;
revoke all on public.alert_log from anon, authenticated;

/** Records one alert for the caller and says whether it may be sent: at most 20 in 24 hours. */
create or replace function public.cs_alert_allowed() returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then return false; end if;
  select count(*) into n from public.alert_log where user_id = auth.uid() and sent_at > now() - interval '24 hours';
  if n >= 20 then return false; end if;
  insert into public.alert_log (user_id) values (auth.uid());
  delete from public.alert_log where sent_at < now() - interval '7 days';
  return true;
end $$;
revoke all on function public.cs_alert_allowed() from public, anon;
grant execute on function public.cs_alert_allowed() to authenticated;
