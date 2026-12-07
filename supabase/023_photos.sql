-- Migration 023 (PH1a): the photo wall on the server. Run after 022, in the Supabase SQL editor. Safe to run twice.
-- Works on Supabase's free plan for testing (1 GB of storage); the Pro plan is for launch (docs/PLANS_V2.md §8).
--
-- What changes
--   * Storage bucket `photos` (private; JPEG or WebP; at most 5 MB a file). Each photo is two files the guest's phone
--     makes: the photo (longest side about 2000 px) and a small thumbnail, `<event>/<photo id>.jpg` and `…-t.jpg`.
--   * photos: one row per photo (who took it, sizes, pending → ready → deleted, hidden by the couple). Owner-only
--     (RLS): the couple read them and hide or show them; nobody inserts or deletes rows directly.
--   * photo_begin(token, bytes, thumb bytes, type, device): a guest asks to upload one photo through their household
--     link, their own person link or the public guest page (which then needs a device key the phone keeps). The server
--     checks the photo wall add-on (`photos`), the wedding day's window (08:00 until 03:00 the next night, Tbilisi
--     time), the album's room (`photoCap`, counting uploads under way), each guest's share (200, or
--     `data.event.photoPer`) and 60 an hour, then answers {status: ok, id, path, thumb}. Other answers: unavailable,
--     locked, closed (with opens, closes), full, limit, rate_limited.
--   * Uploading: a storage policy lets anyone upload only into a slot photo_begin made in the last two hours, so
--     nothing else can be put in the bucket. photo_done(token, id, device) checks both files arrived and their real
--     sizes, and makes the photo ready; photo_mine lists a guest's own photos; photo_delete takes one of theirs back.
--   * The couple: photo_begin_couple / photo_done_couple (any day until the album is deleted, no per-guest limits),
--     photos_remove(ids) deletes photos, and a storage policy lets them read the files of their own photos (signed
--     URLs). Files of deleted photos and of albums past `photosUntil` are removed by the purge function (PH1b).
--
-- Rollback
--   drop policy if exists "guests upload photos into their slot" on storage.objects;
--   drop policy if exists "couple reads their photos" on storage.objects;
--   drop function if exists public.photo_begin(text, int, int, text, text), public.photo_done(text, uuid, text),
--     public.photo_mine(text, text), public.photo_delete(text, uuid, text), public.photo_begin_couple(uuid, int, int, text),
--     public.photo_done_couple(uuid), public.photos_remove(uuid[]), public.supra_photo_slot(text),
--     public.supra_photo_owned(text), public.supra_photo_who(text, text), public.supra_photo_window(date),
--     public.supra_photo_new(uuid, text, uuid, uuid, text, text, int, int, text), public.supra_photo_ready(public.photos),
--     public.supra_now();
--   drop table if exists public.photos;
--   Delete the bucket's files in the dashboard (Storage › photos), then: delete from storage.buckets where id = 'photos';

-- 1. Time (tests set `supra.now`; the API can't, since clients can't run SET) ------------------------------------------
create or replace function public.supra_now() returns timestamptz
language sql stable as $$
  select coalesce(nullif(current_setting('supra.now', true), '')::timestamptz, now())
$$;
revoke all on function public.supra_now() from public, anon, authenticated;

-- The wedding day's photo window: 08:00 until 03:00 the next night, Tbilisi time
create or replace function public.supra_photo_window(d date) returns tstzrange
language sql immutable as $$
  select tstzrange(((d + time '08:00')::timestamp at time zone 'Asia/Tbilisi'),
                   ((d + 1 + time '03:00')::timestamp at time zone 'Asia/Tbilisi'), '[)')
$$;
revoke all on function public.supra_photo_window(date) from public, anon, authenticated;

-- 2. The table ------------------------------------------------------------------------------------------------------
create table if not exists public.photos (
  id          uuid primary key,
  event_id    uuid not null references public.events(id) on delete cascade,
  path        text not null unique,
  thumb       text not null unique,
  kind        text not null check (kind in ('household', 'person', 'guest', 'couple')),
  who_key     text not null,                    -- whose share it counts against: l:<link> | i:<invite> | d:<device> | couple
  invite_id   uuid references public.invites(id) on delete set null,
  link_id     uuid references public.guest_links(id) on delete set null,
  by_name     text,                             -- the household or person, as the couple know them; null from the guest page
  bytes       int not null check (bytes > 0),
  thumb_bytes int not null check (thumb_bytes > 0),
  state       text not null default 'pending' check (state in ('pending', 'ready', 'deleted')),
  hidden      boolean not null default false,
  created_at  timestamptz not null default now(),
  ready_at    timestamptz,
  deleted_at  timestamptz
);
create index if not exists photos_event_idx on public.photos (event_id, state, created_at desc);
create index if not exists photos_who_idx on public.photos (event_id, who_key, created_at);

