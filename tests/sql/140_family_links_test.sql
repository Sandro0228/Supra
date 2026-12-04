-- Migration 017: families add guests through a link. Owner 1111… makes links; families (anon) send names; only the
-- couple see them all. Event 1717…01 is new here; its plan has a SECRET guest the families must never see.
\set ON_ERROR_STOP on
create temp table fl (k text primary key, v text);
grant select, insert, update on fl to anon, authenticated;

-- A. The owner makes links: the server picks the token, labels are tidied, nobody else sees them.
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.events (id, name, slug, data) values ('17171717-0000-0000-0000-000000000001', 'Ana & Luka', 'fl',
  '{"event": {"name": "Ana & Luka", "date": "2027-09-18"}, "guests": {"s1": {"name": "SECRET Couple Guest"}}}');
insert into public.family_links (event_id, token, label, side, group_name)
values ('17171717-0000-0000-0000-000000000001', 'mine', '  Bride''s   parents ', 'bride', 'Beridze');
insert into public.family_links (event_id, label, side) values ('17171717-0000-0000-0000-000000000001', 'Aunt Nana', 'groom');
insert into fl select 'bride', token from public.family_links where label = 'Bride''s parents';
insert into fl select 'nana', token from public.family_links where label = 'Aunt Nana';
do $$ declare r public.family_links; begin
  select * into r from public.family_links where side = 'bride' and event_id = '17171717-0000-0000-0000-000000000001';
  assert r.token <> 'mine' and char_length(r.token) = 22, 'token not server-made: ' || r.token;
  assert r.label = 'Bride''s parents' and r.group_name = 'Beridze', 'label: ' || r.label;
  begin update public.family_links set token = 'x' where id = r.id; raise exception 'token changed';
  exception when insufficient_privilege then null; end;
  begin insert into public.family_names (link_id, event_id, name) values (r.id, r.event_id, 'Sneaky'); raise exception 'owner inserted a name';
  exception when insufficient_privilege then null; end;
  raise notice 'ok A the couple make links with server-made tokens';
end $$;
reset role;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;
do $$ begin
  assert (select count(*) from public.family_links where event_id = '17171717-0000-0000-0000-000000000001') = 0, 'another user sees links';
  insert into public.family_links (event_id, label) values ('17171717-0000-0000-0000-000000000001', 'Intruder');
  raise exception 'another user made a link';
exception when insufficient_privilege then raise notice 'ok A2 only the owner can make links';
end $$;
reset role;

-- B. A family sends names: tidied, duplicates and empty lines skipped, groups and households kept.
set role anon;
do $$ declare tok text := (select v from fl where k = 'bride'); j jsonb; s text; begin
  begin perform 1 from public.family_names; raise exception 'anon reads names'; exception when insufficient_privilege then null; end;
  begin perform 1 from public.family_links; raise exception 'anon reads links'; exception when insufficient_privilege then null; end;
  j := public.family_send(tok, '[{"name": "  Giorgi   Beridze "}, {"name": "Ana Beridze", "group": "Beridze", "hh": "h1"},
                                {"name": "giorgi beridze"}, {"name": "   "}, {"name": "Nino Beridze", "hh": "h1"}]');
  assert j->>'status' = 'ok' and (j->>'added')::int = 3, 'send: ' || j::text;
  assert jsonb_array_length(j->'names') = 3 and (j->>'left')::int = 147, 'names: ' || j::text;
  assert j->'names'->0->>'name' = 'Giorgi Beridze' and j->'names'->0->>'status' = 'waiting', 'first: ' || (j->'names'->0)::text;
  assert j->'names'->1->>'group' = 'Beridze' and j->'names'->1->>'hh' = 'h1', 'group/hh: ' || (j->'names'->1)::text;
  assert j->'event'->>'name' = 'Ana & Luka' and j->'link'->>'label' = 'Bride''s parents' and j->'link'->>'side' = 'bride', 'header';
  s := j::text;
  assert s not like '%SECRET%' and s not like '%17171717%' and s not like '%1111111%', 'leak: ' || s;
  -- resending the same names adds nothing
  assert (public.family_send(tok, '[{"name": "GIORGI BERIDZE"}]')->>'added')::int = 0, 'duplicate added';
  -- another family's link sees only its own names
  j := public.family_send((select v from fl where k = 'nana'), '[{"name": "Lela Kapanadze"}]');
  assert jsonb_array_length(j->'names') = 1 and j::text not like '%Beridze%', 'other link leaked: ' || j::text;
  raise notice 'ok B families send names and see only their own';
end $$;

-- C. Bad lists are refused and change nothing.
do $$ declare tok text := (select v from fl where k = 'bride'); bad jsonb; begin
  foreach bad in array array['"Giorgi"', '{"name": "x"}', '["Giorgi"]', jsonb_build_array(jsonb_build_object('name', repeat('x', 81)))]::jsonb[] loop
    begin perform public.family_send(tok, bad); raise exception 'accepted: %', bad;
    exception when invalid_parameter_value then null; end;
  end loop;
  begin perform public.family_send(tok, (select jsonb_agg(jsonb_build_object('name', 'N' || i)) from generate_series(1, 151) i));
        raise exception '151 in one send accepted';
  exception when invalid_parameter_value then null; end;
  assert jsonb_array_length(public.family_get(tok)->'names') = 3, 'a refused list changed something';
  assert public.family_get('nope')->>'status' = 'unavailable' and public.family_send('nope', '[]')->>'status' = 'unavailable', 'unknown token';
  raise notice 'ok C malformed lists are refused';
