-- The parts of Supabase the migration relies on, for testing it against a plain Postgres:
-- the auth schema with users, auth.uid() and auth.jwt() read from the request claims (as in
-- Supabase), and the anon / authenticated roles. Not for production: Supabase provides these.
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid
$$;
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
grant usage on schema public, auth to anon, authenticated;
-- Supabase's default: new tables in public are granted to both roles; the migration narrows it.
alter default privileges in schema public grant all on tables to anon, authenticated;
