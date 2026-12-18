-- Opt-in usage counts (src/lib/usage.ts). Browsers that opted in add rows; nobody can read them through
-- the API. The site owner reads the views below in the SQL editor (or with the service role).
-- Rows hold an event name from a fixed list, a few fixed-choice properties, a random install id,
-- a session id, the time and the app version. No addresses, titles or page content.
--
-- Run after 0001_init.sql. Safe to re-run.

create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  install_id uuid not null,
  session_id text not null check (char_length(session_id) between 1 and 64),
  name text not null check (name in (
    'first_visit', 'app_open', 'sample_opened', 'analysis_started', 'analysis_saved', 'finding_opened',
    'finding_action', 'fix_first_shown', 'goal_set', 'ticket_created', 'digest_viewed', 'report_exported', 'library_action')),
  props jsonb not null default '{}'::jsonb check (jsonb_typeof(props) = 'object' and pg_column_size(props) < 1024),
  at timestamptz not null check (at > timestamptz '2026-01-01' and at < now() + interval '1 day'),
  app_version text not null check (char_length(app_version) between 1 and 20),
  received_at timestamptz not null default now()
);
create index if not exists usage_events_install_at on public.usage_events (install_id, at);
create index if not exists usage_events_name_at on public.usage_events (name, at);

alter table public.usage_events enable row level security;
revoke all on public.usage_events from anon, authenticated;
grant insert on public.usage_events to anon, authenticated;
drop policy if exists "anyone may add usage counts" on public.usage_events;
create policy "anyone may add usage counts" on public.usage_events for insert to anon, authenticated with check (true);

-- ---------------------------------------------------------------- the success metrics (owner only)
-- Sample-project activity carries props.sample = true and is left out everywhere below.

-- Time from first visit to the first real finding opened, per browser.
create or replace view public.usage_first_finding as
  select f.install_id, f.first_visit, o.first_finding,
         round(extract(epoch from (o.first_finding - f.first_visit)) / 60.0, 1) as minutes
  from (select install_id, min(at) as first_visit from public.usage_events where name = 'first_visit' group by install_id) f
  left join (select install_id, min(at) as first_finding from public.usage_events
             where name = 'finding_opened' and coalesce((props->>'sample')::boolean, false) = false group by install_id) o
    using (install_id);

-- Week by week: browsers active, analyses saved, actions taken on findings, and actions per analysis.
create or replace view public.usage_weekly as
  select date_trunc('week', at) as week,
         count(distinct install_id) filter (where name = 'app_open') as active_browsers,
         count(*) filter (where name = 'analysis_saved' and coalesce((props->>'sample')::boolean, false) = false) as analyses,
         count(*) filter (where name = 'finding_action' and props->>'action' in ('decision', 'ticket', 'fix') and coalesce((props->>'sample')::boolean, false) = false) as actions,
         round(count(*) filter (where name = 'finding_action' and props->>'action' in ('decision', 'ticket', 'fix') and coalesce((props->>'sample')::boolean, false) = false)::numeric
               / nullif(count(*) filter (where name = 'analysis_saved' and coalesce((props->>'sample')::boolean, false) = false), 0), 2) as actions_per_analysis,
         count(*) filter (where name = 'finding_action' and props->>'action' = 'label_wrong') as marked_wrong,
         count(*) filter (where name = 'finding_action' and props->>'action' in ('label_correct', 'label_wrong')) as labelled
  from public.usage_events group by 1 order by 1 desc;

-- Headline figures for the roadmap's gates.
create or replace view public.usage_summary as
  select
    (select percentile_cont(0.5) within group (order by minutes) from public.usage_first_finding where minutes is not null) as median_minutes_to_first_finding,
    (select count(*) from public.usage_first_finding) as browsers_opted_in,
    (select round(100.0 * count(*) filter (where minutes is not null) / nullif(count(*), 0), 1) from public.usage_first_finding) as pct_reaching_a_finding,
    (select count(*) from public.usage_events where name = 'goal_set') as goals_set,
    (select count(*) from public.usage_events where name = 'ticket_created') as tickets_drafted;

revoke all on public.usage_first_finding, public.usage_weekly, public.usage_summary from anon, authenticated;
