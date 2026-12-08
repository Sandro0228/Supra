-- Migration 026 (PH4a): the couple share their album with guests (album_info, album_page). Fixture event aaaa…01.
\set ON_ERROR_STOP on
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, deleted_at = null, event_date = '2027-06-12',
       share_status = 'published', share_expires_at = null
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Album test', array['g01', 'g03']);
reset role;
create temp table at_ (k text primary key, v text);
grant select, insert on at_ to anon, authenticated, service_role;
insert into at_ select 'hh', token from public.invites where name = 'Album test';
insert into at_ select 'slug', slug from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
insert into at_ values ('g03', public.person_link((select v from at_ where k = 'hh'), 'g03')->>'token');
reset role;
set supra.now = '2027-06-13 12:00+04';

-- A. Unknown links; no photo wall; not shared: nothing for guests, never a lock
set role anon;
do $$ begin
  assert public.album_info('nope-nope-nope')->>'status' = 'unavailable', 'unknown';
  assert public.album_info((select v from at_ where k = 'hh')) = '{"status": "none"}'::jsonb, 'no add-on';
end $$;
reset role;
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'photos', 'grant', 'album-test-1', 69) is not null as granted;
set role anon;
do $$ begin
  assert public.album_info((select v from at_ where k = 'hh'))->>'status' = 'none', 'not shared yet';
  raise notice 'ok A unknown, no photo wall, not shared';
end $$;
reset role;

-- B. Shared: every kind of link sees the album, without hidden photos or unfinished and deleted ones
select set_config('supra.owner_fn', 'on', false);
update public.events set data = jsonb_set(data, '{event,albumShared}', 'true')
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
insert into public.photos (id, event_id, path, thumb, kind, who_key, bytes, thumb_bytes, state, hidden, created_at) values
  ('00000000-0000-0000-0000-0000000000a1', 'aaaaaaaa-0000-0000-0000-000000000001', 'al/1.jpg', 'al/1-t.jpg', 'guest', 'd:x', 1, 1, 'ready', false, '2027-06-12 10:00+04'),
  ('00000000-0000-0000-0000-0000000000a2', 'aaaaaaaa-0000-0000-0000-000000000001', 'al/2.jpg', 'al/2-t.jpg', 'guest', 'd:x', 1, 1, 'ready', false, '2027-06-12 11:00+04'),
  ('00000000-0000-0000-0000-0000000000a3', 'aaaaaaaa-0000-0000-0000-000000000001', 'al/3.jpg', 'al/3-t.jpg', 'guest', 'd:x', 1, 1, 'ready', false, '2027-06-12 12:00+04'),
  ('00000000-0000-0000-0000-0000000000a4', 'aaaaaaaa-0000-0000-0000-000000000001', 'al/4.jpg', 'al/4-t.jpg', 'guest', 'd:x', 1, 1, 'ready', true,  '2027-06-12 13:00+04'),
  ('00000000-0000-0000-0000-0000000000a5', 'aaaaaaaa-0000-0000-0000-000000000001', 'al/5.jpg', 'al/5-t.jpg', 'guest', 'd:x', 1, 1, 'pending', false, '2027-06-12 14:00+04'),
  ('00000000-0000-0000-0000-0000000000a6', 'aaaaaaaa-0000-0000-0000-000000000001', 'al/6.jpg', 'al/6-t.jpg', 'guest', 'd:x', 1, 1, 'deleted', false, '2027-06-12 15:00+04');
set role anon;
do $$ declare r jsonb; begin
  r := public.album_info((select v from at_ where k = 'hh'));
  assert r = '{"status": "ok", "count": 3, "until": "2027-07-12"}'::jsonb, 'household: ' || r;
  assert public.album_info((select v from at_ where k = 'g03'))->>'count' = '3', 'person link';
  assert public.album_info((select v from at_ where k = 'slug'))->>'count' = '3', 'published guest page, no device key';
  raise notice 'ok B shared, three photos guests can see';
end $$;
reset role;

-- C. album_page is only for the Edge Function (service role)
set role anon;
do $$ begin
  perform public.album_page((select v from at_ where k = 'hh'));
  raise exception 'anon called album_page';
exception when insufficient_privilege then raise notice 'ok C anon may not call album_page';
end $$;
reset role;
set role authenticated;
do $$ begin
  perform public.album_page((select v from at_ where k = 'hh'));
  raise exception 'authenticated called album_page';
exception when insufficient_privilege then null;
end $$;
reset role;

