-- Migration 027 (X1c): page_look, the card's design on the guests' pages when the wedding owns its pack.
\set ON_ERROR_STOP on
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, deleted_at = null, share_status = 'published', share_expires_at = null
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Look test', array['g01', 'g03']);
reset role;
create temp table lk_ (k text primary key, v text);
grant select, insert on lk_ to anon, authenticated;
insert into lk_ select 'hh', token from public.invites where name = 'Look test';
insert into lk_ select 'slug', slug from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
insert into lk_ values ('g03', public.person_link((select v from lk_ where k = 'hh'), 'g03')->>'token');
reset role;

-- a helper to set the plan's choice as the owner would
create or replace function pg_temp.look(p_on boolean, p_design text) returns void language sql as $$
  select set_config('supra.owner_fn', 'on', false);
  update public.events set data = jsonb_set(jsonb_set(data, '{event,card}', jsonb_build_object('design', p_design)),
                                            '{event,pageLook}', to_jsonb(p_on))
   where id = 'aaaaaaaa-0000-0000-0000-000000000001';
  select set_config('supra.owner_fn', '', false);
$$;

-- A. Nothing chosen; a pack design chosen but the pack not bought: no look, never a lock
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) is null, 'nothing chosen';
  assert public.page_look('nope-nope-nope') is null, 'unknown link';
end $$;
reset role;
select pg_temp.look(true, 'vineyard');
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) is null, 'pack not bought';
  raise notice 'ok A no look without the pack';
end $$;
reset role;

-- B. The Saperavi pack: every kind of guest link gets the design; a Kartuli design stays off
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'design_pack', 'grant', 'look-test-1', 19, null, 'saperavi') is not null as granted;
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) = 'vineyard', 'household';
  assert public.page_look((select v from lk_ where k = 'g03')) = 'vineyard', 'person link';
  assert public.page_look((select v from lk_ where k = 'slug')) = 'vineyard', 'guest page';
end $$;
reset role;
select pg_temp.look(true, 'vine');
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) is null, 'kartuli not bought';
  raise notice 'ok B the bought pack only';
end $$;
reset role;

-- C. Pro has every pack; designs outside packs and the switch turned off give nothing
select public.supra_grant('aaaaaaaa-0000-0000-0000-000000000001', 'pro_event', 'grant', 'look-test-2', 99) is not null as granted;
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) = 'vine', 'pro: every pack';
end $$;
reset role;
select pg_temp.look(true, 'garden');
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) is null, 'not a pack design';
end $$;
reset role;
select pg_temp.look(false, 'vine');
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) is null, 'switch off';
  raise notice 'ok C pro, other designs, switch off';
end $$;
reset role;

-- D. A turned-off link, a draft guest page or a trashed wedding: nothing
select pg_temp.look(true, 'vine');
update public.guest_links set revoked = true where gid = 'g03';
select set_config('supra.owner_fn', 'on', false);
update public.events set share_status = 'draft' where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'g03')) is null, 'link off';
  assert public.page_look((select v from lk_ where k = 'slug')) is null, 'draft guest page';
  assert public.page_look((select v from lk_ where k = 'hh')) = 'vine', 'the invitation still works';
end $$;
reset role;
set role authenticated;
select public.trash_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.page_look((select v from lk_ where k = 'hh')) is null, 'trashed';
  raise notice 'ok D unavailable links';
end $$;
reset role;
set role authenticated;
select public.restore_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;

-- clean up for later tests
delete from public.guest_links where gid = 'g03';
delete from public.invites where name = 'Look test';
delete from public.entitlements where event_id = 'aaaaaaaa-0000-0000-0000-000000000001' and payment_ref like 'look-test-%';
select set_config('supra.owner_fn', 'on', false);
update public.events set data = :'fixture'::jsonb, share_status = 'published'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select set_config('supra.owner_fn', '', false);
