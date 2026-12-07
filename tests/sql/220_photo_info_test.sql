-- Migration 025 (PH2a): photo_info tells guest pages whether to show the camera. Fixture event aaaa…01.
\set ON_ERROR_STOP on
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, deleted_at = null, event_date = '2027-06-12',
       share_status = 'published', share_expires_at = null
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Info test', array['g01', 'g03']);
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Info other', array['g02']);
reset role;
create temp table it (k text primary key, v text);
grant select, insert on it to anon, authenticated;
insert into it select 'hh', token from public.invites where name = 'Info test';
insert into it select 'hh2', token from public.invites where name = 'Info other';
set role anon;
insert into it values ('g03', public.person_link((select v from it where k = 'hh'), 'g03')->>'token');
reset role;
set supra.now = '2027-06-12 12:00+04';

-- A. Unknown links; no photo wall (or no date) is just 'none'
set role anon;
do $$ begin
  assert public.photo_info('nope-nope-nope')->>'status' = 'unavailable', 'unknown';
  assert public.photo_info((select v from it where k = 'hh')) = '{"status": "none"}'::jsonb, 'no add-on';
  raise notice 'ok A unknown links and no photo wall';
end $$;
reset role;
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'photos', 'grant', 'info-test-1', 69) is not null as granted;
select set_config('supra.owner_fn', 'on', false);
update public.events set event_date = null where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ begin
  assert public.photo_info((select v from it where k = 'hh'))->>'status' = 'none', 'no date';
end $$;
reset role;
update public.events set event_date = '2027-06-12' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);

-- B. Soon, open, closed: 08:00 on the day until 03:00 the next night, Tbilisi
set role anon;
do $$ declare hh text := (select v from it where k = 'hh'); j jsonb; begin
  perform set_config('supra.now', '2027-06-12 07:59+04', false);
  j := public.photo_info(hh);
  assert j->>'status' = 'soon' and (j->>'opens')::timestamptz = '2027-06-12 08:00+04'
     and (j->>'closes')::timestamptz = '2027-06-13 03:00+04', 'soon: ' || j::text;
  assert not j ? 'limit', 'no counts before the day';
  perform set_config('supra.now', '2027-06-12 08:00+04', false);
  j := public.photo_info(hh);
  assert j = jsonb_build_object('status', 'open', 'opens', j->'opens', 'closes', j->'closes', 'sent', 0, 'limit', 200,
                                'left', 200, 'full', false), 'open: ' || j::text;
  perform set_config('supra.now', '2027-06-13 03:00+04', false);
  assert public.photo_info(hh)->>'status' = 'closed', 'closed from 03:00';
  perform set_config('supra.now', '2027-06-12 12:00+04', false);
  raise notice 'ok B soon, open, closed';
end $$;
reset role;

-- C. Counts: sent = ready photos; left also takes uploads under way; each guest their own; photoPer
update public.events set data = jsonb_set(data, '{event,photoPer}', '3') where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare hh text := (select v from it where k = 'hh'); j jsonb; begin
  j := public.photo_begin(hh, 1000, 100, 'image/jpeg');
  insert into storage.objects (bucket_id, name, metadata) values ('photos', j->>'path', '{"size":900}'), ('photos', j->>'thumb', '{"size":90}');
  assert public.photo_done(hh, (j->>'id')::uuid)->>'status' = 'ok', 'done';
  perform public.photo_begin(hh, 1000, 100, 'image/jpeg');
  j := public.photo_info(hh);
  assert (j->>'sent')::int = 1 and (j->>'limit')::int = 3 and (j->>'left')::int = 1, 'household: ' || j::text;
  j := public.photo_info((select v from it where k = 'g03'));
  assert (j->>'sent')::int = 0 and (j->>'left')::int = 3, 'a person link is their own share: ' || j::text;
  assert (public.photo_info((select v from it where k = 'hh2'))->>'left')::int = 3, 'another household';
  raise notice 'ok C what a guest has sent and has left';
end $$;
reset role;
update public.photos set created_at = now() - interval '3 hours' where state = 'pending';
set role anon;
do $$ begin
  assert (public.photo_info((select v from it where k = 'hh'))->>'left')::int = 2, 'stale uploads free the share';
end $$;
reset role;

-- D. The public guest page needs the phone's device key
set role anon;
do $$ declare j jsonb; begin
  assert public.photo_info('testslug01')->>'status' = 'unavailable', 'no device key';
  j := public.photo_info('testslug01', 'dev_0123456789abcdef');
  assert j->>'status' = 'open' and (j->>'sent')::int = 0, 'guest page: ' || j::text;
  raise notice 'ok D the guest page';
end $$;
reset role;

-- E. A full album says so
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state)
select gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'if/' || n, 'ift/' || n, 'guest', 'd:filler', 1, 1, 'ready'
  from generate_series(1, 2000) n;
set role anon;
do $$ begin
  assert (public.photo_info((select v from it where k = 'hh'))->>'full')::boolean, 'full';
  raise notice 'ok E a full album';
end $$;
reset role;

-- F. A trashed wedding or a turned-off link: unavailable
set role authenticated;
select public.trash_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.photo_info((select v from it where k = 'hh'))->>'status' = 'unavailable', 'trashed';
end $$;
reset role;
set role authenticated;
select public.restore_event('aaaaaaaa-0000-0000-0000-000000000001');
update public.guest_links set revoked = true where gid = 'g03';
reset role;
set role anon;
do $$ begin
  assert public.photo_info((select v from it where k = 'g03'))->>'status' = 'unavailable', 'link off';
  raise notice 'ok F trashed weddings and turned-off links';
end $$;
reset role;

-- clean up for later tests
delete from storage.objects where bucket_id = 'photos';
delete from public.photos;
delete from public.photo_purge;
delete from public.guest_links where gid = 'g03';
delete from public.invites where name in ('Info test', 'Info other');
delete from public.entitlements where event_id = 'aaaaaaaa-0000-0000-0000-000000000001' and kind like 'photos%';
update public.events set data = data #- '{event,photoPer}' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
reset supra.now;
