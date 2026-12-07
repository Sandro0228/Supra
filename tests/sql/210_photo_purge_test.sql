-- Migration 024 (PH1b): which photo files are removed, and only the server sees the list. Fixture event aaaa…01.
\set ON_ERROR_STOP on
delete from public.photo_purge;
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'photos', 'grant', 'purge-test-1', 69) is not null as granted;
set supra.now = '2027-06-12 12:00+04';

-- A. Clients can't sweep, read the list or take names off it
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
do $$ declare r text; begin
  foreach r in array array['anon', 'authenticated'] loop
    execute 'set local role ' || r;
    begin perform public.supra_photo_sweep(); raise exception '% swept', r;
    exception when insufficient_privilege then null; end;
    begin perform public.photo_purge_take(10); raise exception '% took names', r;
    exception when insufficient_privilege then null; end;
    begin perform public.photo_purge_done(array['x']); raise exception '% removed names', r;
    exception when insufficient_privilege then null; end;
    begin perform count(*) from public.photo_purge; raise exception '% read the list', r;
    exception when insufficient_privilege then null; end;
    reset role;
  end loop;
  raise notice 'ok A only the server';
end $$;

-- B. Deleted photos go once out of the hourly limit; unfinished slots after 3 hours; ready photos stay
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state, created_at, deleted_at)
select gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'p/' || k || '.jpg', 'p/' || k || '-t.jpg', 'guest', 'd:x',
       1, 1, s, timestamptz '2027-06-12 12:00+04' - age, case when s = 'deleted' then timestamptz '2027-06-12 11:59+04' end
  from (values ('del-old', 'deleted', interval '2 hours'), ('del-new', 'deleted', interval '10 minutes'),
               ('pend-old', 'pending', interval '4 hours'), ('pend-new', 'pending', interval '1 hour'),
               ('ready', 'ready', interval '5 hours')) v(k, s, age);
set role service_role;
do $$ declare j jsonb := public.supra_photo_sweep(); begin
  assert j = '{"deleted": 1, "unfinished": 1, "expired": 0}'::jsonb, 'sweep: ' || j::text;
  assert (select array_agg(path order by path) from public.photos where path like 'p/%')
       = array['p/del-new.jpg', 'p/pend-new.jpg', 'p/ready.jpg'], 'what stays';
  assert (select array_agg(n order by n collate "C") from unnest(public.photo_purge_take(10)) n)
       = array['p/del-old-t.jpg', 'p/del-old.jpg', 'p/pend-old-t.jpg', 'p/pend-old.jpg'],
    'both files of each: ' || public.photo_purge_take(10)::text;
  raise notice 'ok B deleted photos and unfinished slots';
end $$;
reset role;

-- C. Every photo of an album past its keeping date (photosUntil: 30 days after the wedding, Tbilisi date)
set role service_role;
do $$ begin
  perform set_config('supra.now', '2027-07-12 23:59+04', false);
  assert public.supra_photo_sweep()->>'expired' = '0', 'kept through photosUntil';
  perform set_config('supra.now', '2027-07-13 00:01+04', false);
  assert public.supra_photo_sweep()->>'expired' = '1', 'the rest of the album';
  assert not exists (select 1 from public.photos where path like 'p/%'), 'album empty';
  assert (select count(*) from public.photo_purge) = 10, 'all files listed';
  raise notice 'ok C albums past their keeping date';
end $$;
reset role;
-- without the add-on any more, 30 days after the wedding all the same
delete from public.entitlements where event_id = 'aaaaaaaa-0000-0000-0000-000000000001' and kind like 'photos%';
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state)
values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'q/a.jpg', 'q/a-t.jpg', 'couple', 'couple', 1, 1, 'ready');
set role service_role;
do $$ begin
  perform set_config('supra.now', '2027-07-12 12:00+04', false);
  assert public.supra_photo_sweep()->>'expired' = '0', 'no add-on: kept 30 days';
  perform set_config('supra.now', '2027-07-13 12:00+04', false);
  assert public.supra_photo_sweep()->>'expired' = '1', 'no add-on: gone after';
end $$;
reset role;

-- D. Taking names in order, and taking them off once removed
set role service_role;
do $$ declare a text[]; begin
  a := public.photo_purge_take(3);
  assert cardinality(a) = 3, 'three: ' || a::text;
  assert public.photo_purge_done(a) = 3, 'three done';
  assert public.photo_purge_done(a) = 0, 'again: nothing';
  assert cardinality(public.photo_purge_take(1000)) = 9, 'the rest';
  assert not (public.photo_purge_take(1000) && a), 'done names stay off';
  raise notice 'ok D take and done';
end $$;
reset role;

-- E. A wedding deleted forever (trash or account) lists its photos' files too
delete from public.photo_purge;
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state)
values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'e/a.jpg', 'e/a-t.jpg', 'couple', 'couple', 1, 1, 'ready');
begin;
delete from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert (select array_agg(name order by name collate "C") from public.photo_purge) = array['e/a-t.jpg', 'e/a.jpg'], 'cascade listed';
  raise notice 'ok E deleted weddings';
end $$;
rollback;

-- clean up for later tests
delete from public.photos;
delete from public.photo_purge;
reset supra.now;