-- D. Pages, newest first, without who sent them
set role service_role;
do $$ declare r jsonb; p jsonb; begin
  r := public.album_page((select v from at_ where k = 'hh'));
  assert r->>'status' = 'ok' and not (r->>'more')::boolean, 'one page: ' || r;
  assert (select array_agg(x->>'path' order by i) from jsonb_array_elements(r->'photos') with ordinality t(x, i))
         = array['al/3.jpg', 'al/2.jpg', 'al/1.jpg'], 'newest first: ' || r;
  assert (r->'photos'->0) ?& array['id', 'at', 'path', 'thumb'] and not (r->'photos'->0) ? 'who_key'
         and not (r->'photos'->0) ? 'by_name', 'no names: ' || r;
  r := public.album_page((select v from at_ where k = 'hh'), null, null, 2);
  assert jsonb_array_length(r->'photos') = 2 and (r->>'more')::boolean, 'two and more: ' || r;
  p := r->'photos'->1;
  r := public.album_page((select v from at_ where k = 'hh'), (p->>'at')::timestamptz, (p->>'id')::uuid, 2);
  assert jsonb_array_length(r->'photos') = 1 and r->'photos'->0->>'path' = 'al/1.jpg' and not (r->>'more')::boolean,
         'next page: ' || r;
  raise notice 'ok D pages newest first';
end $$;
reset role;

-- E. Kept until 30 days after the wedding, or 90 days more for each "keep 3 more months"
set supra.now = '2027-07-12 23:00+04';
set role anon;
do $$ begin
  assert public.album_info((select v from at_ where k = 'hh'))->>'status' = 'ok', 'last day';
end $$;
reset role;
set supra.now = '2027-07-13 00:30+04';
set role anon;
do $$ begin
  assert public.album_info((select v from at_ where k = 'hh'))->>'status' = 'none', 'past the keeping date';
end $$;
reset role;
set role service_role;
do $$ begin
  assert public.album_page((select v from at_ where k = 'hh'))->>'status' = 'none', 'no page either';
end $$;
reset role;
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'photos_extend', 'grant', 'album-test-2', 19) is not null as granted;
set role anon;
do $$ declare r jsonb; begin
  r := public.album_info((select v from at_ where k = 'hh'));
  assert r->>'status' = 'ok' and r->>'until' = '2027-10-10', 'kept 3 more months: ' || r;
  raise notice 'ok E the keeping date';
end $$;
reset role;

-- F. At most 3,000 pages an hour per wedding
set supra.now = '2027-07-14 12:00+04';
insert into public.album_hits (event_id, hour, n)
values ('aaaaaaaa-0000-0000-0000-000000000001', date_trunc('hour', '2027-07-14 12:00+04'::timestamptz), 3000);
insert into public.album_hits (event_id, hour, n)
values ('aaaaaaaa-0000-0000-0000-000000000001', '2027-07-01 12:00+04', 5);
set role service_role;
do $$ begin
  assert public.album_page((select v from at_ where k = 'hh'))->>'status' = 'rate_limited', 'rate limited';
end $$;
reset role;
set supra.now = '2027-07-14 13:10+04';
set role service_role;
do $$ begin
  assert public.album_page((select v from at_ where k = 'hh'))->>'status' = 'ok', 'a new hour';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.album_hits where hour < '2027-07-13 13:00+04'), 'old counts dropped';
  raise notice 'ok F rate limit';
end $$;

-- G. A turned-off link, a draft guest page or a trashed wedding: unavailable
update public.guest_links set revoked = true where gid = 'g03';
select set_config('supra.owner_fn', 'on', false);
update public.events set share_status = 'draft' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set role anon;
do $$ begin
  assert public.album_info((select v from at_ where k = 'g03'))->>'status' = 'unavailable', 'link off';
  assert public.album_info((select v from at_ where k = 'slug'))->>'status' = 'unavailable', 'draft guest page';
end $$;
reset role;
set role authenticated;
select public.trash_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.album_info((select v from at_ where k = 'hh'))->>'status' = 'unavailable', 'trashed';
  raise notice 'ok G unavailable links';
end $$;
reset role;
set role authenticated;
select public.restore_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;

-- clean up for later tests
delete from public.album_hits;
delete from public.photos;
delete from public.photo_purge;
delete from public.guest_links where gid = 'g03';
delete from public.invites where name = 'Album test';
delete from public.entitlements where event_id = 'aaaaaaaa-0000-0000-0000-000000000001' and kind like 'photos%';
select set_config('supra.owner_fn', 'on', false);
update public.events set data = data #- '{event,albumShared}', share_status = 'published'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
reset supra.now;
