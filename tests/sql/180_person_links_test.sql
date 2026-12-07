-- Migration 021 (GP2a): a link for each person of a household. Fixture event aaaa…01 (owner 1111…, Standard since 018's
-- launch grant): Head table g01–g04, Table 1 g05–g12 (g10 ლევან გელაშვილი at seat 6).
\set ON_ERROR_STOP on
update public.events set data = jsonb_set(:'fixture'::jsonb, '{event,seatsReady}', 'true'), show_tablemates = false,
       rsvp_open = true, deleted_at = null, starts_at = now() + interval '30 days'
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert public.supra_has('aaaaaaaa-0000-0000-0000-000000000001', 'personLinks'), 'fixture event needs Standard';
end $$;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.invites (event_id, name, members, extra_allowed) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Person test', array['g01', 'g09'], 2);
reset role;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;
insert into public.invites (event_id, name, members) values ('19191919-0000-0000-0000-000000000001', 'Free person', array['g1']);
reset role;
create temp table pt (k text primary key, v text);
grant select, insert, update on pt to anon, authenticated;
insert into pt select 'hh', token from public.invites where name = 'Person test';
insert into pt select 'id', id::text from public.invites where name = 'Person test';
insert into pt select 'free', token from public.invites where name = 'Free person';

-- A. The household asks for a member's link: the same link each time; only its own people; Standard only
set role anon;
do $$ declare j jsonb; tok text; hh text := (select v from pt where k = 'hh'); begin
  j := public.person_link(hh, 'g09');
  assert j->>'status' = 'ok' and char_length(j->>'token') = 22 and j->>'token' <> hh, 'member link: ' || j::text;
  tok := j->>'token';
  insert into pt values ('g09', tok);
  assert public.person_link(hh, 'g09')->>'token' = tok, 'asked again: the same link';
  assert public.person_link(hh, 'g02')->>'status' = 'unknown', 'not in this household';
  assert public.person_link(hh, null, 'Nobody')->>'status' = 'unknown', 'no such plus-one';
  assert public.person_link('nope', 'g09')->>'status' = 'unavailable', 'unknown household';
  assert public.person_link((select v from pt where k = 'free'), 'g1')->>'status' = 'locked', 'free wedding';
  assert public.person_link(tok, 'g01')->>'status' = 'unavailable', 'a person link cannot make links';
  begin perform public.person_link(hh); raise exception 'no person given';
  exception when invalid_parameter_value then null; end;
  begin perform public.person_link(hh, 'g09', 'Nika'); raise exception 'two people given';
  exception when invalid_parameter_value then null; end;
  raise notice 'ok A household asks for a member''s link (Standard, its own people, the same link again)';
end $$;
reset role;

-- B. A member's link shows that person only: no other members, no household allergies or message
set role anon;
do $$ declare j jsonb; s text; begin
  j := public.rsvp_get((select v from pt where k = 'g09'));
  s := j::text;
  assert j->>'status' = 'ok' and j->'person'->>'kind' = 'member' and j->'person'->>'name' = 'თეონა ბერიძე', 'person: ' || s;
  assert jsonb_array_length(j->'invite'->'members') = 1 and j->'invite'->'members'->0->>'id' = 'g09', 'members: ' || s;
  assert (j->'invite'->>'extraAllowed')::int = 0 and j->'invite'->>'name' = 'Person test', 'invite: ' || s;
  assert s not like '%ლაშა%' and not j->'invite' ? 'answer', 'household leaked: ' || s;
  assert jsonb_array_length(j->'seats') = 1 and j->'seats'->0->>'id' = 'g09' and (j->'seats'->0->>'seat')::int = 5, 'own seat only: ' || s;
  raise notice 'ok B a member''s link shows that person only';
end $$;

-- C. A member answers for themselves; the household stays pending until everyone answered or someone comes
-- (guests can't read invites: the checks run as the admin between the guest's calls)
do $$ declare j jsonb; begin
  j := public.rsvp_answer((select v from pt where k = 'g09'),
         '{"members":{"g09":{"coming":false,"meal":"fish"}},"message":"not mine to send","extras":[{"name":"X"}]}');
  assert j->>'status' = 'ok' and j->'invite'->'answer'->'members'->'g09'->>'coming' = 'false', 'answer: ' || j::text;
