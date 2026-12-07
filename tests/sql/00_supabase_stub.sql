-- Minimal stand-in for Supabase's auth schema and API roles, for local tests only.
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
-- service_role (Edge Functions): as on Supabase, it skips RLS and gets every table in public
do $$ begin create role service_role nologin bypassrls; exception when duplicate_object then null; end $$;
alter default privileges in schema public grant all on tables to service_role;
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated, service_role;
create schema extensions; grant usage on schema extensions to anon, authenticated;
-- Supabase Storage's tables (023 photos): buckets and objects with row-level security, as on Supabase. The real API
-- writes storage.objects on upload; tests insert rows directly as the uploading role.
create schema storage;
grant usage on schema storage to anon, authenticated;
create table storage.buckets (id text primary key, name text not null, public boolean default false,
                              file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
                              name text, owner uuid, metadata jsonb, created_at timestamptz default now(),
                              unique (bucket_id, name));
alter table storage.objects enable row level security;
grant select on storage.buckets to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
