-- Migration 015: the day timetable on invitation links. Guests see a cleaned copy of the plan's parts; when the couple
-- decide who goes where, each household sees only its own parts.
\set ON_ERROR_STOP on
create temp table tt (k text primary key, v text);
grant select, insert, update on tt to anon, authenticated;
create temp table tt_plan as
  select jsonb_build_object(
           'event', jsonb_build_object('name', 'Ana & Luka', 'date', '2027-09-18',
             'parts', jsonb_build_array(
               jsonb_build_object('id', 'p1', 'name', 'Civil registration', 'time', '13:00', 'place', 'Palace of Rituals',
                                  'map', 'https://maps.example/rituals', 'note', 'SECRET_NOTE'),
               jsonb_build_object('id', 'p2', 'name', '  Church ceremony  ', 'time', '25:99', 'place', '',
                                  'map', 'javascript:alert(1)'),
               jsonb_build_object('id', 'p3', 'name', '', 'time', '19:00', 'place', 'Restaurant Iveria', 'map', 'http://plain.example'),
               jsonb_build_object('id', 'p4', 'name', '   ', 'place', ' '),                       -- empty: left out
               jsonb_build_object('name', 'No id', 'place', 'Somewhere'),                          -- no id: left out
               '"not an object"'::jsonb,
               jsonb_build_object('id', 'p5', 'name', 'Photos'),
               jsonb_build_object('id', 'p6', 'name', 'Dinner'),
               jsonb_build_object('id', 'p7', 'name', repeat('x', 100), 'place', repeat('y', 300)),
               jsonb_build_object('id', 'p8', 'name', 'Seventh: past the limit of six'))),
           'guests', jsonb_build_object('a1', jsonb_build_object('name', 'Ana Beridze', 'meal', 'SECRET_MEAL'),
                                        'a2', jsonb_build_object('name', 'Luka Beridze'))) as d;
grant select on tt_plan to anon, authenticated;

-- A. supra_parts cleans the timetable: known fields only, https map links, real times, limits.
do $$ declare j jsonb := public.supra_parts((select d from tt_plan), null); s text := j::text; begin
  assert jsonb_array_length(j) = 6, 'parts: ' || s;                       -- p1 p2 p3 p5 p6 p7; p8 is the 7th
  assert j->0 = '{"id": "p1", "name": "Civil registration", "time": "13:00", "place": "Palace of Rituals", "map": "https://maps.example/rituals"}'::jsonb, 'p1: ' || (j->0)::text;
  assert j->1 = '{"id": "p2", "name": "Church ceremony"}'::jsonb, 'p2 (bad time and map dropped): ' || (j->1)::text;
  assert j->2 = '{"id": "p3", "time": "19:00", "place": "Restaurant Iveria"}'::jsonb, 'p3 (http map dropped): ' || (j->2)::text;
  assert char_length(j->5->>'name') = 60 and char_length(j->5->>'place') = 200, 'long text not cut';
  assert s not like '%SECRET%' and s not like '%javascript%' and s not like '%No id%' and s not like '%Seventh%', 'leak: ' || s;
  assert public.supra_parts((select d from tt_plan), array['p3', 'p1']) = jsonb_build_array(j->0, j->2), 'filter by invited parts';
  assert public.supra_parts((select d from tt_plan), '{}') = '[]'::jsonb, 'invited to none';
  assert public.supra_parts('{}', null) = '[]'::jsonb and public.supra_parts('{"event": {"parts": "x"}}', null) = '[]'::jsonb, 'no timetable';
  raise notice 'ok A guests get a cleaned copy of the timetable';
end $$;

-- B. The owner sets which parts a household is invited to; the column is checked.
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.events (id, name, slug, data) values ('15151515-0000-0000-0000-000000000001', 'Ana & Luka', 'tt', (select d from tt_plan));
insert into public.invites (event_id, name, members) values ('15151515-0000-0000-0000-000000000001', 'Beridze family', array['a1', 'a2']);
insert into public.invites (event_id, name, members, parts) values ('15151515-0000-0000-0000-000000000001', 'Friends', array['a2'], array['p3']);
insert into tt select 'all', token from public.invites where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Beridze family';
insert into tt select 'some', token from public.invites where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends';
do $$ begin
  begin
    update public.invites set parts = array['1','2','3','4','5','6','7'] where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends';
    raise exception 'seven parts accepted';
  exception when check_violation then null; end;
  begin
    update public.invites set parts = array[repeat('z', 241)] where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends';
    raise exception 'long part ids accepted';
  exception when check_violation then null; end;
  raise notice 'ok B invites.parts is limited';
end $$;
reset role;

-- C. Guests choose (the default): every household sees every part.
set role anon;
do $$ declare j jsonb; begin
  j := public.rsvp_get((select v from tt where k = 'some'));
  assert j->>'status' = 'ok', j::text;
  assert j->'event'->>'partsWho' = 'guests', 'default is guests: ' || (j->'event')::text;
  assert jsonb_array_length(j->'event'->'parts') = 6, 'all parts: ' || (j->'event'->'parts')::text;
  assert j::text not like '%SECRET%', 'plan fields leaked';
  raise notice 'ok C when guests choose, everyone sees the whole day';
end $$;
reset role;

-- D. The couple choose: each household sees its own parts (all while none were picked for it).
update public.events set data = jsonb_set(data, '{event,partsWho}', '"couple"') where id = '15151515-0000-0000-0000-000000000001';
set role anon;
do $$ declare j jsonb; begin
  j := public.rsvp_get((select v from tt where k = 'some'));
  assert j->'event'->>'partsWho' = 'couple', (j->'event')::text;
  assert j->'event'->'parts' = '[{"id": "p3", "time": "19:00", "place": "Restaurant Iveria"}]'::jsonb, 'own parts: ' || (j->'event'->'parts')::text;
  j := public.rsvp_get((select v from tt where k = 'all'));
  assert jsonb_array_length(j->'event'->'parts') = 6, 'not picked yet = every part';
  -- answering returns the same view
  j := public.rsvp_answer((select v from tt where k = 'some'), '{"members": {"a2": {"coming": true}}}');
  assert j->>'status' = 'ok' and jsonb_array_length(j->'event'->'parts') = 1, 'answer view: ' || j::text;
  raise notice 'ok D when the couple choose, each household sees its own parts';
end $$;
reset role;

-- E. Anyone else can't read or change invites.parts (owner-only RLS as before).
set role anon;
do $$ begin
  begin perform 1 from public.invites; raise exception 'anon reads invites'; exception when insufficient_privilege then null; end;
  begin update public.invites set parts = null; raise exception 'anon changes invites'; exception when insufficient_privilege then null; end;
  raise notice 'ok E guests cannot read or change invites';
end $$;
reset role;
do $$ begin
  assert (select parts from public.invites where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends') = array['p3'], 'anon changed parts';
end $$;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;
do $$ begin
  update public.invites set parts = '{}' where event_id = '15151515-0000-0000-0000-000000000001';
  assert (select count(*) from public.invites where event_id = '15151515-0000-0000-0000-000000000001') = 0, 'another user reads invites';
end $$;
reset role;
do $$ begin
  assert (select parts from public.invites where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends') = array['p3'], 'another user changed parts';
  raise notice 'ok F only the owner can change which parts a household is invited to';
end $$;
