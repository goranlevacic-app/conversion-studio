-- Conversion Studio cloud: accounts, shared projects, comments and shared reports.
--
-- The app stays local-first. The cloud holds only what sharing needs: project metadata, members,
-- the project's objects as small JSON documents (pages as summaries with a thumbnail, never full
-- captures), comments, and published reports. Every table has row-level security; the browser
-- only ever holds the public anon key.
--
-- Run once in the Supabase SQL editor (or `supabase db push`). Safe to re-run: objects are created
-- with IF NOT EXISTS / OR REPLACE where Postgres allows it.

-- ---------------------------------------------------------------- limits (protect the free tier)
-- 0.5 GB database on Supabase Free. These caps keep one project to a few MB.
create or replace function public.cs_limits() returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'projects_per_user', 20,
    'members_per_project', 25,
    'items_per_project', 3000,
    'item_bytes', 300000,
    'comment_chars', 4000,
    'report_bytes', 2000000,
    'reports_per_project', 20
  )
$$;

-- ---------------------------------------------------------------- tables

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  name text,
  created_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  goal text check (goal is null or char_length(goal) <= 300),
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  added_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index if not exists project_members_user on public.project_members (user_id);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  email text not null check (email = lower(email) and email like '%_@_%'),
  role text not null check (role in ('editor', 'viewer')),
  invited_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (project_id, email)
);

-- One row per object of a project: kind is what it is, id is its id in the app.
create table if not exists public.items (
  project_id uuid not null references public.projects (id) on delete cascade,
  kind text not null check (kind in ('page', 'flow', 'paywall', 'cta', 'study', 'decision', 'experiment', 'dataset', 'monitor')),
  id text not null check (char_length(id) between 1 and 120),
  data jsonb not null,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid() references auth.users (id) on delete set null,
  primary key (project_id, kind, id)
);
create index if not exists items_changed on public.items (project_id, updated_at);

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- What the comment is about: a finding (by its key), a decision, a page, a flow…
  target_kind text not null check (target_kind in ('finding', 'decision', 'page', 'flow', 'experiment', 'report')),
  target_id text not null check (char_length(target_id) between 1 and 300),
  body text not null check (char_length(body) between 1 and 4000),
  author uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  resolved_at timestamptz,
  resolved_by uuid references auth.users (id) on delete set null
);
create index if not exists comments_target on public.comments (project_id, target_kind, target_id);

-- Published reports: a self-contained HTML page readable by anyone with the link (token).
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  -- Two random UUIDs (gen_random_uuid uses the server's strong random source): 64 hex characters.
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  title text not null check (char_length(title) between 1 and 160),
  -- What the report covers, so the app can regenerate it as the project changes.
  spec jsonb not null default '{}'::jsonb,
  html text not null,
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  revoked boolean not null default false
);

-- How often a published report was opened. Written only by cs_open_report().
create table if not exists public.report_stats (
  report_id uuid primary key references public.reports (id) on delete cascade,
  views integer not null default 0,
  last_viewed_at timestamptz
);

-- ---------------------------------------------------------------- helpers (security definer: they read
-- membership without being subject to the policies that call them)

create or replace function public.cs_role(p uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.project_members where project_id = p and user_id = auth.uid()
$$;
create or replace function public.cs_is_member(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members where project_id = p and user_id = auth.uid())
$$;
create or replace function public.cs_can_edit(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.cs_role(p) in ('owner', 'editor'), false)
$$;
create or replace function public.cs_is_owner(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.cs_role(p) = 'owner', false)
$$;
-- Members of the same project can see each other's email and name.
create or replace function public.cs_shares_project(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.project_members a join public.project_members b on a.project_id = b.project_id
    where a.user_id = auth.uid() and b.user_id = other
  )
$$;

-- ---------------------------------------------------------------- triggers

-- A profile for every account (email from auth).
create or replace function public.cs_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, lower(coalesce(new.email, ''))) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists cs_on_auth_user on auth.users;
create trigger cs_on_auth_user after insert on auth.users for each row execute function public.cs_new_user();

-- The creator of a project is its owner; caps on projects per user.
create or replace function public.cs_project_created() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.projects where owner = new.owner) > (public.cs_limits() ->> 'projects_per_user')::int then
    raise exception 'Project limit reached (% per account)', public.cs_limits() ->> 'projects_per_user';
  end if;
  insert into public.project_members (project_id, user_id, role) values (new.id, new.owner, 'owner');
  return new;
end $$;
drop trigger if exists cs_project_created on public.projects;
create trigger cs_project_created after insert on public.projects for each row execute function public.cs_project_created();

-- The owner can't be changed by an update, and updated_at is the server's clock.
create or replace function public.cs_project_touch() returns trigger language plpgsql as $$
begin
  new.owner := old.owner; new.created_at := old.created_at; new.updated_at := now();
  return new;