end $$;
reset role;
do $$ declare r public.invites; begin
  select * into r from public.invites where id = (select v::uuid from pt where k = 'id');
  assert r.state = 'pending' and r.coming_count = 0, 'one of two said no: pending, not ' || r.state;
  assert r.answer->>'message' = '' and jsonb_array_length(r.answer->'extras') = 0, 'only the member''s part is taken: ' || r.answer::text;
end $$;
set role anon;
do $$ declare tok text := (select v from pt where k = 'g09'); begin
  perform public.rsvp_answer(tok, '{"members":{"g09":{"coming":true,"meal":"fish"}}}');
  begin perform public.rsvp_answer(tok, '{"members":{"g01":{"coming":true}}}'); raise exception 'answered for someone else';
  exception when invalid_parameter_value then null; end;
  begin perform public.rsvp_answer(tok, '{"members":{"g09":{"coming":true,"meal":"caviar"}}}'); raise exception 'bad meal';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ declare r public.invites; begin
  select * into r from public.invites where id = (select v::uuid from pt where k = 'id');
  assert r.state = 'coming' and r.coming_count = 1 and r.answer->'members'->'g09'->>'meal' = 'fish', 'coming: ' || r.answer::text;
end $$;
set role anon;
-- the household sees the member's answer and completes the rest
do $$ declare j jsonb; begin
  j := public.rsvp_get((select v from pt where k = 'hh'));
  assert j->'invite'->'answer'->'members'->'g09'->>'meal' = 'fish' and not j ? 'person', 'household view: ' || j::text;
  j := public.rsvp_answer((select v from pt where k = 'hh'),
         '{"members":{"g01":{"coming":true},"g09":{"coming":true,"meal":"fish"}},"extras":[{"name":"Nika Beridze","meal":"meat"}]}');
  assert j->>'status' = 'ok', 'household answer: ' || j::text;
end $$;
reset role;
do $$ begin
  assert (select coming_count from public.invites where id = (select v::uuid from pt where k = 'id')) = 3, 'household answer counted';
  assert (select count(*) from public.invite_log where invite_id = (select v::uuid from pt where k = 'id') and by = 'guest') = 3,
    'person answers are logged as the guests''';
  raise notice 'ok C a member answers only for themselves; partial answers stay pending';
end $$;

-- D. A plus-one's link: by name as soon as the household names them; their seat once the planner adds them
set role anon;
do $$ declare j jsonb; hh text := (select v from pt where k = 'hh'); begin
  j := public.person_link(hh, null, '  nika   BERIDZE ');
  assert j->>'status' = 'ok', 'plus-one link: ' || j::text;
  insert into pt values ('nika', j->>'token');
  assert public.person_link(hh, null, 'Nika Beridze')->>'token' = j->>'token', 'the same plus-one, the same link';
  j := public.rsvp_get(j->>'token');
  assert j->'person'->>'kind' = 'extra' and j->'person'->>'name' = 'Nika Beridze', 'extra person: ' || j::text;
  assert jsonb_array_length(j->'invite'->'members') = 0 and j->'invite'->'answer'->'extras'->0->>'meal' = 'meat', 'extra view: ' || j::text;
  assert j->'seats' = '[]'::jsonb, 'no seat before the planner adds them';
  j := public.rsvp_answer((select v from pt where k = 'nika'), '{"members":{}}');
  assert j->>'status' = 'readonly', 'a plus-one''s link does not answer: ' || j::text;
end $$;
reset role;
update public.events set data = jsonb_set(data, '{rsvpExtra}',
    jsonb_build_object('g10', jsonb_build_object('inv', (select v from pt where k = 'id'), 'name', 'Nika Beridze')))
 where id = 'aaaaaaaa-0000-0000-0000-000000000001';
