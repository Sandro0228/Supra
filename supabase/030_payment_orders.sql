-- Migration 030 (E1a): orders for paying online through the bank (design in docs/PAYMENTS.md). Run after 029, in the
-- Supabase SQL editor. Safe to run twice. Nothing calls it until the Edge Functions (E1b) and the planner (E1c) do:
-- plans are still granted by hand with supra_grant.
--
-- What changes
--   * payment_orders: one row per payment a couple starts (what for, the amount, the bank and its order id, the
--     state). The owner reads their own; nobody writes through the API: only the Edge Functions (service role) do,
--     through the functions below. Kept for accounting if the wedding or the account is deleted (owner and event
--     become null), like entitlements.
--   * supra_price(kind, qty): the price list, the one place prices live on the server. Must stay in step with
--     js/access.js, js/packs.js, dash.js and pricing.html (test prices_on_the_server_match_the_pages).
--   * supra_offer(event, kind, qty, item): what this wedding would pay for it now, or why it can't buy it: Pro on a
--     wedding with Standard costs the 20 ₾ difference (owner, 2026-12-09); nothing it has already; the photo wall's
--     extras only with the photo wall; the photo wall only with a date; known packs only, on a wedding with Standard.
--   * supra_order_new(owner, event, kind, qty, item, bank), supra_order_bank(order, bank_order),
--     supra_order_paid(order, bank_order, amount, currency), supra_order_failed(order, status): for the Edge Functions
--     (service role only). Paying grants through supra_grant with the payment reference '<bank>:<bank's order id>',
--     which is unique, so a payment confirmed twice grants once. The amount and currency must match the order.
--   * supra_order_refunded(order): in the SQL editor, after refunding in the bank's dashboard: the plan stops
--     (entitlement status 'refunded'), nothing is deleted. Refunding Standard on an upgraded wedding also refunds the
--     upgrade, so a wedding never keeps Pro for 20 ₾.
--
-- Rollback
--   drop function if exists public.supra_order_refunded(uuid), public.supra_order_failed(uuid, text),
--     public.supra_order_paid(uuid, text, numeric, text), public.supra_order_bank(uuid, text),
--     public.supra_order_new(uuid, uuid, text, int, text, text), public.supra_offer(uuid, text, int, text),
--     public.supra_price(text, int);
--   drop table if exists public.payment_orders;

-- 1. Orders ------------------------------------------------------------------------------------------------------------
create table if not exists public.payment_orders (
  id           uuid primary key default gen_random_uuid(),
  owner        uuid references auth.users(id) on delete set null,
  event_id     uuid references public.events(id) on delete set null,
  kind         text not null check (kind in ('standard', 'pro_event', 'photos', 'photos_more', 'photos_extend', 'design_pack')),
  qty          int check (qty is null or qty > 0),
  item         text check (item is null or char_length(item) <= 60),
  amount_gel   numeric(10, 2) not null check (amount_gel > 0),
  bank         text not null check (bank in ('bog', 'tbc')),
  bank_order   text unique check (bank_order is null or char_length(bank_order) between 1 and 100),
  status       text not null default 'created' check (status in ('created', 'paid', 'failed', 'expired', 'refunded')),
  entitlement  uuid references public.entitlements(id) on delete set null,
  note         text,
  created_at   timestamptz not null default now(),
  paid_at      timestamptz,
  updated_at   timestamptz not null default now()
);
create index if not exists payment_orders_owner_idx on public.payment_orders (owner, created_at desc);
create index if not exists payment_orders_event_idx on public.payment_orders (event_id);
alter table public.payment_orders enable row level security;
revoke all on public.payment_orders from anon, authenticated;
grant select on public.payment_orders to authenticated;
drop policy if exists "owner reads own payments" on public.payment_orders;
create policy "owner reads own payments" on public.payment_orders for select using (owner = (select auth.uid()));

-- 2. Prices --------------------------------------------------------------------------------------------------------
-- In ₾. null: not for sale. Keep in step with js/access.js (STANDARD_PRICE, PRO_PRICE, PHOTOS_PRICE, EXTEND_PRICE,
-- MORE2_PRICE, MORE4_PRICE), js/packs.js (PACK_PRICE), dash.js and pricing.html.
create or replace function public.supra_price(p_kind text, p_qty int default null) returns numeric
language sql immutable as $$
  select case p_kind
    when 'standard' then 79
    when 'pro_event' then 99
    when 'photos' then 69
    when 'photos_extend' then 19
    when 'photos_more' then case p_qty when 2000 then 29 when 4000 then 49 end
    when 'design_pack' then 19
  end::numeric
