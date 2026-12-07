-- Migration 024 (PH1b): removing the photo wall's files. Run after 023, in the Supabase SQL editor. Safe to run twice.
--
-- Supabase refuses deleting from storage.objects in SQL; files go only through the Storage API. So the database keeps
-- a list of files to remove, and the Edge Function `purge-photos` (supabase/functions/purge-photos) removes them.
--
-- What changes
--   * photo_purge: names of files in the `photos` bucket waiting to be removed. Nobody but the server reads it.
--   * A trigger puts a photo's two files on that list whenever its row is deleted, however that happens: the sweep
--     below, a wedding deleted forever from the trash (supra_purge_trash), or a deleted account (delete_my_account).
--   * supra_photo_sweep() deletes the rows of
--       - photos deleted by a guest or the couple (state 'deleted'), once they no longer count in the hourly limit;
--       - upload slots never filled (pending for 3 hours; the upload policy closes them after 2);
--       - every photo of an album past its keeping date (`photosUntil`, Tbilisi date; without the add-on any more,
--         30 days after the wedding).
--   * photo_purge_take(n) / photo_purge_done(names): the Edge Function takes up to n names, removes the files, then
--     takes them off the list. Only the service role (the Edge Function) may call these three.
--
-- Setting up (once, after running this file)
--   1. Deploy the function without JWT checks (it checks its own secret):
--        supabase functions deploy purge-photos --no-verify-jwt
--   2. Give it a long random secret:  supabase secrets set PURGE_SECRET=<random>
--   3. Keep the project URL and the same secret in Vault (SQL editor):
--        select vault.create_secret('https://<project>.supabase.co', 'supra_project_url');
--        select vault.create_secret('<random>', 'supra_purge_secret');
--   4. Enable the pg_cron and pg_net extensions (Database › Extensions), then schedule it daily (00:17 UTC = 04:17 in
--      Tbilisi, after the wedding night's window closes):
--        select cron.schedule('supra-purge-photos', '17 0 * * *', $job$
--          select net.http_post(
--            url := (select decrypted_secret from vault.decrypted_secrets where name = 'supra_project_url')
--                   || '/functions/v1/purge-photos',
--            headers := jsonb_build_object('Content-Type', 'application/json', 'x-purge-secret',
--                       (select decrypted_secret from vault.decrypted_secrets where name = 'supra_purge_secret')),
--            body := '{}'::jsonb, timeout_milliseconds := 60000)
--        $job$);
--
-- Rollback
--   select cron.unschedule('supra-purge-photos');
--   drop trigger if exists photos_purge_files on public.photos;
--   drop function if exists public.supra_photo_queue(), public.supra_photo_sweep(), public.photo_purge_take(int),
--     public.photo_purge_done(text[]);
--   drop table if exists public.photo_purge;

-- 1. The list of files to remove --------------------------------------------------------------------------------------
create table if not exists public.photo_purge (
  name      text primary key,
  queued_at timestamptz not null default now()
);
create index if not exists photo_purge_queued_idx on public.photo_purge (queued_at);
alter table public.photo_purge enable row level security;   -- no policies: clients never see it
revoke all on public.photo_purge from public, anon, authenticated;

-- 2. A deleted photo row puts its files on the list ----------------------------------------------------------------------
create or replace function public.supra_photo_queue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.photo_purge (name) values (old.path), (old.thumb) on conflict (name) do nothing;
  return old;
end $$;
revoke all on function public.supra_photo_queue() from public, anon, authenticated;

drop trigger if exists photos_purge_files on public.photos;
create trigger photos_purge_files after delete on public.photos
  for each row execute function public.supra_photo_queue();

-- 3. The sweep: which photos go -------------------------------------------------------------------------------------------
create or replace function public.supra_photo_sweep() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare a int; b int; c int; today date := (public.supra_now() at time zone 'Asia/Tbilisi')::date;
begin
  -- deleted ones, once they are out of the hourly limit (photo_begin counts every row of the last hour)
  delete from public.photos where state = 'deleted' and created_at < public.supra_now() - interval '1 hour';
  get diagnostics a = row_count;
  -- slots never filled; the upload policy stopped taking files into them after 2 hours
  delete from public.photos where state = 'pending' and created_at < public.supra_now() - interval '3 hours';
  get diagnostics b = row_count;
  -- albums past their keeping date
  delete from public.photos p
   using (select x.event_id, coalesce((f->>'photosUntil')::date, e.event_date + 30) as until
            from (select distinct event_id from public.photos) x
            join public.events e on e.id = x.event_id,
                 lateral public.supra_event_features(x.event_id) f) w
   where p.event_id = w.event_id and w.until is not null and w.until < today;
  get diagnostics c = row_count;
  return jsonb_build_object('deleted', a, 'unfinished', b, 'expired', c);
end $$;

-- 4. For the Edge Function: take names, then say they are gone ---------------------------------------------------------
create or replace function public.photo_purge_take(p_limit int default 100) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(name order by queued_at, name), '{}')
    from (select name, queued_at from public.photo_purge order by queued_at, name
           limit greatest(1, least(coalesce(p_limit, 100), 1000))) q
$$;

create or replace function public.photo_purge_done(p_names text[]) returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  delete from public.photo_purge where name = any(p_names);
  get diagnostics n = row_count;
  return n;
end $$;

revoke all on function public.supra_photo_sweep() from public, anon, authenticated;
revoke all on function public.photo_purge_take(int) from public, anon, authenticated;
revoke all on function public.photo_purge_done(text[]) from public, anon, authenticated;
grant execute on function public.supra_photo_sweep() to service_role;
grant execute on function public.photo_purge_take(int) to service_role;
grant execute on function public.photo_purge_done(text[]) to service_role;