alter table public.photos enable row level security;
drop policy if exists "owner reads photos" on public.photos;
create policy "owner reads photos" on public.photos for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
drop policy if exists "owner hides photos" on public.photos;
create policy "owner hides photos" on public.photos for update to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
revoke all on public.photos from anon, authenticated;
grant select on public.photos to authenticated;
grant update (hidden) on public.photos to authenticated;

-- 3. The bucket -----------------------------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 5242880, array['image/jpeg', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

-- 4. Who is uploading ---------------------------------------------------------------------------------------------------
-- A person link, a household link or the published guest page (with the phone's device key) of a wedding not in the
-- trash: {event, kind, invite, link, name, key}, or null.
create or replace function public.supra_photo_who(p_token text, p_device text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l public.guest_links; i public.invites; e public.events; p jsonb;
begin
  if p_token is null or length(p_token) < 8 or length(p_token) > 64 then return null; end if;
  select * into l from public.guest_links where token = p_token and not revoked;
  if found then
    select * into i from public.invites where id = l.invite_id and not revoked;
    if not found then return null; end if;
    select * into e from public.events where id = i.event_id and deleted_at is null;
    if not found then return null; end if;
    p := public.supra_person(i, e.data, l);
    if p is null then return null; end if;
    return jsonb_build_object('event', e.id, 'kind', 'person', 'invite', i.id, 'link', l.id, 'name', p->>'name',
                              'key', 'l:' || l.id);
  end if;
  select * into i from public.invites where token = p_token and not revoked;
  if found then
    select * into e from public.events where id = i.event_id and deleted_at is null;
    if not found then return null; end if;
    return jsonb_build_object('event', e.id, 'kind', 'household', 'invite', i.id, 'name', i.name, 'key', 'i:' || i.id);
  end if;
  select * into e from public.events where slug = p_token and deleted_at is null and share_status = 'published'
     and (share_expires_at is null or share_expires_at > now());
  if found and p_device ~ '^[A-Za-z0-9_-]{16,64}$' then
    return jsonb_build_object('event', e.id, 'kind', 'guest', 'key', 'd:' || p_device);
  end if;
  return null;
end $$;
revoke all on function public.supra_photo_who(text, text) from public, anon, authenticated;

-- 5. A new upload slot (checks shared by guests and the couple) ------------------------------------------------------
create or replace function public.supra_photo_new(p_event uuid, p_kind text, p_invite uuid, p_link uuid, p_name text,
                                                  p_key text, p_bytes int, p_thumb int, p_type text) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare f jsonb := public.supra_event_features(p_event); per int; n int; id uuid := gen_random_uuid(); ext text; base text;
        live constant interval := interval '2 hours';
begin
  if p_type not in ('image/jpeg', 'image/webp') then raise exception 'photos are JPEG or WebP' using errcode = '22023'; end if;
  if p_bytes is null or p_bytes < 1 or p_bytes > 5242880 then raise exception 'photo too large' using errcode = '22023'; end if;
  if p_thumb is null or p_thumb < 1 or p_thumb > 307200 then raise exception 'thumbnail too large' using errcode = '22023'; end if;
  -- one upload decided at a time per wedding, so two phones can't both take the album's last place
  perform pg_advisory_xact_lock(hashtext('supra.photos:' || p_event));
  select count(*) into n from public.photos
   where event_id = p_event and (state = 'ready' or (state = 'pending' and created_at > now() - live));
  if n >= coalesce((f->>'photoCap')::int, 0) then return jsonb_build_object('status', 'full'); end if;
  if p_kind <> 'couple' then
    select greatest(1, least(2000, coalesce(case when e.data#>>'{event,photoPer}' ~ '^\d{1,4}$'
                                                 then (e.data#>>'{event,photoPer}')::int end, 200)))
      into per from public.events e where e.id = p_event;
    select count(*) into n from public.photos
     where event_id = p_event and who_key = p_key and (state = 'ready' or (state = 'pending' and created_at > now() - live));
    if n >= per then return jsonb_build_object('status', 'limit', 'limit', per); end if;
    select count(*) into n from public.photos
     where event_id = p_event and who_key = p_key and created_at > now() - interval '1 hour';
    if n >= 60 then return jsonb_build_object('status', 'rate_limited', 'retry_after', 3600); end if;
  end if;
  ext := case when p_type = 'image/webp' then 'webp' else 'jpg' end;
  base := p_event || '/' || id;
  insert into public.photos (id, event_id, path, thumb, kind, who_key, invite_id, link_id, by_name, bytes, thumb_bytes)
  values (id, p_event, base || '.' || ext, base || '-t.' || ext, p_kind, p_key, p_invite, p_link, p_name, p_bytes, p_thumb);
  return jsonb_build_object('status', 'ok', 'id', id, 'bucket', 'photos', 'path', base || '.' || ext,
                            'thumb', base || '-t.' || ext);
end $$;
revoke all on function public.supra_photo_new(uuid, text, uuid, uuid, text, text, int, int, text) from public, anon, authenticated;

-- Both files arrived (storage.objects is written by the Storage API on upload) and are within the limits
create or replace function public.supra_photo_ready(r public.photos) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare a bigint; b bigint;
begin
  if r.state = 'ready' then return jsonb_build_object('status', 'ok'); end if;
  if r.state <> 'pending' then return jsonb_build_object('status', 'unavailable'); end if;
  select coalesce((metadata->>'size')::bigint, 0) into a from storage.objects where bucket_id = 'photos' and name = r.path;
  select coalesce((metadata->>'size')::bigint, 0) into b from storage.objects where bucket_id = 'photos' and name = r.thumb;
  if a is null or b is null then return jsonb_build_object('status', 'missing'); end if;
  if a > 5242880 or b > 307200 then
    update public.photos set state = 'deleted', deleted_at = now() where id = r.id;
    return jsonb_build_object('status', 'too_large');
  end if;
  update public.photos set state = 'ready', ready_at = now(), bytes = greatest(a, 1), thumb_bytes = greatest(b, 1)
   where id = r.id;
  return jsonb_build_object('status', 'ok');
end $$;
revoke all on function public.supra_photo_ready(public.photos) from public, anon, authenticated;

-- 6. Guests -----------------------------------------------------------------------------------------------------------
create or replace function public.photo_begin(p_token text, p_bytes int, p_thumb_bytes int, p_type text,
                                              p_device text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare w jsonb := public.supra_photo_who(p_token, p_device); ev uuid; f jsonb; d date; win tstzrange;
begin
  if w is null then return jsonb_build_object('status', 'unavailable'); end if;
  ev := (w->>'event')::uuid;
  f := public.supra_event_features(ev);
  if not coalesce((f->>'photos')::boolean, false) then return jsonb_build_object('status', 'locked'); end if;
  select event_date into d from public.events where id = ev;
  if d is null then return jsonb_build_object('status', 'closed'); end if;
  win := public.supra_photo_window(d);
  if not (public.supra_now() <@ win) then
    return jsonb_build_object('status', 'closed', 'opens', lower(win), 'closes', upper(win));
  end if;
  return public.supra_photo_new(ev, w->>'kind', (w->>'invite')::uuid, (w->>'link')::uuid, w->>'name', w->>'key',
                                p_bytes, p_thumb_bytes, p_type);
end $$;
revoke all on function public.photo_begin(text, int, int, text, text) from public;
grant execute on function public.photo_begin(text, int, int, text, text) to anon, authenticated;

create or replace function public.photo_done(p_token text, p_id uuid, p_device text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare w jsonb := public.supra_photo_who(p_token, p_device); r public.photos;
begin
  if w is null then return jsonb_build_object('status', 'unavailable'); end if;
  select * into r from public.photos where id = p_id and event_id = (w->>'event')::uuid and who_key = w->>'key' for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  return public.supra_photo_ready(r);
end $$;
revoke all on function public.photo_done(text, uuid, text) from public;
grant execute on function public.photo_done(text, uuid, text) to anon, authenticated;

-- A guest's own photos, newest first (the files stay private; the page shows what the phone still has)
create or replace function public.photo_mine(p_token text, p_device text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w jsonb := public.supra_photo_who(p_token, p_device);
begin
  if w is null then return jsonb_build_object('status', 'unavailable'); end if;
  return jsonb_build_object('status', 'ok', 'photos', coalesce((
    select jsonb_agg(jsonb_build_object('id', id, 'at', created_at) order by created_at desc)
      from public.photos where event_id = (w->>'event')::uuid and who_key = w->>'key' and state = 'ready'), '[]'::jsonb));
end $$;
revoke all on function public.photo_mine(text, text) from public;
grant execute on function public.photo_mine(text, text) to anon, authenticated;

create or replace function public.photo_delete(p_token text, p_id uuid, p_device text default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare w jsonb := public.supra_photo_who(p_token, p_device);
begin
  if w is null then return jsonb_build_object('status', 'unavailable'); end if;
  update public.photos set state = 'deleted', deleted_at = now()
   where id = p_id and event_id = (w->>'event')::uuid and who_key = w->>'key' and state <> 'deleted';
  return jsonb_build_object('status', case when found then 'ok' else 'unavailable' end);
end $$;
revoke all on function public.photo_delete(text, uuid, text) from public;
grant execute on function public.photo_delete(text, uuid, text) to anon, authenticated;

-- 7. The couple ---------------------------------------------------------------------------------------------------------
create or replace function public.photo_begin_couple(p_event uuid, p_bytes int, p_thumb_bytes int, p_type text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare f jsonb;
begin
  if not exists (select 1 from public.events where id = p_event and owner = auth.uid() and deleted_at is null) then
    raise exception 'not found' using errcode = '42501';
  end if;
  f := public.supra_event_features(p_event);
  if not coalesce((f->>'photos')::boolean, false) then return jsonb_build_object('status', 'locked'); end if;
  if f->>'photosUntil' is not null and (public.supra_now() at time zone 'Asia/Tbilisi')::date > (f->>'photosUntil')::date then
    return jsonb_build_object('status', 'closed');
  end if;
  return public.supra_photo_new(p_event, 'couple', null, null, null, 'couple', p_bytes, p_thumb_bytes, p_type);
end $$;
revoke all on function public.photo_begin_couple(uuid, int, int, text) from public, anon;
grant execute on function public.photo_begin_couple(uuid, int, int, text) to authenticated;

create or replace function public.photo_done_couple(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r public.photos;
begin
  select p.* into r from public.photos p join public.events e on e.id = p.event_id
   where p.id = p_id and e.owner = auth.uid() for update of p;
  if not found then raise exception 'not found' using errcode = '42501'; end if;
  return public.supra_photo_ready(r);
end $$;
revoke all on function public.photo_done_couple(uuid) from public, anon;
grant execute on function public.photo_done_couple(uuid) to authenticated;

-- Deleting photos: rows are marked at once (nobody sees them again); the purge function removes their files (PH1b)
create or replace function public.photos_remove(p_ids uuid[]) returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  update public.photos p set state = 'deleted', deleted_at = now()
    from public.events e
   where e.id = p.event_id and e.owner = auth.uid() and p.id = any(p_ids) and p.state <> 'deleted';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.photos_remove(uuid[]) from public, anon;
grant execute on function public.photos_remove(uuid[]) to authenticated;

-- 8. Storage policies -------------------------------------------------------------------------------------------------
-- An upload slot photo_begin made in the last two hours, not filled yet
create or replace function public.supra_photo_slot(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.photos
                  where (path = p_name or thumb = p_name) and state = 'pending' and created_at > now() - interval '2 hours')
$$;
revoke all on function public.supra_photo_slot(text) from public;
grant execute on function public.supra_photo_slot(text) to anon, authenticated;

-- A file of one of the signed-in couple's photos (not deleted)
create or replace function public.supra_photo_owned(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.photos p join public.events e on e.id = p.event_id
                  where (p.path = p_name or p.thumb = p_name) and p.state <> 'deleted' and e.owner = auth.uid())
$$;
revoke all on function public.supra_photo_owned(text) from public, anon;
grant execute on function public.supra_photo_owned(text) to authenticated;

drop policy if exists "guests upload photos into their slot" on storage.objects;
create policy "guests upload photos into their slot" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'photos' and public.supra_photo_slot(name));
drop policy if exists "couple reads their photos" on storage.objects;
create policy "couple reads their photos" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.supra_photo_owned(name));