$$;
-- Standard → Pro on the same wedding: the difference (owner, 2026-12-09)
create or replace function public.supra_upgrade_price() returns numeric
language sql immutable as $$ select public.supra_price('pro_event') - public.supra_price('standard') $$;

-- What this wedding would pay now: {status: 'ok', amount} or {status: 'already' | 'needs_standard' | 'needs_photos' |
-- 'needs_date' | 'unknown'}.
create or replace function public.supra_offer(p_event uuid, p_kind text, p_qty int default null, p_item text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare f jsonb := public.supra_event_features(p_event); pl text := f->>'plan'; d date; price numeric;
begin
  select event_date into d from public.events where id = p_event;
  price := public.supra_price(p_kind, p_qty);
  if price is null then return jsonb_build_object('status', 'unknown'); end if;
  if p_kind = 'standard' then
    if pl <> 'free' then return jsonb_build_object('status', 'already'); end if;
  elsif p_kind = 'pro_event' then
    if pl in ('pro', 'business') then return jsonb_build_object('status', 'already'); end if;
    if pl = 'standard' then price := public.supra_upgrade_price(); end if;
  elsif p_kind = 'photos' then
    if coalesce((f->>'photos')::boolean, false) then return jsonb_build_object('status', 'already'); end if;
    if d is null then return jsonb_build_object('status', 'needs_date'); end if;
  elsif p_kind in ('photos_more', 'photos_extend') then
    if not coalesce((f->>'photos')::boolean, false) then return jsonb_build_object('status', 'needs_photos'); end if;
    if d is null then return jsonb_build_object('status', 'needs_date'); end if;
  elsif p_kind = 'design_pack' then
    -- the packs of js/packs.js PACKS (as 027's supra_pack_of)
    if coalesce(p_item, '') not in ('kartuli', 'saperavi') then return jsonb_build_object('status', 'unknown'); end if;
    -- a pack is added to a wedding with Standard (plWhyPackFree); Pro has them all
    if pl = 'free' then return jsonb_build_object('status', 'needs_standard'); end if;
    if f->'packs' = '"all"'::jsonb or coalesce(f->'packs', '[]'::jsonb) ? p_item then
      return jsonb_build_object('status', 'already');
    end if;
  end if;
  return jsonb_build_object('status', 'ok', 'amount', price);
end $$;

-- 3. For the Edge Functions (service role) ---------------------------------------------------------------------------
-- A new order for the owner's wedding (not in the trash): {status: 'ok', id, amount} or why not (supra_offer's,
-- 'not_found', 'rate_limited' after 20 orders in an hour).
create or replace function public.supra_order_new(p_owner uuid, p_event uuid, p_kind text, p_qty int, p_item text,
                                                  p_bank text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare o jsonb; r public.payment_orders;
begin
  if p_owner is null or p_bank not in ('bog', 'tbc')
     or not exists (select 1 from public.events where id = p_event and owner = p_owner and deleted_at is null) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if (select count(*) from public.payment_orders where owner = p_owner and created_at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('status', 'rate_limited');
  end if;
  o := public.supra_offer(p_event, p_kind, p_qty, p_item);
  if o->>'status' <> 'ok' then return o; end if;
  insert into public.payment_orders (owner, event_id, kind, qty, item, amount_gel, bank)
  values (p_owner, p_event, p_kind,
          case when p_kind = 'photos_more' then p_qty end,
          case when p_kind = 'design_pack' then p_item end,
          (o->>'amount')::numeric, p_bank)
  returning * into r;
  return jsonb_build_object('status', 'ok', 'id', r.id, 'amount', r.amount_gel);
end $$;

-- The bank's order id, once the bank has made the order.
create or replace function public.supra_order_bank(p_order uuid, p_bank_order text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  update public.payment_orders set bank_order = p_bank_order, updated_at = now()
   where id = p_order and (bank_order is null or bank_order = p_bank_order);
  return found;
end $$;

-- The bank says it is paid (after the Edge Function asked the bank itself): grants once. {status: 'ok', entitlement,
-- twice} (twice: the wedding had it already, e.g. two orders paid; refund one) or 'not_found' | 'mismatch' (amount,
-- currency or the bank's order id differ: nothing is granted) | 'no_event' (deleted for good meanwhile: refund).
create or replace function public.supra_order_paid(p_order uuid, p_bank_order text, p_amount numeric, p_currency text)
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare r public.payment_orders; had boolean; ent uuid; ref text;
begin
  select * into r from public.payment_orders where id = p_order for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if r.status = 'paid' then return jsonb_build_object('status', 'ok', 'entitlement', r.entitlement, 'twice', false); end if;
  if r.status = 'refunded' then return jsonb_build_object('status', 'mismatch'); end if;
  if p_amount is distinct from r.amount_gel or upper(coalesce(p_currency, '')) <> 'GEL'
     or coalesce(p_bank_order, '') = '' or (r.bank_order is not null and r.bank_order <> p_bank_order) then
    update public.payment_orders set note = 'mismatch: ' || coalesce(p_amount::text, '?') || ' ' || coalesce(p_currency, '?'),
           updated_at = now() where id = p_order;
    return jsonb_build_object('status', 'mismatch');
  end if;
  if r.event_id is null then
    update public.payment_orders set status = 'paid', bank_order = p_bank_order, paid_at = now(), updated_at = now(),
           note = 'paid after the wedding was deleted: refund' where id = p_order;
    return jsonb_build_object('status', 'no_event');
  end if;
  -- a later state from the bank wins over an earlier 'failed' or 'expired'
  had := (public.supra_offer(r.event_id, r.kind, r.qty, r.item)->>'status') = 'already';
  ref := r.bank || ':' || p_bank_order;
  ent := public.supra_grant(r.event_id, r.kind, r.bank, ref, r.amount_gel, r.qty, r.item);
  if ent is null then select id into ent from public.entitlements where payment_ref = ref; end if;
  update public.payment_orders set status = 'paid', bank_order = p_bank_order, entitlement = ent, paid_at = now(),
         updated_at = now(), note = case when had then 'the wedding had it already: refund one' end
   where id = p_order;
  return jsonb_build_object('status', 'ok', 'entitlement', ent, 'twice', had);
end $$;

-- The bank says it failed or ran out of time; a paid order stays paid.
create or replace function public.supra_order_failed(p_order uuid, p_status text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_status not in ('failed', 'expired') then return false; end if;
  update public.payment_orders set status = p_status, updated_at = now() where id = p_order and status = 'created';
  return found;
end $$;

-- 4. Refunds (SQL editor, after refunding in the bank's dashboard) ----------------------------------------------------
--   select public.supra_order_refunded('<order id>');
create or replace function public.supra_order_refunded(p_order uuid) returns int
language plpgsql volatile security definer set search_path = public as $$
declare r public.payment_orders; n int := 0; u record;
begin
  select * into r from public.payment_orders where id = p_order and status = 'paid' for update;
  if not found then return 0; end if;
  update public.payment_orders set status = 'refunded', updated_at = now() where id = p_order;
  update public.entitlements set status = 'refunded' where id = r.entitlement and status = 'active';
  n := 1;
  -- Standard refunded on a wedding upgraded to Pro for the difference: the upgrade goes too
  if r.kind = 'standard' and r.event_id is not null then
    for u in select id from public.payment_orders
              where event_id = r.event_id and kind = 'pro_event' and status = 'paid'
                and amount_gel = public.supra_upgrade_price() loop
      n := n + public.supra_order_refunded(u.id);
    end loop;
  end if;
  return n;
end $$;

revoke all on function public.supra_price(text, int) from public, anon, authenticated;
revoke all on function public.supra_upgrade_price() from public, anon, authenticated;
revoke all on function public.supra_offer(uuid, text, int, text) from public, anon, authenticated;
revoke all on function public.supra_order_new(uuid, uuid, text, int, text, text) from public, anon, authenticated;
revoke all on function public.supra_order_bank(uuid, text) from public, anon, authenticated;
revoke all on function public.supra_order_paid(uuid, text, numeric, text) from public, anon, authenticated;
revoke all on function public.supra_order_failed(uuid, text) from public, anon, authenticated;
revoke all on function public.supra_order_refunded(uuid) from public, anon, authenticated;
grant execute on function public.supra_offer(uuid, text, int, text) to service_role;
grant execute on function public.supra_order_new(uuid, uuid, text, int, text, text) to service_role;
grant execute on function public.supra_order_bank(uuid, text) to service_role;
grant execute on function public.supra_order_paid(uuid, text, numeric, text) to service_role;
grant execute on function public.supra_order_failed(uuid, text) to service_role;