end $$;
reset role;

-- D. The couple decide; the family sees it and can take back only names still waiting.
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
update public.family_names set status = 'added', link_id = gen_random_uuid(), sent_at = now() - interval '9 days'
 where event_id = '17171717-0000-0000-0000-000000000001' and name = 'Giorgi Beridze';
do $$ declare r public.family_names; begin
  select * into r from public.family_names where event_id = '17171717-0000-0000-0000-000000000001' and name = 'Giorgi Beridze';
  assert r.status = 'added' and r.decided_at is not null and r.sent_at > now() - interval '1 day', 'guard: ' || row_to_json(r)::text;
  assert (select count(*) from public.family_links where id = r.link_id) = 1, 'name moved to another link';
end $$;
reset role;
set role anon;
do $$ declare tok text := (select v from fl where k = 'bride'); j jsonb; gid uuid; aid uuid; begin
  j := public.family_get(tok);
  assert j->'names'->0->>'status' = 'added', 'family sees the decision: ' || j::text;
  gid := (j->'names'->0->>'id')::uuid;   -- added: stays
  aid := (j->'names'->1->>'id')::uuid;   -- waiting: can go
  j := public.family_withdraw(tok, gid);
  j := public.family_withdraw(tok, aid);
  assert jsonb_array_length(j->'names') = 2 and j::text like '%Giorgi%' and j::text not like '%Ana Beridze%', 'withdraw: ' || j::text;
  -- a link can't take back another link's names
  j := public.family_withdraw((select v from fl where k = 'nana'), (public.family_get(tok)->'names'->1->>'id')::uuid);
  assert jsonb_array_length(public.family_get(tok)->'names') = 2, 'another link withdrew a name';
  raise notice 'ok D families see decisions and take back only waiting names';
end $$;

-- E. At most 150 names per link; withdrawn names free their place.
do $$ declare tok text := (select v from fl where k = 'nana'); j jsonb; begin
  j := public.family_send(tok, (select jsonb_agg(jsonb_build_object('name', 'Guest ' || i)) from generate_series(1, 150) i));
  assert j->>'status' = 'full' and (j->>'added')::int = 149 and (j->>'left')::int = 0, 'cap: ' || (j - 'names')::text;
  j := public.family_withdraw(tok, (j->'names'->0->>'id')::uuid);
  assert (j->>'left')::int = 1, 'withdraw frees a place';
  raise notice 'ok E up to 150 names per link';
end $$;

-- F. 30 sends per hour per link.
do $$ declare tok text := (select v from fl where k = 'bride'); n int := 0; begin
  for k in 1..35 loop
    if public.family_send(tok, '[]')->>'status' = 'rate_limited' then n := n + 1; end if;
  end loop;
  assert n >= 5, 'rate limit: ' || n;
  raise notice 'ok F sends are rate-limited';
end $$;
reset role;

-- G. A turned-off link takes no names; a new link replaces the old one; a trashed event's links stop working.
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
update public.family_links set open = false where label = 'Aunt Nana';
reset role;
set role anon;
do $$ declare j jsonb; begin
  j := public.family_send((select v from fl where k = 'nana'), '[{"name": "Too late"}]');
  assert j->>'status' = 'closed' and j::text not like '%Too late%', 'closed link took a name: ' || (j - 'names')::text;
  assert public.family_get((select v from fl where k = 'nana'))->>'status' = 'closed', 'get on a closed link';
  raise notice 'ok G1 a turned-off link takes no names';
end $$;
reset role;
set role authenticated;
insert into fl select 'bride2', public.rotate_family_link(id) from public.family_links where label = 'Bride''s parents';
reset role;
set role anon;
do $$ begin
  assert public.family_get((select v from fl where k = 'bride'))->>'status' = 'unavailable', 'old link still works';
  assert jsonb_array_length(public.family_get((select v from fl where k = 'bride2'))->'names') = 2, 'new link lost the names';
  raise notice 'ok G2 a new link replaces the old one';
end $$;
reset role;
set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
set role authenticated;
do $$ begin
  perform public.rotate_family_link((select id from public.family_links where label = 'Aunt Nana'));
  raise exception 'another user rotated a link';
exception when insufficient_privilege then raise notice 'ok G3 only the owner makes a new link';
end $$;
reset role;
set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
select public.trash_event('17171717-0000-0000-0000-000000000001');
reset role;
set role anon;
do $$ begin
  assert public.family_get((select v from fl where k = 'bride2'))->>'status' = 'unavailable', 'trashed event still answers';
  assert public.family_send((select v from fl where k = 'bride2'), '[{"name": "X"}]')->>'status' = 'unavailable', 'trashed event takes names';
  raise notice 'ok G4 a trashed event''s links stop working';
end $$;
reset role;

-- H. Names are deleted 90 days after the wedding.
update public.events set starts_at = now() - interval '91 days' where id = '17171717-0000-0000-0000-000000000001';
do $$ declare n int := public.supra_purge_family_names(); begin
  assert n > 0 and (select count(*) from public.family_names where event_id = '17171717-0000-0000-0000-000000000001') = 0, 'purge: ' || n;
  raise notice 'ok H names are deleted 90 days after the wedding';
end $$;
