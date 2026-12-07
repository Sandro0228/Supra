-- Migration 019: page_mark(token) tells guest pages how to show "Made with Supra": full (Free), small (Standard),
-- none (Pro, Business). Runs after 150, which left: …01 Pro (user 3333), …03 Standard (3333), …04/…05 Business (4444).
\set ON_ERROR_STOP on
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;
insert into public.events (id, name, data) values ('19191919-0000-0000-0000-000000000001', 'Free again', '{}');
insert into public.invites (event_id, name, members) values ('18181818-0000-0000-0000-000000000001', 'Mark test', array['g1']);
reset role;

create temp table pm (k text primary key, v text);
grant select on pm to anon, authenticated;
insert into pm select 'free', slug from public.events where id = '19191919-0000-0000-0000-000000000001';
insert into pm select 'std', slug from public.events where id = '18181818-0000-0000-0000-000000000003';
insert into pm select 'pro', slug from public.events where id = '18181818-0000-0000-0000-000000000001';
insert into pm select 'biz', slug from public.events where id = '18181818-0000-0000-0000-000000000005';
insert into pm select 'inv', token from public.invites where name = 'Mark test';
insert into pm select 'fam', token from public.family_links where event_id = '18181818-0000-0000-0000-000000000001' limit 1;
do $$ begin assert (select count(*) from pm where v is not null) = 6, 'fixture'; end $$;

-- A. The guest page (events.slug), by plan
set role anon;
do $$ declare m text := 'x'; begin
  m := public.page_mark((select v from pm where k = 'free')); assert m = 'full', 'free: ' || coalesce(m, 'null');
  m := public.page_mark((select v from pm where k = 'std')); assert m = 'small', 'standard: ' || coalesce(m, 'null');
  assert public.page_mark((select v from pm where k = 'pro')) = 'none', 'pro';
  assert public.page_mark((select v from pm where k = 'biz')) = 'none', 'business';
  raise notice 'ok A the guest page: full on Free, small on Standard, none on Pro and Business';
end $$;

-- B. Invitation and family links answer for their wedding; a turned-off invitation answers nothing
do $$ begin
  assert public.page_mark((select v from pm where k = 'inv')) = 'none', 'invitation';
  assert public.page_mark((select v from pm where k = 'fam')) = 'none', 'family link';
end $$;
reset role;
set role authenticated;
update public.invites set revoked = true where name = 'Mark test';
select public.trash_event('18181818-0000-0000-0000-000000000003');
reset role;
set role anon;
do $$ begin
  assert public.page_mark((select v from pm where k = 'inv')) is null, 'revoked invitation';
  raise notice 'ok B invitation and family links; a turned-off invitation gets nothing';
end $$;

-- C. Unknown, odd and trashed links get null (the page keeps the full mark)
do $$ begin
  assert public.page_mark((select v from pm where k = 'std')) is null, 'trashed';
  assert public.page_mark('nope') is null and public.page_mark(null) is null and public.page_mark(repeat('x', 200)) is null
     and public.page_mark('aaaaaaaaaaaaaaaaaaaaaa') is null, 'unknown';
  raise notice 'ok C unknown, odd and trashed links get nothing';
end $$;
reset role;

-- D. Guests can ask for the mark, never for the features behind it
set role anon;
do $$ begin
  begin perform public.supra_event_features('18181818-0000-0000-0000-000000000001'); raise exception 'anon read features';
  exception when insufficient_privilege then null; end;
  raise notice 'ok D only the mark is public';
end $$;
reset role;
