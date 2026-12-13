-- Migration 032: testing mode gives every wedding everything, and turning it off gives back the real plan.
\set ON_ERROR_STOP on
insert into auth.users values ('32323232-0000-0000-0000-000000000001') on conflict do nothing;
insert into public.events (id, owner, name, slug, event_date, data) values
  ('32323232-0000-0000-0000-0000000000e1', '32323232-0000-0000-0000-000000000001', 'Testing A', 'testing32a', '2027-06-12',
   '{"event": {"name": "Testing A"}}'),
  ('32323232-0000-0000-0000-0000000000e2', '32323232-0000-0000-0000-000000000001', 'Testing B', 'testing32b', null,
   '{"event": {"name": "Testing B"}}');
do $$ declare f jsonb; begin
  assert public.supra_testing(), 'testing mode is on after 032';
  f := public.supra_event_features('32323232-0000-0000-0000-0000000000e1');
  assert f->>'plan' = 'pro' and f->>'designs' = 'all' and f->'packs' = '"all"' and (f->>'animated')::boolean
     and f->>'mark' = 'none' and (f->>'photos')::boolean and (f->>'photoCap')::int = 2000
     and f->>'photosUntil' = '2027-07-12' and (f->>'replies')::boolean and (f->>'families')::boolean, f::text;
  -- a second wedding of the same account is not refused as a second free one
  assert public.supra_event_plan('32323232-0000-0000-0000-0000000000e2') = 'pro', 'every wedding';
  raise notice 'ok 032 testing mode: every wedding has everything';
  update public.supra_settings set value = 'false' where key = 'all_features';
  f := public.supra_event_features('32323232-0000-0000-0000-0000000000e1');
  assert f->>'plan' = 'free' and not (f->>'photos')::boolean and f->>'mark' = 'full', f::text;
  raise notice 'ok 032 off: the real plan again';
end $$;
-- clients can't read or change the switch
set role authenticated;
do $$ begin
  perform 1 from public.supra_settings;
  raise exception 'a client reads supra_settings';
exception when insufficient_privilege then raise notice 'ok 032 the switch is SQL editor only';
end $$;
reset role;
delete from public.events where id in ('32323232-0000-0000-0000-0000000000e1', '32323232-0000-0000-0000-0000000000e2');
-- leave it off, as the other tests expect
