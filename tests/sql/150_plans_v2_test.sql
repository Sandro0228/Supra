-- Migration 018: Plans v2. What each plan and add-on gives a wedding, checked on the server: replies, family links,
-- one free wedding per account, launch grants for features already in use, and granting only from the SQL editor.
\set ON_ERROR_STOP on
insert into auth.users values ('33333333-3333-3333-3333-333333333333'), ('44444444-4444-4444-4444-444444444444')
  on conflict do nothing;
create temp table pv (k text primary key, v text);
grant select, insert, update on pv to anon, authenticated;

-- A. Nobody loses what worked yesterday: 017's free wedding with family links got a Standard launch grant; 011's
--    passes count as Standard.
do $$ begin
  assert public.supra_event_plan('17171717-0000-0000-0000-000000000001') = 'standard', 'family-link wedding not granted';
  assert (select count(*) from public.entitlements where event_id = '17171717-0000-0000-0000-000000000001'
           and note = 'plans v2: features in use') = 1, 'launch grant missing or twice (018 ran twice)';
  assert public.supra_event_plan('12121212-0000-0000-0000-000000000007') in ('standard', 'business'), '011 pass not Standard';
  raise notice 'ok A features already in use keep working';
end $$;

-- B. One free wedding per account; the sample wedding and the trash don't count.
set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
set role authenticated;
insert into public.events (id, name, slug, data, event_date) values ('18181818-0000-0000-0000-000000000001', 'Free one', 'pv1',
  '{"event": {"name": "Nino & Giorgi"}, "guests": {"g1": {"name": "Ana"}, "g2": {"name": "Luka"}}}', '2027-06-12');
insert into public.events (id, name, slug, data) values ('18181818-0000-0000-0000-000000000002', 'Sample', 'pv2',
  '{"event": {"name": "Sample", "sample": true}}');
do $$ begin
  insert into public.events (name, slug, data) values ('Second', 'pv3', '{}');
  raise exception 'second free wedding';
exception when raise_exception then
  assert sqlerrm = 'free event used', sqlerrm;
  raise notice 'ok B1 a second free wedding is refused (the sample is fine)';
end $$;
do $$ declare a jsonb := public.event_access('18181818-0000-0000-0000-000000000001'); f jsonb := a->'features'; begin
  assert a->>'plan' = 'free' and (a->>'limit')::int = 40, a::text;
  assert not (f->>'replies')::boolean and not (f->>'families')::boolean and not (f->>'photos')::boolean, f::text;
  assert f->>'designs' = 'basic' and f->>'mark' = 'full' and not (f->>'animated')::boolean and f->'packs' = '[]', f::text;
  raise notice 'ok C1 free: the plan, the seat page and basic cards; no replies, families or photos';
end $$;

-- D. Free: invitations show the day but take no replies; family links can't be made.
insert into public.invites (event_id, name, members) values ('18181818-0000-0000-0000-000000000001', 'Ana', array['g1']);
insert into pv select 'inv', token from public.invites where event_id = '18181818-0000-0000-0000-000000000001';
do $$ begin
  insert into public.family_links (event_id, label) values ('18181818-0000-0000-0000-000000000001', 'Aunt');
  raise exception 'family link on a free wedding';
exception when raise_exception then
  assert sqlerrm = 'standard required', sqlerrm;
  raise notice 'ok D1 family links need Standard';
end $$;
reset role;
set role anon;
do $$ declare tok text := (select v from pv where k = 'inv'); j jsonb; begin
  j := public.rsvp_get(tok);
  assert j->>'status' = 'ok' and (j->>'replies')::boolean = false and j#>>'{invite,name}' = 'Ana', j::text;
  j := public.rsvp_answer(tok, '{"members": {"g1": {"coming": true}}}');
  assert (j->>'replies')::boolean = false and j#>'{invite,answer}' is null, 'answer saved without replies: ' || j::text;
  raise notice 'ok D2 without Standard the invitation shows the day and saves no reply';