end $$;
drop trigger if exists cs_project_touch on public.projects;
create trigger cs_project_touch before update on public.projects for each row execute function public.cs_project_touch();

-- Items: server clock, author, size and count caps.
create or replace function public.cs_item_write() returns trigger language plpgsql as $$
declare lim jsonb := public.cs_limits();
begin
  if pg_column_size(new.data) > (lim ->> 'item_bytes')::int then
    raise exception 'Item too large (% bytes, limit %)', pg_column_size(new.data), lim ->> 'item_bytes';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.items where project_id = new.project_id) >= (lim ->> 'items_per_project')::int then
    raise exception 'Item limit reached (% per project)', lim ->> 'items_per_project';
  end if;
  new.updated_at := now(); new.updated_by := auth.uid();
  return new;
end $$;
drop trigger if exists cs_item_write on public.items;
create trigger cs_item_write before insert or update on public.items for each row execute function public.cs_item_write();

-- Comments: only the body can be edited (by its author); resolving is separate.
create or replace function public.cs_comment_update() returns trigger language plpgsql as $$
begin
  new.project_id := old.project_id; new.target_kind := old.target_kind; new.target_id := old.target_id;
  new.author := old.author; new.created_at := old.created_at;
  if new.body is distinct from old.body then
    if old.author <> auth.uid() then raise exception 'Only the author can edit a comment'; end if;
    new.edited_at := now();
  end if;
  if new.resolved_at is distinct from old.resolved_at then
    new.resolved_by := case when new.resolved_at is null then null else auth.uid() end;
    if new.resolved_at is not null then new.resolved_at := now(); end if;
  end if;
  return new;
end $$;
drop trigger if exists cs_comment_update on public.comments;
create trigger cs_comment_update before update on public.comments for each row execute function public.cs_comment_update();

create or replace function public.cs_report_write() returns trigger language plpgsql as $$
begin
  if octet_length(new.html) > (public.cs_limits() ->> 'report_bytes')::int then
    raise exception 'Report too large (% bytes, limit %)', octet_length(new.html), public.cs_limits() ->> 'report_bytes';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.reports where project_id = new.project_id) >= (public.cs_limits() ->> 'reports_per_project')::int then
    raise exception 'Report limit reached (% per project)', public.cs_limits() ->> 'reports_per_project';
  end if;
  if tg_op = 'UPDATE' then
    new.token := old.token; new.project_id := old.project_id; new.created_by := old.created_by; new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists cs_report_write on public.reports;
create trigger cs_report_write before insert or update on public.reports for each row execute function public.cs_report_write();

-- Members: a project always keeps an owner, and has a member cap.
create or replace function public.cs_member_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and (select count(*) from public.project_members where project_id = new.project_id) >= (public.cs_limits() ->> 'members_per_project')::int then
    raise exception 'Member limit reached (% per project)', public.cs_limits() ->> 'members_per_project';
  end if;
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'owner'
     and (tg_op = 'DELETE' or new.role <> 'owner')
     and exists (select 1 from public.projects where id = old.project_id)
     and (select count(*) from public.project_members where project_id = old.project_id and role = 'owner') <= 1 then
    raise exception 'A project needs at least one owner';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists cs_member_guard on public.project_members;
create trigger cs_member_guard before insert or update or delete on public.project_members for each row execute function public.cs_member_guard();

-- ---------------------------------------------------------------- row-level security

alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.invites enable row level security;
alter table public.items enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
alter table public.report_stats enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using (id = auth.uid() or public.cs_shares_project(id));
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated using (public.cs_is_member(id) or owner = auth.uid());
drop policy if exists projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated with check (owner = auth.uid());
drop policy if exists projects_update on public.projects;
create policy projects_update on public.projects for update to authenticated using (public.cs_can_edit(id)) with check (public.cs_can_edit(id));
drop policy if exists projects_delete on public.projects;
create policy projects_delete on public.projects for delete to authenticated using (public.cs_is_owner(id));

drop policy if exists members_read on public.project_members;
create policy members_read on public.project_members for select to authenticated using (public.cs_is_member(project_id));
drop policy if exists members_update on public.project_members;
create policy members_update on public.project_members for update to authenticated using (public.cs_is_owner(project_id)) with check (public.cs_is_owner(project_id));
-- Owners remove anyone; anyone can leave.
drop policy if exists members_delete on public.project_members;
create policy members_delete on public.project_members for delete to authenticated using (public.cs_is_owner(project_id) or user_id = auth.uid());
-- No insert policy: members join through cs_accept_invites() or the project-created trigger.

