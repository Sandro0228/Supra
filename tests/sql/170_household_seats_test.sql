-- Migration 020 (GP1): rsvp_get returns the household's seats once the couple say seating is ready.
-- Fixture event aaaa…01 (owner 1111…): Head table g01–g04, Table 1 g05–g12, g06 has SECRET_* fields.
\set ON_ERROR_STOP on
update public.events set data = :'fixture'::jsonb, show_tablemates = false, rsvp_open = true, deleted_at = null
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Seats test', array['g01', 'g09']);
insert into public.invites (event_id, name, members) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Other house', array['g02']);
reset role;
create temp table st (k text primary key, v text);
grant select on st to anon, authenticated;
insert into st select 'tok', token from public.invites where name = 'Seats test';
insert into st select 'id', id::text from public.invites where name = 'Seats test';
insert into st select 'other', id::text from public.invites where name = 'Other house';

-- A. Until the couple say seating is ready, nothing about seats is sent
set role anon;
do $$ declare j jsonb; begin
  j := public.rsvp_get((select v from st where k = 'tok'));
  assert j->>'status' = 'ok' and not j ? 'seats', 'seats before ready: ' || j::text;
  raise notice 'ok A no seats until seating is ready';
end $$;
reset role;

-- B. Ready: each seated member, in the invitation's order, with table and seat; nothing else
update public.events set data = jsonb_set(data, '{event,seatsReady}', 'true') where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare j jsonb; s jsonb; begin
  j := public.rsvp_get((select v from st where k = 'tok'));
  s := j->'seats';
  assert jsonb_array_length(s) = 2, 'two seats: ' || coalesce(s::text, 'null');
  assert s->0->>'id' = 'g01' and s->0->>'tableName' = 'Head table' and (s->0->>'table')::int = 0 and (s->0->>'seat')::int = 1, 'g01: ' || s::text;
  assert s->1->>'id' = 'g09' and s->1->>'name' = 'თეონა ბერიძე' and s->1->>'tableName' = 'Table 1' and (s->1->>'seat')::int = 5, 'g09: ' || s::text;
  assert (select array_agg(k order by k) from jsonb_object_keys(s->1) k) = array['id','name','seat','table','tableName'], 'fields: ' || s::text;
  assert j::text not like '%SECRET%' and j::text not like '%მარიამ%', 'other guests leaked';
  raise notice 'ok B seated members with table and seat, nothing about other guests';
end $$;
reset role;

-- C. Plus-ones the couple already added (rsvpExtra) are included; another household's are not
update public.events set data = jsonb_set(data, '{rsvpExtra}', jsonb_build_object(
    'g10', jsonb_build_object('inv', (select v from st where k = 'id'), 'name', 'Levan'),
    'g11', jsonb_build_object('inv', (select v from st where k = 'other'), 'name', 'Sopo')))
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare s jsonb; begin
  s := public.rsvp_get((select v from st where k = 'tok'))->'seats';
  assert jsonb_array_length(s) = 3 and s->2->>'id' = 'g10' and (s->2->>'seat')::int = 6, 'plus-one: ' || s::text;
  assert s::text not like '%g11%', 'another household''s plus-one';
  raise notice 'ok C plus-ones already in the plan get their seat';
end $$;
reset role;

-- D. Tablemates only when the couple show them on the guest page, never this household's own people
update public.events set show_tablemates = true where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare s jsonb; m text; begin
  s := public.rsvp_get((select v from st where k = 'tok'))->'seats';
  m := (s->1->'mates')::text;
  assert jsonb_array_length(s->1->'mates') = 6, 'six others at Table 1: ' || m;
  assert m like '%მარიამ ჯაფარიძე%' and m not like '%თეონა%' and m not like '%ლევან%', 'mates: ' || m;
  assert jsonb_array_length(s->0->'mates') = 3, 'three others at the head table';
  raise notice 'ok D tablemates follow show_tablemates';
end $$;
reset role;

-- E. Seated by table: no seat numbers. F. Members without a seat are left out.
update public.events set show_tablemates = false,
       data = jsonb_set(jsonb_set(data, '{event,seatMode}', '"table"'), '{tables,1,seats,4}', 'null')
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare s jsonb; begin
  s := public.rsvp_get((select v from st where k = 'tok'))->'seats';
  assert jsonb_array_length(s) = 2 and s->0->>'id' = 'g01' and s->1->>'id' = 'g10', 'unseated g09 left out: ' || s::text;
  assert not s->0 ? 'seat' and not s->0 ? 'mates', 'no seat numbers by table: ' || s::text;
  raise notice 'ok E seated by table: no seat numbers; F members without a seat are left out';
end $$;
reset role;

-- G. Odd plans don't break the page; the helper isn't callable from the API
update public.events set data = jsonb_set(jsonb_set(data, '{tables}', '[null, 3, {"name": "X", "seats": "nope"}]'), '{rsvpExtra}', '[1]')
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ begin
  assert public.rsvp_get((select v from st where k = 'tok'))->'seats' = '[]'::jsonb, 'odd plan';
  begin perform public.supra_household_seats('{}', '{}', false); raise exception 'anon called the helper';
  exception when insufficient_privilege then null; end;
  raise notice 'ok G odd plans give no seats; the helper is private';
end $$;
reset role;
update public.events set data = :'fixture'::jsonb, show_tablemates = false where id = 'aaaaaaaa-0000-0000-0000-000000000001';
delete from public.invites where name in ('Seats test', 'Other house');
