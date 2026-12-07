-- Migration 023 (PH1a): the photo wall. Fixture event aaaa…01 (owner 1111…, Standard since 018's launch grant).
\set ON_ERROR_STOP on
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, deleted_at = null, event_date = '2027-06-12',
       share_status = 'published', share_expires_at = null
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Photo test', array['g01', 'g09']);
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Other house', array['g02']);
reset role;
create temp table ft (k text primary key, v text);
grant select, insert, update on ft to anon, authenticated;
insert into ft select 'hh', token from public.invites where name = 'Photo test';
insert into ft select 'hh2', token from public.invites where name = 'Other house';
set role anon;
insert into ft values ('g09', public.person_link((select v from ft where k = 'hh'), 'g09')->>'token');
reset role;
set supra.now = '2027-06-12 12:00+04';

-- A. Only with the photo wall, only on the wedding day from 08:00 to 03:00 the next night (Tbilisi)
set role anon;
do $$ declare hh text := (select v from ft where k = 'hh'); begin
  assert public.photo_begin(hh, 400000, 20000, 'image/jpeg')->>'status' = 'locked', 'no add-on';
  assert public.photo_begin('nope-nope-nope', 400000, 20000, 'image/jpeg')->>'status' = 'unavailable', 'unknown token';
end $$;
reset role;
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'photos', 'grant', 'ph-test-1', 69) is not null as granted;
set role anon;
do $$ declare hh text := (select v from ft where k = 'hh'); j jsonb; begin
  perform set_config('supra.now', '2027-06-12 07:59+04', false);
  j := public.photo_begin(hh, 400000, 20000, 'image/jpeg');
  assert j->>'status' = 'closed' and (j->>'opens')::timestamptz = '2027-06-12 08:00+04', 'before 08:00: ' || j::text;
  perform set_config('supra.now', '2027-06-13 03:00+04', false);
  assert public.photo_begin(hh, 400000, 20000, 'image/jpeg')->>'status' = 'closed', 'from 03:00 the next night';
  perform set_config('supra.now', '2027-06-13 02:59+04', false);
  j := public.photo_begin(hh, 400000, 20000, 'image/jpeg');
  assert j->>'status' = 'ok' and j->>'path' like 'aaaaaaaa-0000-0000-0000-000000000001/%.jpg', 'late night: ' || j::text;
  assert j->>'thumb' = replace(j->>'path', '.jpg', '-t.jpg'), 'thumb next to the photo';
  perform set_config('supra.now', '2027-06-12 12:00+04', false);
  raise notice 'ok A the add-on and the wedding day''s window';
end $$;
reset role;
delete from public.photos;

-- B. Upload only into a slot; done only when both files arrived; the guest sees and deletes their own
set role anon;
do $$ declare hh text := (select v from ft where k = 'hh'); j jsonb; begin
  j := public.photo_begin(hh, 400000, 20000, 'image/jpeg');
  insert into ft values ('id', j->>'id'), ('path', j->>'path'), ('thumb', j->>'thumb');
  begin insert into storage.objects (bucket_id, name, metadata) values ('photos', 'aaaaaaaa-0000-0000-0000-000000000001/x.jpg', '{"size":1}');
    raise exception 'upload outside a slot';
  exception when insufficient_privilege then null; end;
  begin insert into storage.objects (bucket_id, name, metadata) values ('avatars', j->>'path', '{"size":1}');
    raise exception 'upload into another bucket';
  exception when insufficient_privilege or foreign_key_violation then null; end;
  insert into storage.objects (bucket_id, name, metadata) values ('photos', j->>'path', '{"size":398000}');
  assert public.photo_done(hh, (j->>'id')::uuid)->>'status' = 'missing', 'thumbnail not there yet';
  insert into storage.objects (bucket_id, name, metadata) values ('photos', j->>'thumb', '{"size":19000}');
  assert public.photo_done((select v from ft where k = 'hh2'), (j->>'id')::uuid)->>'status' = 'unavailable', 'another household';
  assert public.photo_done(hh, (j->>'id')::uuid)->>'status' = 'ok', 'done';
  begin insert into storage.objects (bucket_id, name, metadata) values ('photos', j->>'path' || '.again', '{"size":1}');
    raise exception 'a ready photo''s slot takes more files';
  exception when insufficient_privilege then null; end;
  assert jsonb_array_length(public.photo_mine(hh)->'photos') = 1, 'mine';
  assert jsonb_array_length(public.photo_mine((select v from ft where k = 'hh2'))->'photos') = 0, 'not theirs';
  raise notice 'ok B uploads go only into a slot; done when both files arrived';
