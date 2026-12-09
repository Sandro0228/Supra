-- Migration 030 (E1a): orders for paying online. Prices, what a wedding may buy, paying once, refunds, and that pages
-- can't call any of it.
\set ON_ERROR_STOP on
insert into auth.users values ('66666666-6666-6666-6666-666666666666'), ('77777777-7777-7777-7777-777777777777')
  on conflict do nothing;
create temp table po (k text primary key, v text);
grant select, insert, update on po to anon, authenticated;
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
set role authenticated;
insert into public.events (id, name, slug, data) values ('30303030-0000-0000-0000-000000000001', 'Pay one', 'pay1',
  '{"event": {"name": "Pay one"}}');
reset role;

-- A. The price list (keep in step with js/access.js and js/packs.js; test prices_on_the_server_match_the_pages)
do $$ begin
  assert public.supra_price('standard') = 79 and public.supra_price('pro_event') = 99 and public.supra_price('photos') = 69;
  assert public.supra_price('photos_extend') = 19 and public.supra_price('design_pack') = 19;
  assert public.supra_price('photos_more', 2000) = 29 and public.supra_price('photos_more', 4000) = 49;
  assert public.supra_price('photos_more', 3000) is null and public.supra_price('event_pass') is null;
  assert public.supra_upgrade_price() = 20, 'Standard to Pro is the difference';
  raise notice 'ok A prices';
end $$;

-- B. What a free wedding without a date may buy
do $$ declare e uuid := '30303030-0000-0000-0000-000000000001'; begin
  assert (public.supra_offer(e, 'standard')->>'amount')::numeric = 79;
  assert (public.supra_offer(e, 'pro_event')->>'amount')::numeric = 99;
  assert public.supra_offer(e, 'photos')->>'status' = 'needs_date';
  assert public.supra_offer(e, 'photos_more', 2000)->>'status' = 'needs_photos';
  assert public.supra_offer(e, 'photos_extend')->>'status' = 'needs_photos';
  assert public.supra_offer(e, 'photos_more', 3000)->>'status' = 'unknown';
  assert public.supra_offer(e, 'design_pack', null, 'kartuli')->>'status' = 'needs_standard', 'packs come after Standard';
  assert public.supra_offer(e, 'design_pack', null, 'nope')->>'status' = 'unknown';
  assert public.supra_offer(e, 'event_pass')->>'status' = 'unknown';
  raise notice 'ok B offers';
end $$;

-- C. Pages can't make, pay or read others' orders
set role authenticated;
do $$ begin
  perform public.supra_order_new('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001',
                                 'standard', null, null, 'bog');
  raise exception 'an order made from the page';
exception when insufficient_privilege then
  raise notice 'ok C1 orders are made only by the Edge Function';
end $$;
do $$ begin
  perform public.supra_order_paid(gen_random_uuid(), 'x', 79, 'GEL');
  raise exception 'paid from the page';
exception when insufficient_privilege then
  raise notice 'ok C2 only the Edge Function says paid';
end $$;
do $$ begin
  insert into public.payment_orders (owner, event_id, kind, amount_gel, bank)
  values ('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001', 'standard', 1, 'bog');
  raise exception 'an order inserted from the page';
exception when insufficient_privilege then
  raise notice 'ok C3 no inserts through the API';
end $$;
reset role;

-- D. Standard: made, the bank's id once, a wrong amount or currency grants nothing, paid grants once
do $$ declare j jsonb; begin
  j := public.supra_order_new('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001',
                              'standard', null, null, 'bog');
  assert j->>'status' = 'ok' and (j->>'amount')::numeric = 79, j::text;
  insert into po values ('std', j->>'id');
  assert public.supra_order_new('77777777-7777-7777-7777-777777777777', '30303030-0000-0000-0000-000000000001',
                                'standard', null, null, 'bog')->>'status' = 'not_found', 'someone else''s wedding';
  assert public.supra_order_new('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001',
                                'standard', null, null, 'paypal')->>'status' = 'not_found', 'an unknown bank';
end $$;
do $$ declare o uuid := (select v::uuid from po where k = 'std'); j jsonb; begin
  assert public.supra_order_bank(o, 'BOG-1');
  assert public.supra_order_bank(o, 'BOG-1'), 'the same id again is fine';
  assert not public.supra_order_bank(o, 'BOG-2'), 'the bank''s id changed';
  assert public.supra_order_paid(o, 'BOG-1', 1, 'GEL')->>'status' = 'mismatch';
  assert public.supra_order_paid(o, 'BOG-1', 79, 'USD')->>'status' = 'mismatch';
  assert public.supra_order_paid(o, 'BOG-2', 79, 'GEL')->>'status' = 'mismatch';
  assert public.supra_event_plan('30303030-0000-0000-0000-000000000001') is null, 'granted on a mismatch';
  j := public.supra_order_paid(o, 'BOG-1', 79, 'gel');
  assert j->>'status' = 'ok' and not (j->>'twice')::boolean, j::text;
  assert public.supra_event_plan('30303030-0000-0000-0000-000000000001') = 'standard';
  j := public.supra_order_paid(o, 'BOG-1', 79, 'GEL');
  assert j->>'status' = 'ok', 'confirmed twice';
  assert (select count(*) from public.entitlements where payment_ref = 'bog:BOG-1') = 1, 'granted twice';
  assert (select source from public.entitlements where payment_ref = 'bog:BOG-1') = 'bog';
  assert not public.supra_order_failed(o, 'failed'), 'a paid order failed';
  assert (select status from public.payment_orders where id = o) = 'paid';
  assert public.supra_offer('30303030-0000-0000-0000-000000000001', 'standard')->>'status' = 'already';
  assert (public.supra_offer('30303030-0000-0000-0000-000000000001', 'design_pack', null, 'kartuli')->>'amount')::numeric = 19;
  raise notice 'ok D paid once, after checks';
