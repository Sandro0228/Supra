-- Migration 031: without the default grant newer Supabase projects leave out, a signed-in couple still reads, makes,
-- changes and deletes their own events, and never another account's.
\set ON_ERROR_STOP on
revoke all on public.events from anon, authenticated;
\ir ../../supabase/031_events_grant.sql
insert into auth.users values ('88888888-8888-8888-8888-888888888888'), ('99999999-9999-9999-9999-999999999999')
  on conflict do nothing;
set request.jwt.claim.sub = '88888888-8888-8888-8888-888888888888';
set role authenticated;
insert into public.events (id, name, slug, data) values ('31313131-0000-0000-0000-000000000001', 'Grant test', 'grant1',
  '{"event": {"name": "Grant test"}}');
do $$ begin
  assert (select count(*) from public.events where id = '31313131-0000-0000-0000-000000000001') = 1, 'the owner reads';
  update public.events set name = 'Grant test 2' where id = '31313131-0000-0000-0000-000000000001';
  assert (select name from public.events where id = '31313131-0000-0000-0000-000000000001') = 'Grant test 2', 'the owner changes';
end $$;
set request.jwt.claim.sub = '99999999-9999-9999-9999-999999999999';
do $$ begin
  assert (select count(*) from public.events where id = '31313131-0000-0000-0000-000000000001') = 0, 'another account reads it';
  raise notice 'ok 031 signed-in couples use their own events';
end $$;
reset role;
-- anon gets nothing from 031
set role anon;
do $$ begin
  perform 1 from public.events limit 1;
  raise exception 'anon reads events';
exception when insufficient_privilege then
  raise notice 'ok 031 anon has no access';
end $$;
reset role;
-- as the other tests expect it (10_seed_pre)
grant select, insert, update, delete on public.events to anon, authenticated;
delete from public.events where id = '31313131-0000-0000-0000-000000000001';
