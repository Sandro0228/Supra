-- Migration 022 (GP3a): guests choose the colours of their own character through their person link.
-- Fixture event aaaa…01 (owner 1111…, Standard since 018's launch grant): g09 თეონა ბერიძე, g10 ლევან გელაშვილი.
\set ON_ERROR_STOP on
update public.events set data = :'fixture'::jsonb, rsvp_open = true, deleted_at = null, starts_at = now() + interval '30 days'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members, extra_allowed, answer)
values ('aaaaaaaa-0000-0000-0000-000000000001', 'Look test', array['g01', 'g09'], 1,
        '{"members":{"g01":{"coming":true},"g09":{"coming":true}},"extras":[{"name":"Nika Beridze"}]}');
reset role;
create temp table lt (k text primary key, v text);
grant select, insert, update on lt to anon, authenticated;
insert into lt select 'hh', token from public.invites where name = 'Look test';
insert into lt select 'id', id::text from public.invites where name = 'Look test';
set role anon;
do $$ declare hh text := (select v from lt where k = 'hh'); a jsonb; b jsonb; begin
  a := public.person_link(hh, 'g09');
  b := public.person_link(hh, null, 'Nika Beridze');
  insert into lt values ('g09', a->>'token'), ('nika', b->>'token');
  assert (select count(*) from lt where v is not null) = 4, 'fixture links: ' || coalesce(hh, 'no household') || ' ' || a::text || ' ' || b::text;
end $$;

-- A. A member chooses palette colours; their drawing shows them until the planner applies them
do $$ declare j jsonb; tok text := (select v from lt where k = 'g09'); begin
  assert (public.rsvp_get(tok)->'person'->>'colors')::boolean, 'colours open on Standard';
  -- g09 wears a tuxedo in the fixture: drawn without a clothes colour, so only hair and beard change
  j := public.look_set(tok, '{"hairColor":"#b4472c","outfitColor":"#3D7EA6"}');
  assert j->>'status' = 'ok' and j->'look' = '{"hairColor":"#B4472C"}'::jsonb, 'set: ' || j::text;
  j := public.rsvp_get(tok)->'invite'->'members'->0->'look';
  assert j->>'hairColor' = '#B4472C' and j ? 'skin', 'drawn with the new colours: ' || j::text;
  j := public.rsvp_get((select v from lt where k = 'hh'))->'invite'->'members';
  assert j->1->'look'->>'hairColor' = '#B4472C', 'the household sees it too: ' || j::text;
  raise notice 'ok A a member chooses palette colours and is drawn with them';
end $$;

-- B. Only hair, beard and clothes colours from the palettes; an empty look takes the choice back
do $$ declare tok text := (select v from lt where k = 'g09'); begin
  begin perform public.look_set(tok, '{"skin":"#FDCB9F"}'); raise exception 'skin changed';
  exception when invalid_parameter_value then null; end;
  begin perform public.look_set(tok, '{"hairColor":"#123456"}'); raise exception 'colour outside the palette';
  exception when invalid_parameter_value then null; end;
  begin perform public.look_set(tok, '{"outfit":"gown"}'); raise exception 'outfit changed';
  exception when invalid_parameter_value then null; end;
  begin perform public.look_set(tok, '"red"'); raise exception 'not an object';
  exception when invalid_parameter_value then null; end;
  assert public.look_set(tok, '{"beardColor":"#9B9792"}')->>'status' = 'ok', 'beard colour';
  assert public.look_set(tok, '{}')->'look' = '{}'::jsonb, 'empty look';
  raise notice 'ok B only palette colours; an empty look takes the choice back';
end $$;
reset role;
do $$ begin
  assert not exists (select 1 from public.guest_looks where gid = 'g09'), 'empty look deleted the choice';
end $$;