end $$;
reset role;
select count(*) = 1 as ready from public.photos where state = 'ready' and bytes = 398000 and thumb_bytes = 19000 and by_name = 'Photo test';

-- C. JPEG or WebP, sizes; files larger than they said are refused when done
set role anon;
do $$ declare hh text := (select v from ft where k = 'hh'); j jsonb; begin
  begin perform public.photo_begin(hh, 400000, 20000, 'image/png'); raise exception 'png';
  exception when invalid_parameter_value then null; end;
  begin perform public.photo_begin(hh, 6000000, 20000, 'image/jpeg'); raise exception 'too large';
  exception when invalid_parameter_value then null; end;
  begin perform public.photo_begin(hh, 400000, 400000, 'image/jpeg'); raise exception 'thumb too large';
  exception when invalid_parameter_value then null; end;
  j := public.photo_begin(hh, 400000, 20000, 'image/webp');
  assert j->>'path' like '%.webp', 'webp';
  insert into storage.objects (bucket_id, name, metadata) values ('photos', j->>'path', '{"size":6000000}'), ('photos', j->>'thumb', '{"size":1000}');
  assert public.photo_done(hh, (j->>'id')::uuid)->>'status' = 'too_large', 'real size checked';
  raise notice 'ok C file types and sizes';
end $$;
reset role;

-- D. Each guest's share (200, or the couple's number), 60 an hour, and the album's room
update public.events set data = jsonb_set(data, '{event,photoPer}', '3') where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare g text := (select v from ft where k = 'g09'); j jsonb; begin
  assert public.photo_begin(g, 1000, 100, 'image/jpeg')->>'status' = 'ok';
  assert public.photo_begin(g, 1000, 100, 'image/jpeg')->>'status' = 'ok';
  assert public.photo_begin(g, 1000, 100, 'image/jpeg')->>'status' = 'ok';
  j := public.photo_begin(g, 1000, 100, 'image/jpeg');
  assert j->>'status' = 'limit' and (j->>'limit')::int = 3, 'per guest: ' || j::text;
  assert public.photo_begin((select v from ft where k = 'hh2'), 1000, 100, 'image/jpeg')->>'status' = 'ok', 'others still can';
  raise notice 'ok D1 each guest''s share';
end $$;
reset role;
-- uploads under way for more than two hours no longer count (and their slots close)
update public.photos set created_at = now() - interval '3 hours' where link_id is not null;
set role anon;
do $$ begin
  assert public.photo_begin((select v from ft where k = 'g09'), 1000, 100, 'image/jpeg')->>'status' = 'ok', 'stale slots free the share';
end $$;
reset role;
update public.events set data = jsonb_set(data, '{event,photoPer}', '500') where id = 'aaaaaaaa-0000-0000-0000-000000000001';
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state, created_at)
select gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'r/' || n, 'rt/' || n, 'household',
       'i:' || (select id from public.invites where name = 'Other house'), 1, 1, 'ready', now() - interval '10 minutes'
  from generate_series(1, 59) n;
set role anon;
do $$ declare j jsonb; begin
  j := public.photo_begin((select v from ft where k = 'hh2'), 1000, 100, 'image/jpeg');
  assert j->>'status' = 'rate_limited' and (j->>'retry_after')::int = 3600, '60 an hour: ' || j::text;
  raise notice 'ok D2 60 an hour';
end $$;
reset role;
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state, created_at)
select gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'f/' || n, 'ft/' || n, 'guest', 'd:filler' || (n % 40),
       1, 1, 'ready', now() - interval '1 day'
  from generate_series(1, 2000) n;
set role anon;
do $$ begin
  assert public.photo_begin((select v from ft where k = 'hh'), 1000, 100, 'image/jpeg')->>'status' = 'full', 'album full';
end $$;
reset role;
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'photos_more', 'grant', 'ph-test-2', 29, 2000) is not null as more_room;
set role anon;
do $$ begin
  assert public.photo_begin((select v from ft where k = 'hh'), 1000, 100, 'image/jpeg')->>'status' = 'ok', 'more room bought';
  raise notice 'ok D3 the album''s room';
end $$;
reset role;
delete from public.photos where path like 'f/%' or path like 'r/%';

-- E. The public guest page needs the phone's device key; a page that isn't published takes nothing
set role anon;
do $$ declare j jsonb; begin
  assert public.photo_begin('testslug01', 1000, 100, 'image/jpeg')->>'status' = 'unavailable', 'no device key';
  j := public.photo_begin('testslug01', 1000, 100, 'image/jpeg', 'dev_0123456789abcdef');
  assert j->>'status' = 'ok', 'guest page: ' || j::text;
  assert public.photo_done('testslug01', (j->>'id')::uuid, 'dev_other_0123456789')->>'status' = 'unavailable', 'another phone';
  assert public.photo_delete('testslug01', (j->>'id')::uuid, 'dev_0123456789abcdef')->>'status' = 'ok', 'own photo deleted';