end $$;

-- E. Standard → Pro for the 20 ₾ difference
do $$ declare j jsonb; o uuid; begin
  assert (public.supra_offer('30303030-0000-0000-0000-000000000001', 'pro_event')->>'amount')::numeric = 20;
  j := public.supra_order_new('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001',
                              'pro_event', null, null, 'bog');
  assert (j->>'amount')::numeric = 20, j::text;
  o := (j->>'id')::uuid;
  insert into po values ('pro', o::text);
  assert public.supra_order_paid(o, 'BOG-3', 20, 'GEL')->>'status' = 'ok';
  assert public.supra_event_plan('30303030-0000-0000-0000-000000000001') = 'pro';
  assert public.supra_offer('30303030-0000-0000-0000-000000000001', 'pro_event')->>'status' = 'already';
  assert public.supra_offer('30303030-0000-0000-0000-000000000001', 'design_pack', null, 'saperavi')->>'status' = 'already',
    'Pro has every pack';
  raise notice 'ok E the upgrade costs the difference';
end $$;

-- F. The owner reads their own orders; nobody else does
set request.jwt.claim.sub = '66666666-6666-6666-6666-666666666666';
set role authenticated;
do $$ begin
  assert (select count(*) from public.payment_orders) = 2, 'the owner sees their orders';
end $$;
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
do $$ begin
  assert (select count(*) from public.payment_orders) = 0, 'another account sees orders';
  raise notice 'ok F orders are the owner''s';
end $$;
reset role;

-- G. Refunding Standard refunds the upgrade too: the wedding is free again, nothing deleted
do $$ begin
  assert public.supra_order_refunded((select v::uuid from po where k = 'std')) = 2;
  assert public.supra_event_plan('30303030-0000-0000-0000-000000000001') is null, 'kept Pro for 20';
  assert (select count(*) from public.payment_orders where status = 'refunded' and event_id = '30303030-0000-0000-0000-000000000001') = 2;
  assert (select count(*) from public.entitlements where payment_ref in ('bog:BOG-1', 'bog:BOG-3') and status = 'refunded') = 2;
  assert public.supra_order_refunded((select v::uuid from po where k = 'std')) = 0, 'refunded twice';
  assert public.supra_order_paid((select v::uuid from po where k = 'std'), 'BOG-1', 79, 'GEL')->>'status' = 'mismatch',
    'a refunded order paid again';
  raise notice 'ok G refunds stop the plan, the upgrade too';
end $$;

-- H. An order that ran out of time and then is paid after all: the bank wins; the photo wall needs a date
select public.supra_grant('30303030-0000-0000-0000-000000000001', 'standard', 'grant', 'po-test-std2', 79) is not null as granted;
do $$ declare j jsonb; o uuid; begin
  j := public.supra_order_new('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001',
                              'design_pack', null, 'kartuli', 'tbc');
  o := (j->>'id')::uuid;
  assert public.supra_order_failed(o, 'expired');
  assert not public.supra_order_failed(o, 'paid'), 'not a failure';
  assert public.supra_order_paid(o, 'TBC-1', 19, 'GEL')->>'status' = 'ok';
  assert public.supra_event_features('30303030-0000-0000-0000-000000000001')->'packs' ? 'kartuli';
  assert (select item from public.entitlements where payment_ref = 'tbc:TBC-1') = 'kartuli';
  update public.events set event_date = '2027-06-12' where id = '30303030-0000-0000-0000-000000000001';
  assert (public.supra_offer('30303030-0000-0000-0000-000000000001', 'photos')->>'amount')::numeric = 69;
  raise notice 'ok H late payments count; the photo wall with a date';
end $$;

-- I. Paid after the wedding was deleted for good: nothing to grant, marked for a refund
set request.jwt.claim.sub = '77777777-7777-7777-7777-777777777777';
set role authenticated;
insert into public.events (id, name, slug, data) values ('30303030-0000-0000-0000-000000000002', 'Gone', 'pay2',
  '{"event": {"name": "Gone"}}');
reset role;
do $$ declare j jsonb; o uuid; begin
  j := public.supra_order_new('77777777-7777-7777-7777-777777777777', '30303030-0000-0000-0000-000000000002',
                              'standard', null, null, 'bog');
  o := (j->>'id')::uuid;
  delete from public.events where id = '30303030-0000-0000-0000-000000000002';
  assert public.supra_order_paid(o, 'BOG-9', 79, 'GEL')->>'status' = 'no_event';
  assert (select status = 'paid' and note like '%refund%' and event_id is null from public.payment_orders where id = o);
  raise notice 'ok I a deleted wedding''s payment is kept for a refund';
end $$;

-- J. At most 20 new orders an hour per account
do $$ declare j jsonb; n int := 0; begin
  loop
    j := public.supra_order_new('66666666-6666-6666-6666-666666666666', '30303030-0000-0000-0000-000000000001',
                                'pro_event', null, null, 'bog');
    exit when j->>'status' <> 'ok' or n > 30;
    n := n + 1;
  end loop;
  assert j->>'status' = 'rate_limited' and n <= 20, j::text || ' after ' || n;
  raise notice 'ok J 20 orders an hour';
end $$;

-- clean up for later tests
delete from public.payment_orders where owner in ('66666666-6666-6666-6666-666666666666', '77777777-7777-7777-7777-777777777777')
   or owner is null;
delete from public.entitlements where event_id = '30303030-0000-0000-0000-000000000001';
delete from public.events where id = '30303030-0000-0000-0000-000000000001';