drop policy if exists invites_read on public.invites;
create policy invites_read on public.invites for select to authenticated using (public.cs_is_member(project_id) or email = lower(coalesce(auth.jwt() ->> 'email', '')));
drop policy if exists invites_insert on public.invites;
create policy invites_insert on public.invites for insert to authenticated with check (public.cs_is_owner(project_id) and invited_by = auth.uid());
drop policy if exists invites_delete on public.invites;
create policy invites_delete on public.invites for delete to authenticated using (public.cs_is_owner(project_id) or email = lower(coalesce(auth.jwt() ->> 'email', '')));

drop policy if exists items_read on public.items;
create policy items_read on public.items for select to authenticated using (public.cs_is_member(project_id));
drop policy if exists items_insert on public.items;
create policy items_insert on public.items for insert to authenticated with check (public.cs_can_edit(project_id));
drop policy if exists items_update on public.items;
create policy items_update on public.items for update to authenticated using (public.cs_can_edit(project_id)) with check (public.cs_can_edit(project_id));
-- Deletion is a soft delete (deleted = true) so other devices learn about it; rows go with the project.

drop policy if exists comments_read on public.comments;
create policy comments_read on public.comments for select to authenticated using (public.cs_is_member(project_id));
-- Viewers can comment too.
drop policy if exists comments_insert on public.comments;
create policy comments_insert on public.comments for insert to authenticated with check (public.cs_is_member(project_id) and author = auth.uid());
-- The author edits the body; editors and owners can resolve (trigger keeps the rest fixed).
drop policy if exists comments_update on public.comments;
create policy comments_update on public.comments for update to authenticated using (author = auth.uid() or public.cs_can_edit(project_id)) with check (public.cs_is_member(project_id));
drop policy if exists comments_delete on public.comments;
create policy comments_delete on public.comments for delete to authenticated using (author = auth.uid() or public.cs_is_owner(project_id));

drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports for select to authenticated using (public.cs_is_member(project_id));
drop policy if exists reports_insert on public.reports;
create policy reports_insert on public.reports for insert to authenticated with check (public.cs_can_edit(project_id) and created_by = auth.uid());
drop policy if exists reports_update on public.reports;
create policy reports_update on public.reports for update to authenticated using (public.cs_can_edit(project_id)) with check (public.cs_can_edit(project_id));
drop policy if exists report_stats_read on public.report_stats;
create policy report_stats_read on public.report_stats for select to authenticated using (exists (select 1 from public.reports r where r.id = report_id and public.cs_is_member(r.project_id)));
drop policy if exists reports_delete on public.reports;
create policy reports_delete on public.reports for delete to authenticated using (public.cs_can_edit(project_id));

-- ---------------------------------------------------------------- functions the app calls

-- Joins every project the signed-in email was invited to. Returns the project ids joined.
create or replace function public.cs_accept_invites() returns setof uuid
language plpgsql security definer set search_path = public as $$
declare me text := lower(coalesce(auth.jwt() ->> 'email', '')); inv record;
begin
  if auth.uid() is null or me = '' then return; end if;
  for inv in select * from public.invites where email = me loop
    insert into public.project_members (project_id, user_id, role) values (inv.project_id, auth.uid(), inv.role)
      on conflict (project_id, user_id) do nothing;
    delete from public.invites where id = inv.id;
    return next inv.project_id;
  end loop;
end $$;

-- A published report for anyone with its link. Counts the view. Revoked or unknown → nothing.
create or replace function public.cs_open_report(t text) returns table (title text, html text, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare rid uuid;
begin
  select r.id into rid from public.reports r where r.token = t and not r.revoked;
  if rid is null then return; end if;
  insert into public.report_stats (report_id, views, last_viewed_at) values (rid, 1, now())
    on conflict (report_id) do update set views = public.report_stats.views + 1, last_viewed_at = now();
  return query select r.title, r.html, r.updated_at from public.reports r where r.id = rid;
end $$;

-- ---------------------------------------------------------------- grants
-- Grants are explicit (they also work with Supabase's automatic table access turned off); RLS decides
-- what each row allows. Anonymous visitors get nothing except opening a report by its link.
revoke all on all tables in schema public from anon;
revoke execute on function public.cs_limits(), public.cs_role(uuid), public.cs_is_member(uuid), public.cs_can_edit(uuid), public.cs_is_owner(uuid),
  public.cs_shares_project(uuid), public.cs_accept_invites(), public.cs_open_report(text) from anon, public;
grant execute on function public.cs_open_report(text) to anon, authenticated;
grant execute on function public.cs_accept_invites() to authenticated;
grant execute on function public.cs_role(uuid), public.cs_is_member(uuid), public.cs_can_edit(uuid), public.cs_is_owner(uuid), public.cs_shares_project(uuid), public.cs_limits() to authenticated;
grant select, insert, update, delete on public.profiles, public.projects, public.project_members, public.invites, public.items, public.comments, public.reports to authenticated;
grant select on public.report_stats to authenticated;