end $$;
reset role;
select set_config('supra.owner_fn', 'on', false);
update public.events set share_status = 'draft' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set role anon;
do $$ begin
  assert public.photo_begin('testslug01', 1000, 100, 'image/jpeg', 'dev_0123456789abcdef')->>'status' = 'unavailable', 'unpublished';
  raise notice 'ok E the guest page and the phone''s key';
end $$;
reset role;

-- F. The couple: read their photos and files, hide, delete; upload any day until the album is deleted
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;
do $$ begin
  assert (select count(*) from public.photos) = 0, 'another couple sees photos';
  assert (select count(*) from storage.objects where bucket_id = 'photos') = 0, 'another couple reads files';
  begin perform public.photo_begin_couple('aaaaaaaa-0000-0000-0000-000000000001', 1000, 100, 'image/jpeg'); raise exception 'not theirs';
  exception when insufficient_privilege then null; end;
  assert public.photos_remove(array(select id from public.photos)) = 0, 'removed another couple''s photos';
end $$;
reset role;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
do $$ declare j jsonb; id uuid := (select v::uuid from ft where k = 'id'); begin
  assert (select count(*) from public.photos where id = (select v::uuid from ft where k = 'id')) = 1, 'owner reads';
  assert (select count(*) from storage.objects where bucket_id = 'photos'
           and name in ((select v from ft where k = 'path'), (select v from ft where k = 'thumb'))) = 2, 'owner reads files';
  update public.photos set hidden = true where id = (select v::uuid from ft where k = 'id');
  begin update public.photos set state = 'ready' where state = 'deleted'; raise exception 'state changed directly';
  exception when insufficient_privilege then null; end;
  begin delete from public.photos; raise exception 'rows deleted directly';
  exception when insufficient_privilege then null; end;
  begin insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes)
    values (gen_random_uuid(), 'aaaaaaaa-0000-0000-0000-000000000001', 'x', 'y', 'couple', 'couple', 1, 1); raise exception 'inserted';
  exception when insufficient_privilege then null; end;
  perform set_config('supra.now', '2027-07-01 12:00+04', false);
  j := public.photo_begin_couple('aaaaaaaa-0000-0000-0000-000000000001', 1000, 100, 'image/jpeg');
  assert j->>'status' = 'ok', 'couple after the day: ' || j::text;
  perform set_config('supra.now', '2027-07-13 12:00+04', false);
  assert public.photo_begin_couple('aaaaaaaa-0000-0000-0000-000000000001', 1000, 100, 'image/jpeg')->>'status' = 'closed',
    'after photosUntil (30 days)';
  perform set_config('supra.now', '2027-06-12 12:00+04', false);
  assert public.photos_remove(array[(select v::uuid from ft where k = 'id')]) = 1, 'deleted';
  assert (select count(*) from storage.objects where bucket_id = 'photos' and name = (select v from ft where k = 'path')) = 0,
    'files of a deleted photo are no longer readable';
  raise notice 'ok F the couple read, hide and delete; upload until the album goes';
end $$;
reset role;
select hidden from public.photos where id = (select v::uuid from ft where k = 'id');

-- G. A trashed wedding or a turned-off link takes nothing
set role authenticated;
select public.trash_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.photo_begin((select v from ft where k = 'hh'), 1000, 100, 'image/jpeg')->>'status' = 'unavailable', 'trashed';
  assert public.photo_mine((select v from ft where k = 'hh'))->>'status' = 'unavailable', 'trashed: mine';
end $$;
reset role;
set role authenticated;
select public.restore_event('aaaaaaaa-0000-0000-0000-000000000001');
update public.guest_links set revoked = true where gid = 'g09';
reset role;
set role anon;
do $$ begin
  assert public.photo_begin((select v from ft where k = 'g09'), 1000, 100, 'image/jpeg')->>'status' = 'unavailable', 'link off';
  raise notice 'ok G trashed weddings and turned-off links take nothing';
end $$;
reset role;

-- clean up for later tests
delete from storage.objects where bucket_id = 'photos';
delete from public.photos;
delete from public.invites where name in ('Photo test', 'Other house');
delete from public.entitlements where event_id = 'aaaaaaaa-0000-0000-0000-000000000001' and kind like 'photos%';
reset supra.now;
