-- Migration 028 (X2c): page_intro, the animated invitation on invitation links when the wedding has Pro.
\set ON_ERROR_STOP on
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, deleted_at = null, share_status = 'published', share_expires_at = null
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Intro test', array['g01', 'g03']);
reset role;
create temp table it_ (k text primary key, v text);
grant select, insert on it_ to anon, authenticated;
insert into it_ select 'hh', token from public.invites where name = 'Intro test';
insert into it_ select 'slug', slug from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'standard', 'grant', 'intro-test-1', 79) is not null as granted;
set role anon;
insert into it_ values ('g03', public.person_link((select v from it_ where k = 'hh'), 'g03')->>'token');
reset role;

-- A. Standard: no opening, never a lock; unknown links neither
set role anon;
do $$ begin
  assert public.page_intro((select v from it_ where k = 'hh')) is null, 'standard';
  assert public.page_intro('nope-nope-nope') is null, 'unknown link';
  raise notice 'ok A not below Pro';
end $$;
reset role;

-- B. Pro: household and person links play it; the find-my-seat page doesn't
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'pro_event', 'grant', 'intro-test-2', 99) is not null as granted;
set role anon;
do $$ begin
  assert public.page_intro((select v from it_ where k = 'hh')) = 'dawn', 'household';
  assert public.page_intro((select v from it_ where k = 'g03')) = 'dawn', 'person link';
  assert public.page_intro((select v from it_ where k = 'slug')) is null, 'not on the find-my-seat page';
  raise notice 'ok B pro';
end $$;
reset role;

-- C. The couple turn it off
select set_config('supra.owner_fn', 'on', false);
update public.events set data = jsonb_set(data, '{event,introOff}', 'true') where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set role anon;
do $$ begin
  assert public.page_intro((select v from it_ where k = 'hh')) is null, 'turned off';
  raise notice 'ok C switch';
end $$;
reset role;
select set_config('supra.owner_fn', 'on', false);
update public.events set data = data #- '{event,introOff}' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);

-- D. A turned-off person link, a turned-off invitation, a trashed wedding: nothing
update public.guest_links set revoked = true where gid = 'g03';
set role anon;
do $$ begin
  assert public.page_intro((select v from it_ where k = 'g03')) is null, 'link off';
  assert public.page_intro((select v from it_ where k = 'hh')) = 'dawn', 'the household still plays it';
end $$;
reset role;
update public.invites set revoked = true where name = 'Intro test';
set role anon;
do $$ begin
  assert public.page_intro((select v from it_ where k = 'hh')) is null, 'invitation off';
end $$;
reset role;
update public.invites set revoked = false where name = 'Intro test';
set role authenticated;
select public.trash_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.page_intro((select v from it_ where k = 'hh')) is null, 'trashed';
  raise notice 'ok D unavailable links';
end $$;
reset role;
set role authenticated;
select public.restore_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;

-- clean up for later tests
delete from public.guest_links where gid = 'g03';
delete from public.invites where name = 'Intro test';
delete from public.entitlements where event_id = 'aaaaaaaa-0000-0000-0000-000000000001' and payment_ref like 'intro-test-%';
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, share_status = 'published'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