end $$;
reset role;
do $$ begin
  assert (select answer from public.invites where token = (select v from pv where k = 'inv')) is null, 'answer stored';
end $$;

-- E. Standard: replies and family links work; a second wedding may now be free.
do $$ begin
  assert public.supra_grant('18181818-0000-0000-0000-000000000001', 'standard', 'grant', 'pv-std-1', 79) is not null, 'grant';
  assert public.supra_grant('18181818-0000-0000-0000-000000000001', 'standard', 'grant', 'pv-std-1', 79) is null, 'ref reused';
end $$;
set role anon;
do $$ declare tok text := (select v from pv where k = 'inv'); j jsonb; begin
  j := public.rsvp_answer(tok, '{"members": {"g1": {"coming": true}}}');
  assert (j->>'replies')::boolean and j#>>'{invite,answer,members,g1,coming}' = 'true', j::text;
  raise notice 'ok E1 Standard: guests reply';
end $$;
reset role;
set role authenticated;
insert into public.family_links (event_id, label) values ('18181818-0000-0000-0000-000000000001', 'Aunt');
insert into pv select 'fam', token from public.family_links where event_id = '18181818-0000-0000-0000-000000000001';
insert into public.events (id, name, slug, data) values ('18181818-0000-0000-0000-000000000003', 'Next free', 'pv4', '{}');
do $$ declare f jsonb := public.event_access('18181818-0000-0000-0000-000000000001')->'features'; begin
  assert f->>'plan' = 'standard' and (f->>'replies')::boolean and (f->>'families')::boolean and (f->>'personLinks')::boolean
     and (f->>'looks')::boolean, f::text;
  assert f->>'designs' = 'standard' and f->>'mark' = 'small' and not (f->>'animated')::boolean, f::text;
  assert public.event_access('18181818-0000-0000-0000-000000000001')->>'limit' is null, 'Standard has no guest limit';
  raise notice 'ok E2 Standard: replies, families, person links, colours, every current design';
end $$;
reset role;
set role anon;
do $$ declare j jsonb; begin
  j := public.family_send((select v from pv where k = 'fam'), '[{"name": "Temo"}]');
  assert j->>'status' = 'ok' and (j->>'added')::int = 1, j::text;
end $$;
reset role;

-- F. A refund stops the features; nothing is deleted.
update public.entitlements set status = 'refunded' where payment_ref = 'pv-std-1';
set role anon;
do $$ declare j jsonb; begin
  j := public.family_get((select v from pv where k = 'fam'));
  assert j->>'status' = 'closed' and jsonb_array_length(j->'names') = 1, 'refund: ' || j::text;
  j := public.family_send((select v from pv where k = 'fam'), '[{"name": "Nika"}]');
  assert j->>'status' = 'closed', j::text;
  j := public.rsvp_get((select v from pv where k = 'inv'));
  assert (j->>'replies')::boolean = false and j#>>'{invite,answer,members,g1,coming}' = 'true', 'answer kept: ' || j::text;
  raise notice 'ok F a refund stops replies and family links and keeps what was sent';
end $$;
reset role;

