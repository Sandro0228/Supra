-- Migration 016: guests say which parts of the day they will come to. Uses the event from 120_timetable_test.sql
-- (parts p1 p2 p3 p5 p6 p7; "Beridze family" = a1 + a2 invited to every part, "Friends" = a2 invited to p3 only).
\set ON_ERROR_STOP on
create temp table ap (k text primary key, v text);
grant select on ap to anon, authenticated;
insert into ap select 'all', token from public.invites where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Beridze family';
insert into ap select 'some', token from public.invites where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends';
update public.invites set extra_allowed = 1 where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Beridze family';
-- guests decide again (120 left the couple deciding)
update public.events set data = data #- '{event,partsWho}' where id = '15151515-0000-0000-0000-000000000001';
delete from public.invite_log where event_id = '15151515-0000-0000-0000-000000000001';   -- a fresh rate limit

-- A. The shape: distinct ids of 1–40 characters, at most six; anything else refused for guests, dropped for the couple.
do $$ begin
  assert public.supra_clean_parts('["p1", "p3", "p1", "", "p2"]', true) = '["p1", "p3", "p2"]', 'dedupe, drop empty';
  assert public.supra_clean_parts('["a","b","c","d","e","f","g"]', true) = '["a","b","c","d","e","f"]', 'at most six';
  assert public.supra_clean_parts(to_jsonb(array[repeat('x', 41), 'ok']), true) = '["ok"]', 'long id dropped';
  assert public.supra_clean_parts(null, true) is null and public.supra_clean_parts('null', true) is null, 'none = whole day';
  assert public.supra_clean_parts('"p1"', false) is null and public.supra_clean_parts('[1]', false) is null, 'lenient drops';
  begin perform public.supra_clean_parts('[1, 2]', true); raise exception 'numbers accepted';
  exception when invalid_parameter_value then null; end;
  raise notice 'ok A parts in an answer are a short list of ids';
end $$;

-- B. A guest picks parts; someone not coming keeps none; extras pick too; an answer without parts means the whole day.
set role anon;
do $$ declare j jsonb; a jsonb; begin
  j := public.rsvp_answer((select v from ap where k = 'all'),
        '{"members": {"a1": {"coming": true, "parts": ["p1", "p3"]}, "a2": {"coming": false, "parts": ["p1"]}},
          "extras": [{"name": "Nika", "parts": ["p3"]}]}');
  assert j->>'status' = 'ok', j::text;
  a := j->'invite'->'answer';
  assert a->'members'->'a1'->'parts' = '["p1", "p3"]' and not (a->'members'->'a2' ? 'parts'), 'members: ' || a::text;
  assert a->'extras'->0->'parts' = '["p3"]', 'extras: ' || a::text;
  j := public.rsvp_answer((select v from ap where k = 'all'), '{"members": {"a1": {"coming": true}, "a2": {"coming": true}}}');
  assert not (j->'invite'->'answer'->'members'->'a1' ? 'parts'), 'no parts = whole day';
  raise notice 'ok B guests pick parts of the day';
end $$;

-- C. Unknown parts, none picked while coming, or not a list: refused, and nothing changes.
do $$ declare tok text := (select v from ap where k = 'all'); bad jsonb; begin
  foreach bad in array array[
    '{"members": {"a1": {"coming": true, "parts": ["p1", "nope"]}, "a2": {"coming": false}}}',
    '{"members": {"a1": {"coming": true, "parts": []}, "a2": {"coming": false}}}',
    '{"members": {"a1": {"coming": true, "parts": "p1"}, "a2": {"coming": false}}}',
    '{"members": {"a1": {"coming": true}, "a2": {"coming": false}}, "extras": [{"name": "N", "parts": ["zz"]}]}'
  ]::jsonb[] loop
    begin perform public.rsvp_answer(tok, bad); raise exception 'accepted: %', bad;
    exception when invalid_parameter_value then null; end;
  end loop;
  assert public.rsvp_get(tok)->'invite'->'answer'->'members'->'a2'->>'coming' = 'true', 'a refused answer changed the stored one';
  raise notice 'ok C a guest can pick only parts of their day, and at least one';
end $$;
reset role;

-- D. When the couple decide, a household may pick only among the parts it is invited to.
update public.events set data = jsonb_set(data, '{event,partsWho}', '"couple"') where id = '15151515-0000-0000-0000-000000000001';
set role anon;
do $$ declare tok text := (select v from ap where k = 'some'); begin
  begin perform public.rsvp_answer(tok, '{"members": {"a2": {"coming": true, "parts": ["p1"]}}}'); raise exception 'p1 accepted';
  exception when invalid_parameter_value then null; end;
  assert public.rsvp_answer(tok, '{"members": {"a2": {"coming": true, "parts": ["p3"]}}}')->>'status' = 'ok', 'p3 refused';
  raise notice 'ok D a household picks among its own parts';
end $$;
reset role;

-- E. The couple editing a household: odd parts are dropped, not refused (lenient, as for other fields).
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
update public.invites set answer = '{"members": {"a2": {"coming": true, "parts": 7}}}'
 where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends';
do $$ begin
  assert (select answer->'members'->'a2' from public.invites
           where event_id = '15151515-0000-0000-0000-000000000001' and name = 'Friends') = '{"coming": true, "meal": ""}', 'lenient';
  raise notice 'ok E the couple''s edits drop odd parts';
end $$;
reset role;
