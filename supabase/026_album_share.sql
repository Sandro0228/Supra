-- Migration 026 (PH4a): the couple share their photo album with guests. Run after 025, in the Supabase SQL editor.
-- Safe to run twice. Then deploy the Edge Function supabase/functions/album-photos (steps below).
--
-- What changes
--   * The couple's switch is in the plan: `data.event.albumShared` (true = shared; missing = not shared, the default).
--     Guests see the album only while it is shared, the wedding has the photo wall (`photos`) and the album is still
--     kept (until `photosUntil`, Tbilisi date). Hidden photos are never shown, and guests never learn who sent what.
--   * album_info(token): for a household link, a person link or the published guest page, whether to show the album:
--       {status: 'ok', count, until}   count: photos guests can see; until: the last day the album is kept
--       {status: 'none'}               not shared, no photo wall or no date: guests see nothing, never a lock
--       {status: 'unavailable'}        unknown or turned-off link, trashed wedding
--   * album_page(token, before_at, before_id, n): one page of the album for the Edge Function `album-photos`, newest
--     first (keyset paging): {status: 'ok', photos: [{id, at, path, thumb}], more} or the same 'none' / 'unavailable'
--     / {status: 'rate_limited'} (3,000 pages an hour per wedding). Only the service role may call it: storage paths
--     are useful only with the signed URLs the Edge Function makes, after this check.
--   * album_hits: pages served per wedding and hour (for the limit); rows older than a day are dropped as it goes.
--
-- The Edge Function (guests have no login, so the database can't sign them a URL to a private file):
--   supabase functions deploy album-photos --no-verify-jwt
--   It reads SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, which Supabase sets for every function.
--
-- Rollback
--   drop function if exists public.album_info(text), public.album_page(text, timestamptz, uuid, int),
--     public.supra_album_event(text), public.supra_album_open(uuid);
--   drop table if exists public.album_hits;
--   (and: supabase functions delete album-photos)

-- The wedding behind a guest's link: household, person (not turned off) or the published guest page (no device key
-- needed to look)
create or replace function public.supra_album_event(p_token text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare ev uuid;
begin
  if p_token is null or length(p_token) < 8 or length(p_token) > 64 then return null; end if;
  select i.event_id into ev from public.guest_links l join public.invites i on i.id = l.invite_id
   where l.token = p_token and not l.revoked and not i.revoked;
  if ev is null then
    select i.event_id into ev from public.invites i where i.token = p_token and not i.revoked;
  end if;
  if ev is null then
    select e.id into ev from public.events e where e.slug = p_token and e.share_status = 'published'
       and (e.share_expires_at is null or e.share_expires_at > now());
  end if;
  if ev is not null and not exists (select 1 from public.events where id = ev and deleted_at is null) then
    return null;
  end if;
  return ev;
end $$;
revoke all on function public.supra_album_event(text) from public, anon, authenticated;

-- Shared, with the photo wall and a date, and still kept (Tbilisi date): the last day it is kept, else null
create or replace function public.supra_album_open(p_event uuid) returns date
language plpgsql stable security definer set search_path = public as $$
declare f jsonb := public.supra_event_features(p_event); shared boolean; d date; until date;
begin
  select coalesce(e.data#>>'{event,albumShared}' = 'true', false), e.event_date into shared, d
    from public.events e where e.id = p_event;
  if not coalesce((f->>'photos')::boolean, false) or not shared or d is null then return null; end if;
  until := coalesce((f->>'photosUntil')::date, d + 30);
  if (public.supra_now() at time zone 'Asia/Tbilisi')::date > until then return null; end if;
  return until;
end $$;
revoke all on function public.supra_album_open(uuid) from public, anon, authenticated;

create or replace function public.album_info(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ev uuid := public.supra_album_event(p_token); until date; n int;
begin
  if ev is null then return jsonb_build_object('status', 'unavailable'); end if;
  until := public.supra_album_open(ev);
  if until is null then return jsonb_build_object('status', 'none'); end if;
  select count(*) into n from public.photos where event_id = ev and state = 'ready' and not hidden;
  return jsonb_build_object('status', 'ok', 'count', n, 'until', until);
end $$;
revoke all on function public.album_info(text) from public;
grant execute on function public.album_info(text) to anon, authenticated;

create table if not exists public.album_hits (
  event_id uuid not null references public.events(id) on delete cascade,
  hour     timestamptz not null,
  n        int not null default 0,
  primary key (event_id, hour)
);
alter table public.album_hits enable row level security;   -- no policies: only these functions touch it
revoke all on public.album_hits from anon, authenticated;

create or replace function public.album_page(p_token text, p_before_at timestamptz default null,
                                             p_before_id uuid default null, p_n int default 60) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare ev uuid := public.supra_album_event(p_token); h timestamptz := date_trunc('hour', public.supra_now());
        hits int; n int := greatest(1, least(coalesce(p_n, 60), 100)); rows jsonb;
begin
  if ev is null then return jsonb_build_object('status', 'unavailable'); end if;
  if public.supra_album_open(ev) is null then return jsonb_build_object('status', 'none'); end if;
  insert into public.album_hits as a (event_id, hour, n) values (ev, h, 1)
    on conflict (event_id, hour) do update set n = a.n + 1
    returning a.n into hits;
  if hits > 3000 then return jsonb_build_object('status', 'rate_limited', 'retry_after', 3600); end if;
  if hits = 1 then delete from public.album_hits where hour < h - interval '1 day'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'at', p.created_at, 'path', p.path, 'thumb', p.thumb)
                            order by p.created_at desc, p.id desc), '[]'::jsonb)
    into rows
    from (select id, created_at, path, thumb from public.photos
           where event_id = ev and state = 'ready' and not hidden
             and (p_before_at is null or (created_at, id) < (p_before_at, coalesce(p_before_id, 'ffffffff-ffff-ffff-ffff-ffffffffffff'::uuid)))
           order by created_at desc, id desc
           limit n + 1) p;
  return jsonb_build_object('status', 'ok',
                            'photos', (select coalesce(jsonb_agg(x order by i), '[]'::jsonb)
                                         from jsonb_array_elements(rows) with ordinality as t(x, i) where i <= n),
                            'more', jsonb_array_length(rows) > n);
end $$;
revoke all on function public.album_page(text, timestamptz, uuid, int) from public, anon, authenticated;
grant execute on function public.album_page(text, timestamptz, uuid, int) to service_role;