set role anon;
do $$ declare j jsonb; begin
  j := public.rsvp_get((select v from pt where k = 'nika'));
  assert j->'person'->>'name' = 'ლევან გელაშვილი' and j->'seats'->0->>'id' = 'g10' and (j->'seats'->0->>'seat')::int = 6,
    'plus-one in the plan: ' || j::text;
  assert public.page_mark((select v from pt where k = 'nika')) in ('small', 'none'), 'the mark follows the wedding''s paid plan';
  raise notice 'ok D a plus-one''s link: by name at once, their seat once in the plan, no answering';
end $$;
reset role;

-- E. Guests can't read or make links directly; other couples see none; who a link is for never changes
set role anon;
do $$ begin
  begin perform 1 from public.guest_links; raise exception 'anon read person links';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;
do $$ begin
  assert (select count(*) from public.guest_links where event_id = 'aaaaaaaa-0000-0000-0000-000000000001') = 0, 'another couple sees links';
end $$;
reset role;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
do $$ begin
  assert (select count(*) from public.guest_links where invite_id = (select v::uuid from pt where k = 'id')) = 2, 'owner sees both links';
  begin insert into public.guest_links (event_id, invite_id, token, gid) values ('aaaaaaaa-0000-0000-0000-000000000001', (select v::uuid from pt where k = 'id'), 'x', 'g01');
    raise exception 'owner inserted a link';
  exception when insufficient_privilege then null; end;
  begin update public.guest_links set gid = 'g01' where gid = 'g09'; raise exception 'link moved to another person';
  exception when insufficient_privilege then null; end;
  raise notice 'ok E only the couple read their links; nobody inserts or moves them';
end $$;

-- F. The couple turn a link off (the household can't remake it) and give a new one
update public.guest_links set revoked = true where gid = 'g09';
reset role;
set role anon;
do $$ begin
  assert public.rsvp_get((select v from pt where k = 'g09'))->>'status' = 'unavailable', 'turned-off link still opens';
  assert public.person_link((select v from pt where k = 'hh'), 'g09')->>'status' = 'off', 'household remade a turned-off link';
  assert public.page_mark((select v from pt where k = 'g09')) is null, 'mark for a turned-off link';
end $$;
reset role;
set role authenticated;
update public.guest_links set revoked = false where gid = 'g09';
insert into pt select 'new', public.rotate_person_link((select id from public.guest_links where gid = 'g09'));
reset role;
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;
do $$ begin
  begin perform public.rotate_person_link((select id from public.guest_links limit 1)); raise exception 'another couple rotated';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role anon;
do $$ begin
  assert public.rsvp_get((select v from pt where k = 'g09'))->>'status' = 'unavailable', 'old link after a new one';
  assert public.rsvp_get((select v from pt where k = 'new'))->'person'->>'name' = 'თეონა ბერიძე', 'new link';
  raise notice 'ok F turned off links stay off; a new link replaces the old one';
end $$;
reset role;

-- G. Someone who leaves the household loses their link; a trashed wedding answers nothing
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
update public.invites set members = array['g01'] where name = 'Person test';
reset role;
set role anon;
do $$ begin
  assert public.rsvp_get((select v from pt where k = 'new'))->>'status' = 'unavailable', 'removed member';
  assert public.rsvp_get((select v from pt where k = 'nika'))->>'status' = 'ok', 'the plus-one is still invited';
end $$;
reset role;
set role authenticated;
select public.trash_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.rsvp_get((select v from pt where k = 'nika'))->>'status' = 'unavailable', 'trashed wedding';
  assert public.person_link((select v from pt where k = 'hh'), 'g01')->>'status' = 'unavailable', 'trashed: no new links';
  raise notice 'ok G leaving the household or trashing the wedding closes person links';
end $$;
reset role;
-- deleted_at changes only through the owner functions (009's guard ignores a direct update)
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
select public.restore_event('aaaaaaaa-0000-0000-0000-000000000001');
reset role;
update public.events set data = :'fixture'::jsonb where id = 'aaaaaaaa-0000-0000-0000-000000000001';
do $$ begin
  assert (select deleted_at is null from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 'left in the trash';
end $$;
delete from public.invites where name in ('Person test', 'Free person');