-- G. Pro, packs and the photo wall (an add-on on any plan, the free limit stays).
do $$ declare f jsonb; begin
  perform public.supra_grant('18181818-0000-0000-0000-000000000001', 'pro_event', 'grant', 'pv-pro-1', 99);
  f := public.supra_event_features('18181818-0000-0000-0000-000000000001');
  assert f->>'plan' = 'pro' and f->>'designs' = 'all' and f->'packs' = '"all"' and (f->>'animated')::boolean and f->>'mark' = 'none', f::text;
  -- the free wedding of user 3333 (…03) with the photo wall: photos, still free and still 40 guests
  perform public.supra_grant('18181818-0000-0000-0000-000000000003', 'photos', 'grant', 'pv-ph-1', 69);
  f := public.supra_event_features('18181818-0000-0000-0000-000000000003');
  assert f->>'plan' = 'free' and (f->>'photos')::boolean and (f->>'photoCap')::int = 2000 and f->>'photosUntil' is null, f::text;
  assert not (f->>'replies')::boolean, 'photos gave replies';
  update public.events set event_date = '2027-06-12' where id = '18181818-0000-0000-0000-000000000003';
  perform public.supra_grant('18181818-0000-0000-0000-000000000003', 'photos_more', 'grant', 'pv-ph-2', 29, 2000);
  perform public.supra_grant('18181818-0000-0000-0000-000000000003', 'photos_extend', 'grant', 'pv-ph-3', 19);
  f := public.supra_event_features('18181818-0000-0000-0000-000000000003');
  assert (f->>'photoCap')::int = 4000 and f->>'photosUntil' = '2027-10-10', f::text;     -- 12 June + 30 + 90 days
  -- a design pack on Standard
  perform public.supra_grant('18181818-0000-0000-0000-000000000003', 'standard', 'grant', 'pv-std-3', 79);
  perform public.supra_grant('18181818-0000-0000-0000-000000000003', 'design_pack', 'grant', 'pv-pack-1', 19, null, 'garden');
  f := public.supra_event_features('18181818-0000-0000-0000-000000000003');
  assert f->'packs' = '["garden"]' and f->>'designs' = 'standard', f::text;
  begin perform public.supra_grant('18181818-0000-0000-0000-000000000003', 'photos_more', 'grant', 'pv-bad', 29);
        raise exception 'photos_more without qty';
  exception when invalid_parameter_value then assert sqlerrm = 'photos_more needs qty', sqlerrm; end;
  raise notice 'ok G Pro, design packs and the photo wall (2,000 photos, more room, 30 + 90 days)';
end $$;

-- H. Business (011's account-wide pro): everything for every wedding of the account.
do $$ begin
  perform public.supra_grant_pro('44444444-4444-4444-4444-444444444444', 1, 'grant', 'pv-biz-1', 99);
end $$;
set request.jwt.claim.sub = '44444444-4444-4444-4444-444444444444';
set role authenticated;
insert into public.events (id, name, slug, data) values ('18181818-0000-0000-0000-000000000004', 'Hall 1', 'pv5', '{}');
insert into public.events (id, name, slug, data) values ('18181818-0000-0000-0000-000000000005', 'Hall 2', 'pv6', '{}');
do $$ declare f jsonb := public.event_access('18181818-0000-0000-0000-000000000005')->'features'; begin
  assert f->>'plan' = 'business' and (f->>'animated')::boolean and (f->>'replies')::boolean, f::text;
  raise notice 'ok H Business: every wedding of the account, no free-wedding limit';
end $$;

-- I. Only the SQL editor grants; features stay private.
do $$ begin
  begin perform public.supra_grant('18181818-0000-0000-0000-000000000004', 'photos', 'grant', 'self', 0); raise exception 'client granted';
  exception when insufficient_privilege then null; end;
  begin perform public.supra_event_features('18181818-0000-0000-0000-000000000001'); raise exception 'client read features';
  exception when insufficient_privilege then null; end;
  begin perform public.event_access('18181818-0000-0000-0000-000000000001'); raise exception 'other owner read access';
  exception when insufficient_privilege then null; end;
  raise notice 'ok I granting only from the SQL editor; access only for the owner';
end $$;
reset role;
set role anon;
do $$ begin
  begin perform public.supra_grant('18181818-0000-0000-0000-000000000004', 'photos', 'grant', 'anon', 0); raise exception 'anon granted';
  exception when insufficient_privilege then null; end;
  begin perform public.supra_has('18181818-0000-0000-0000-000000000004', 'photos'); raise exception 'anon read features';
  exception when insufficient_privilege then null; end;
  raise notice 'ok I2 guests cannot grant or read plans';
end $$;
reset role;