-- C. Household links, unknown links and plus-ones not yet in the plan can't choose
set role anon;
do $$ begin
  assert public.look_set((select v from lt where k = 'hh'), '{"hairColor":"#1E1916"}')->>'status' = 'unavailable', 'household link';
  assert public.look_set('nope', '{"hairColor":"#1E1916"}')->>'status' = 'unavailable', 'unknown';
  assert public.look_set((select v from lt where k = 'nika'), '{"hairColor":"#1E1916"}')->>'status' = 'later', 'plus-one not in the plan';
  assert not (public.rsvp_get((select v from lt where k = 'nika'))->'person'->>'colors')::boolean, 'plus-one: no colours yet';
end $$;
reset role;
update public.events set data = jsonb_set(data, '{rsvpExtra}',
    jsonb_build_object('g10', jsonb_build_object('inv', (select v from lt where k = 'id'), 'name', 'Nika Beridze')))
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ begin
  assert public.look_set((select v from lt where k = 'nika'), '{"outfitColor":"#9c3f3a"}')->'look' = '{"outfitColor":"#9C3F3A"}'::jsonb,
    'plus-one in the plan (a sweater takes a clothes colour)';
  raise notice 'ok C only person links of guests in the plan choose colours';
end $$;
reset role;

-- D. The couple can turn it off; never for the couple
update public.events set data = jsonb_set(data, '{event,looksOff}', 'true') where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ begin
  assert public.look_set((select v from lt where k = 'g09'), '{"hairColor":"#1E1916"}')->>'status' = 'off', 'turned off';
  assert not (public.rsvp_get((select v from lt where k = 'g09'))->'person'->>'colors')::boolean, 'colors false when off';
end $$;
reset role;
update public.events set data = jsonb_set(jsonb_set(data, '{event,looksOff}', 'false'), '{guests,g09,host}', '"bride"')
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ begin
  assert public.look_set((select v from lt where k = 'g09'), '{"hairColor":"#1E1916"}')->>'status' = 'off', 'never the couple';
  raise notice 'ok D the couple can turn colours off; never for the couple';
end $$;
reset role;
update public.events set data = data #- '{guests,g09,host}' where id = 'aaaaaaaa-0000-0000-0000-000000000001';

-- E. 30 changes an hour
set role anon;
do $$ declare n int := 0; tok text := (select v from lt where k = 'g09'); s text; begin
  for n in 1..31 loop
    s := public.look_set(tok, jsonb_build_object('hairColor', case when n % 2 = 0 then '#1E1916' else '#3A2618' end))->>'status';
  end loop;
  assert s = 'rate_limited', 'the 31st change in an hour: ' || s;
  raise notice 'ok E at most 30 changes an hour';
end $$;
reset role;

-- F. Only the couple read choices and mark them applied; once applied the plan's look is drawn again
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;
do $$ begin
  assert (select count(*) from public.guest_looks where event_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0, 'another couple reads looks';
end $$;
reset role;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
do $$ begin
  assert (select count(*) from public.guest_looks where event_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 2, 'owner reads both';
  begin update public.guest_looks set look = '{"hairColor":"#1E1916"}' where gid = 'g09'; raise exception 'owner rewrote a choice';
  exception when insufficient_privilege then null; end;
  begin insert into public.guest_looks (event_id, gid) values ('aaaaaaaa-0000-0000-0000-000000000001', 'g01'); raise exception 'owner inserted';
  exception when insufficient_privilege then null; end;
end $$;
update public.guest_looks set applied_at = now() where gid = 'g09';
reset role;
set role anon;
do $$ begin
  begin perform 1 from public.guest_looks; raise exception 'anon read looks';
  exception when insufficient_privilege then null; end;
  raise notice 'ok F only the couple read and mark choices';
end $$;
reset role;
do $$ begin
  assert (select data->'guests'->'g09'->'look'->>'hairColor' from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001')
       = (public.rsvp_get((select v from lt where k = 'g09'))->'invite'->'members'->0->'look'->>'hairColor'), 'applied: drawn from the plan';
end $$;
update public.events set data = :'fixture'::jsonb where id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from public.invites where name = 'Look test';
delete from public.guest_looks where event_id = 'aaaaaaaa-0000-0000-0000-000000000001';
