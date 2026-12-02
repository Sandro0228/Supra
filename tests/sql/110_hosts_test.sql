-- Migration 014: the couple (host 'bride' / 'groom' in data->'guests') are not guests on the server either.
\set ON_ERROR_STOP on
create temp table hosts_plan as
  select jsonb_build_object(
           'tables', jsonb_build_array(
              jsonb_build_object('name', 'Head table', 'shape', 'head', 'seats', jsonb_build_array('b', 'g', 'n1')),
              jsonb_build_object('name', 'Table 1', 'seats', (select jsonb_agg('x' || i) from generate_series(1, 39) i))),
           'guests', (select jsonb_object_agg('x' || i, jsonb_build_object('name', 'Guest ' || i)) from generate_series(1, 39) i)
             || jsonb_build_object(
                  'b', jsonb_build_object('name', 'Nino Beridze', 'host', 'bride', 'look', jsonb_build_object('kind', 'f', 'outfit', 'gown')),
                  'g', jsonb_build_object('name', 'Giorgi Kapanadze', 'host', 'groom', 'look', jsonb_build_object('kind', 'm', 'outfit', 'tuxedo')),
                  'n1', jsonb_build_object('name', 'Nino Lomidze'))) as d;
grant select on hosts_plan to anon, authenticated;

-- A. The count leaves the couple out: 40 guests + the couple is still within a free plan.
do $$ begin
  assert public.supra_guest_count((select d from hosts_plan)) = 40, 'count: ' || public.supra_guest_count((select d from hosts_plan));
  assert public.supra_guest_count('{"guests": {"a": {"name": "A"}, "b": {"name": "B", "host": "best man"}}}') = 2, 'only bride/groom are hosts';
  assert public.supra_guest_count('{}') = 0 and public.supra_guest_count('{"guests": []}') = 0, 'empty / not an object';
  raise notice 'ok A the couple are not counted as guests';
end $$;

set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
set role authenticated;
insert into public.events (id, name, slug, data) values ('14141414-0000-0000-0000-000000000001', 'Nino & Giorgi', 'x', (select d from hosts_plan));
do $$ declare a jsonb := public.event_access('14141414-0000-0000-0000-000000000001'); begin
  assert a->>'plan' = 'free' and (a->>'guests')::int = 40, 'access: ' || a::text;
  perform public.publish_guest_page('14141414-0000-0000-0000-000000000001');   -- 40 guests: allowed on a free plan
  raise notice 'ok B a free plan with 40 guests and the couple can publish';
end $$;
reset role;

-- C. The guest page's search doesn't find the couple; other guests with the same first name are found.
do $$ declare r jsonb; begin
  update public.events set lookup_mode = 'prefix', show_tablemates = true where id = '14141414-0000-0000-0000-000000000001';
  r := public.supra_search('14141414-0000-0000-0000-000000000001', 'Nino');
  assert r->>'status' = 'ok' and jsonb_array_length(r->'matches') = 1, 'Nino: ' || r::text;
  assert r->'matches'->0->>'name' = 'Nino Lomidze', r::text;
  -- the couple still appear as her tablemates at the head table
  assert r->'matches'->0->'mates' = '["Nino Beridze", "Giorgi Kapanadze"]'::jsonb, 'mates: ' || (r->'matches'->0->'mates')::text;
  r := public.supra_search('14141414-0000-0000-0000-000000000001', 'Giorgi Kapanadze');
  assert r->>'status' = 'none', 'groom found: ' || r::text;
  update public.events set lookup_mode = 'exact' where id = '14141414-0000-0000-0000-000000000001';
  r := public.supra_search('14141414-0000-0000-0000-000000000001', 'Nino Beridze');
  assert r->>'status' = 'none', 'bride found in exact mode: ' || r::text;
  raise notice 'ok C the couple are not searchable on the guest page';
end $$;
