-- Migration 029 (Q1): one free wedding per account also when a wedding comes back from the trash or a sample stops
-- being a sample.
\set ON_ERROR_STOP on
insert into auth.users values ('55555555-5555-5555-5555-555555555555') on conflict do nothing;
set request.jwt.claim.sub = '55555555-5555-5555-5555-555555555555';
set role authenticated;
insert into public.events (id, name, slug, data) values
  ('29292929-0000-0000-0000-000000000001', 'First', 'of1', '{"event": {"name": "First"}}'),
  ('29292929-0000-0000-0000-000000000003', 'Sample', 'of3', '{"event": {"name": "Sample", "sample": true}}');
select public.trash_event('29292929-0000-0000-0000-000000000001');
insert into public.events (id, name, slug, data) values ('29292929-0000-0000-0000-000000000002', 'Second', 'of2',
  '{"event": {"name": "Second"}}');

-- A. Restoring the first free wedding while the second is free is refused, and it stays in the trash
do $$ begin
  perform public.restore_event('29292929-0000-0000-0000-000000000001');
  raise exception 'two free weddings after a restore';
exception when raise_exception then
  assert sqlerrm = 'free event used', sqlerrm;
  raise notice 'ok A1 restoring a second free wedding is refused';
end $$;
do $$ begin
  assert (select deleted_at is not null from public.events where id = '29292929-0000-0000-0000-000000000001'), 'restored';
end $$;

-- B. A sample that stops being a sample is refused too; other edits of a sample and of the free wedding go through
do $$ begin
  update public.events set data = '{"event": {"name": "Sample"}}' where id = '29292929-0000-0000-0000-000000000003';
  raise exception 'a sample became a second free wedding';
exception when raise_exception then
  assert sqlerrm = 'free event used', sqlerrm;
  raise notice 'ok B1 a sample losing its mark is refused';
end $$;
update public.events set data = '{"event": {"name": "Sample 2", "sample": true}}' where id = '29292929-0000-0000-0000-000000000003';
update public.events set data = '{"event": {"name": "Second, renamed"}}' where id = '29292929-0000-0000-0000-000000000002';
do $$ begin
  assert (select data#>>'{event,name}' from public.events where id = '29292929-0000-0000-0000-000000000002') = 'Second, renamed';
  raise notice 'ok B2 ordinary saves go through';
end $$;
reset role;

-- C. With a plan for the second wedding, the first comes back
select public.supra_grant('29292929-0000-0000-0000-000000000002', 'standard', 'grant', 'of-test-1', 79) is not null as granted;
set role authenticated;
select public.restore_event('29292929-0000-0000-0000-000000000001');
do $$ begin
  assert (select deleted_at is null from public.events where id = '29292929-0000-0000-0000-000000000001'), 'not restored';
  raise notice 'ok C1 restoring works once the other wedding has a plan';
end $$;
-- D. A paid wedding always comes back
select public.trash_event('29292929-0000-0000-0000-000000000002');
select public.restore_event('29292929-0000-0000-0000-000000000002');
do $$ begin
  assert (select deleted_at is null from public.events where id = '29292929-0000-0000-0000-000000000002'), 'paid not restored';
  raise notice 'ok D1 a wedding with a plan is never stopped';
end $$;
reset role;
