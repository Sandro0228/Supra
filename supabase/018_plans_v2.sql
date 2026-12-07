-- Migration 018: Plans v2 on the server (roadmap P1, docs/PLANS_V2.md). Run after 017_family_links.sql.
-- Safe to run twice.
--
-- Plans are paid once per wedding; the server decides what each wedding has, so a locked feature can't be switched on
-- from the browser.
--   * Plans: Free (one per account, up to 40 guests), Standard (79 ₾; the 011 `event_pass` kind counts as Standard),
--     Pro (99 ₾, kind `pro_event`). The 011 `pro` kind (every event of an account, monthly) stays and counts as
--     Business: everything in Pro for every event. It is not sold for now.
--   * Add-ons for one wedding, on any plan: `photos` (the photo wall, 2,000 photos), `photos_more` (qty = extra photos),
--     `photos_extend` (the album kept 90 more days each), `design_pack` (item = the pack's name).
--   * supra_event_features(event): what a wedding has. event_access() returns it as `features`.
--   * Checks: rsvp_get says whether guests can reply (`replies`); rsvp_answer saves nothing without it. family_get and
--     family_send treat a link as closed without `families`, and new family links need it. A second free wedding
--     can't be created while the account has one (the sample wedding and the trash don't count).
--   * Nobody loses what worked yesterday: free weddings that already have invitations or family links get a Standard
--     `launch` grant.
-- Losing a plan (refund) never deletes anything: features stop, data stays.
--
-- Rollback
--   drop trigger if exists events_one_free on public.events;
--   drop trigger if exists family_links_plan_guard on public.family_links;
--   drop function if exists public.supra_event_features(uuid), public.supra_event_ents(uuid), public.supra_has(uuid, text),
--     public.supra_one_free_guard(), public.supra_family_plan_guard(), public.supra_is_sample(jsonb),
--     public.supra_grant(uuid, text, text, text, numeric, int, text);
--   then re-run 011 (supra_event_plan, event_access), 015 (rsvp_get), 016 (rsvp_answer) and 017 (family_get,
--   family_send). Launch grants made here: delete from public.entitlements where note = 'plans v2: features in use';
--   alter table public.entitlements drop constraint entitlements_kind_check,
--     add constraint entitlements_kind_check check (kind in ('event_pass', 'pro'));  -- only if no new kinds were granted

-- 1. Entitlements: the new kinds -----------------------------------------------------------------------------------
alter table public.entitlements add column if not exists qty int check (qty is null or qty > 0);
alter table public.entitlements add column if not exists item text check (item is null or char_length(item) <= 60);
alter table public.entitlements drop constraint if exists entitlements_kind_check;
alter table public.entitlements add constraint entitlements_kind_check check (kind in
  ('event_pass', 'standard', 'pro_event', 'pro', 'photos', 'photos_more', 'photos_extend', 'design_pack'));

-- The active entitlements of one event: its own, plus the owner's account-wide `pro`.
create or replace function public.supra_event_ents(p_event uuid) returns setof public.entitlements
language sql stable security definer set search_path = public as $$
  select x.*
    from public.events e
    join public.entitlements x
      on x.status = 'active' and x.starts_at <= now() and (x.ends_at is null or x.ends_at > now())
     and ((x.kind = 'pro' and x.owner = e.owner) or (x.kind <> 'pro' and x.event_id = e.id))
   where e.id = p_event
$$;

-- 'business', 'pro', 'standard' or null (free). Add-ons alone don't make a wedding paid: the free limit stays.
create or replace function public.supra_event_plan(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when bool_or(kind = 'pro') then 'business'
              when bool_or(kind = 'pro_event') then 'pro'
              when bool_or(kind in ('event_pass', 'standard')) then 'standard' end
    from public.supra_event_ents(p_event)
$$;

-- 2. What a wedding has -------------------------------------------------------------------------------------------
create or replace function public.supra_event_features(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl text := coalesce(public.supra_event_plan(p_event), 'free'); paid boolean; top boolean;
        ph boolean; more int; ext int; packs jsonb; d date;
begin
  paid := pl <> 'free';
  top := pl in ('pro', 'business');
  select coalesce(bool_or(kind = 'photos'), false),
         coalesce(sum(qty) filter (where kind = 'photos_more'), 0),
         count(*) filter (where kind = 'photos_extend'),
         coalesce(jsonb_agg(distinct item) filter (where kind = 'design_pack' and item is not null), '[]'::jsonb)
    into ph, more, ext, packs
    from public.supra_event_ents(p_event);
  select event_date into d from public.events where id = p_event;
  return jsonb_strip_nulls(jsonb_build_object(
    'plan', pl,
    'replies', paid,                 -- coming or not, meals, parts of the day, plus-ones
    'families', paid,                -- family links (G6)
    'personLinks', paid,             -- a link for each person (GP2)
    'looks', paid,                   -- guests change their character's colours (GP3)
    'designs', case when top then 'all' when paid then 'standard' else 'basic' end,
    'packs', case when top then '"all"'::jsonb else packs end,
    'animated', top,                 -- the animated invitation opening (X2)
    'mark', case when top then 'none' when paid then 'small' else 'full' end,
    'photos', ph,
    'photoCap', case when ph then 2000 + more end,
    'photosUntil', case when ph and d is not null then d + 30 + 90 * ext end));
end $$;

create or replace function public.supra_has(p_event uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((public.supra_event_features(p_event)->>p_feature)::boolean, false)
$$;

revoke all on function public.supra_event_ents(uuid) from public, anon, authenticated;
revoke all on function public.supra_event_plan(uuid) from public, anon, authenticated;
revoke all on function public.supra_event_features(uuid) from public, anon, authenticated;
revoke all on function public.supra_has(uuid, text) from public, anon, authenticated;

-- For the planner: 011's {plan, limit, guests} plus features. plan is free | standard | pro | business.
create or replace function public.event_access(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d jsonb; f jsonb;
begin
  select data into d from public.events where id = p_event and owner = auth.uid();
  if not found then raise exception 'not found' using errcode = '42501'; end if;
  f := public.supra_event_features(p_event);
  return jsonb_strip_nulls(jsonb_build_object('plan', f->>'plan', 'guests', public.supra_guest_count(d),
           'limit', case when f->>'plan' = 'free' then public.supra_free_guest_limit() end, 'features', f));
end $$;
revoke all on function public.event_access(uuid) from public, anon;
grant execute on function public.event_access(uuid) to authenticated;

-- 3. Granting (SQL editor today; the bank callback later). Not callable through the API. ---------------------------
--   select public.supra_grant('<event id>', 'standard', 'grant', 'manual-2026-010', 79);
--   select public.supra_grant('<event id>', 'photos', 'grant', 'manual-2026-011', 69);
--   select public.supra_grant('<event id>', 'photos_more', 'grant', 'manual-2026-012', 29, 2000);
--   select public.supra_grant('<event id>', 'design_pack', 'grant', 'manual-2026-013', 19, null, 'garden');
-- Returns the new row's id, or null when the payment reference was used already.
create or replace function public.supra_grant(p_event uuid, p_kind text, p_source text, p_ref text, p_amount numeric,
                                              p_qty int default null, p_item text default null) returns uuid
language plpgsql volatile security definer set search_path = public as $$
declare o uuid; r uuid;
begin
  if p_kind not in ('standard', 'pro_event', 'photos', 'photos_more', 'photos_extend', 'design_pack') then
    raise exception 'unknown kind %', p_kind using errcode = '22023';
  end if;
  if p_kind = 'photos_more' and coalesce(p_qty, 0) <= 0 then raise exception 'photos_more needs qty' using errcode = '22023'; end if;
  if p_kind = 'design_pack' and coalesce(p_item, '') = '' then raise exception 'design_pack needs item' using errcode = '22023'; end if;
  select owner into o from public.events where id = p_event;
  if not found then raise exception 'no such event' using errcode = '22023'; end if;
  insert into public.entitlements (owner, event_id, kind, source, amount_gel, payment_ref, qty, item)
  values (o, p_event, p_kind, p_source, p_amount, p_ref, p_qty, p_item)
  on conflict (payment_ref) do nothing
  returning id into r;
  return r;
end $$;
revoke all on function public.supra_grant(uuid, text, text, text, numeric, int, text) from public, anon, authenticated;

-- 4. Nobody loses what worked yesterday -----------------------------------------------------------------------------
insert into public.entitlements (owner, event_id, kind, source, note)
select e.owner, e.id, 'standard', 'launch', 'plans v2: features in use'
  from public.events e
 where public.supra_event_plan(e.id) is null
   and (exists (select 1 from public.invites i where i.event_id = e.id)
        or exists (select 1 from public.family_links l where l.event_id = e.id))
   and not exists (select 1 from public.entitlements x where x.event_id = e.id and x.note = 'plans v2: features in use');

-- 5. One free wedding per account ------------------------------------------------------------------------------------
create or replace function public.supra_is_sample(d jsonb) returns boolean
language sql immutable as $$ select coalesce(d#>>'{event,sample}', '') = 'true' $$;

create or replace function public.supra_one_free_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.supra_is_sample(new.data) then return new; end if;
  if exists (select 1 from public.events o
              where o.owner = new.owner and o.id <> new.id and o.deleted_at is null
                and not public.supra_is_sample(o.data)
                and public.supra_event_plan(o.id) is null) then
    raise exception 'free event used' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.supra_one_free_guard() from public, anon, authenticated;
drop trigger if exists events_one_free on public.events;
create trigger events_one_free before insert on public.events
  for each row execute function public.supra_one_free_guard();

-- 6. Replies need Standard (015's rsvp_get with `replies`; 016's rsvp_answer with the check) -------------------------
create or replace function public.rsvp_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.invites; e public.events; dl timestamptz; mem jsonb; who text;
begin
  select * into i from public.invites where token = p_token and not revoked;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  dl := public.supra_rsvp_deadline(e.id);
  select coalesce(jsonb_agg(jsonb_build_object('id', m.gid, 'name', g->>'name') || public.supra_look(g) order by m.ord), '[]'::jsonb)
    into mem
    from unnest(i.members) with ordinality as m(gid, ord)
    cross join lateral (select e.data->'guests'->m.gid as g) gg
   where g is not null;
  who := case when e.data#>>'{event,partsWho}' = 'couple' then 'couple' else 'guests' end;
  return jsonb_strip_nulls(jsonb_build_object(
    'status', 'ok',
    'event', jsonb_build_object('name', e.data#>'{event,name}', 'date', e.data#>'{event,date}', 'type', e.data#>'{event,type}',
                                'palette', e.data#>'{event,palette}', 'lang', e.data#>'{event,lang}',
                                'startsAt', e.starts_at, 'venue', e.venue_name, 'mapUrl', e.venue_map_url,
                                'parts', public.supra_parts(e.data, case when who = 'couple' then i.parts end),
                                'partsWho', who),
    'invite', jsonb_build_object('name', i.name, 'lang', i.lang, 'extraAllowed', i.extra_allowed, 'members', mem,
                                 'answer', i.answer, 'answeredAt', i.answered_at),
    'replies', public.supra_has(e.id, 'replies'),
    'deadline', dl,
    'closed', not e.rsvp_open or (dl is not null and now() >= dl)));
end $$;
revoke all on function public.rsvp_get(text) from public;
grant execute on function public.rsvp_get(text) to anon, authenticated;

create or replace function public.rsvp_answer(p_token text, p_answer jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.invites; e public.events; dl timestamptz; ids text[];
begin
  select * into i from public.invites where token = p_token and not revoked for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  -- P1: without Standard the invitation shows the day but takes no replies (the page has no buttons)
  if not public.supra_has(e.id, 'replies') then return public.rsvp_get(p_token); end if;
  dl := public.supra_rsvp_deadline(e.id);
  if not e.rsvp_open or (dl is not null and now() >= dl) then
    return public.rsvp_get(p_token) || jsonb_build_object('status', 'closed');
  end if;
  if (select count(*) from public.invite_log where invite_id = i.id and by = 'guest' and at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('status', 'rate_limited', 'retry_after', 3600);
  end if;
  if pg_column_size(p_answer) > 16384 then raise exception 'answer too large' using errcode = '22023'; end if;
  ids := array(select x->>'id' from jsonb_array_elements(public.supra_parts(e.data,
                 case when e.data#>>'{event,partsWho}' = 'couple' then i.parts end)) x);
  perform public.supra_answer_parts(p_answer, ids);
  perform set_config('supra.rsvp_by', 'guest', true);
  update public.invites set answer = p_answer where id = i.id;
  perform set_config('supra.rsvp_by', '', true);
  return public.rsvp_get(p_token);
end $$;
revoke all on function public.rsvp_answer(text, jsonb) from public;
grant execute on function public.rsvp_answer(text, jsonb) to anon, authenticated;

-- 7. Family links need Standard (017's family_get / family_send: without it a link answers "closed") -----------------
create or replace function public.family_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare l public.family_links; e public.events; names jsonb; n int;
begin
  select * into l from public.family_links where token = p_token;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = l.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id', f.id, 'name', f.name,
           'group', nullif(f.group_name, ''), 'hh', nullif(f.hh, ''), 'status', f.status)) order by f.sent_at, f.name), '[]'::jsonb),
         count(*)
    into names, n
    from public.family_names f where f.link_id = l.id;
  return jsonb_strip_nulls(jsonb_build_object(
    'status', case when l.open and public.supra_has(e.id, 'families') then 'ok' else 'closed' end,
    'event', jsonb_build_object('name', e.data#>'{event,name}', 'date', e.data#>'{event,date}',
                                'lang', e.data#>'{event,lang}', 'palette', e.data#>'{event,palette}'),
    'link', jsonb_build_object('label', nullif(l.label, ''), 'side', nullif(l.side, '')),
    'names', names,
    'left', greatest(0, 150 - n)));
end $$;
revoke all on function public.family_get(text) from public;
grant execute on function public.family_get(text) to anon, authenticated;

create or replace function public.family_send(p_token text, p_names jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l public.family_links; e public.events; x jsonb; nm text; grp text; hh text; n int; added int := 0;
begin
  select * into l from public.family_links where token = p_token for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = l.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  if not l.open or not public.supra_has(e.id, 'families') then
    return public.family_get(p_token) || jsonb_build_object('status', 'closed');
  end if;
  if jsonb_typeof(p_names) is distinct from 'array' or jsonb_array_length(p_names) > 150 then
    raise exception 'names must be a list of up to 150' using errcode = '22023';
  end if;
  -- 30 sends per hour per link
  if l.send_window is not null and l.send_window > now() - interval '1 hour' then
    if l.send_count >= 30 then return jsonb_build_object('status', 'rate_limited', 'retry_after', 3600); end if;
    update public.family_links set send_count = send_count + 1 where id = l.id;
  else
    update public.family_links set send_window = now(), send_count = 1 where id = l.id;
  end if;
  select count(*) into n from public.family_names where link_id = l.id;
  for x in select value from jsonb_array_elements(p_names) loop
    if jsonb_typeof(x) <> 'object' then raise exception 'each name must be an object' using errcode = '22023'; end if;
    nm := public.supra_family_norm(x->>'name');
    grp := left(public.supra_family_norm(x->>'group'), 60);
    hh := left(public.supra_family_norm(x->>'hh'), 40);
    if nm = '' then continue; end if;
    if char_length(nm) > 80 then raise exception 'a name is up to 80 letters' using errcode = '22023'; end if;
    if exists (select 1 from public.family_names where link_id = l.id and lower(name) = lower(nm)) then continue; end if;
    if n >= 150 then
      return public.family_get(p_token) || jsonb_build_object('status', 'full', 'added', added);
    end if;
    insert into public.family_names (link_id, event_id, name, group_name, hh, sent_at)
    values (l.id, l.event_id, nm, grp, hh, clock_timestamp());
    n := n + 1;
    added := added + 1;
  end loop;
  return public.family_get(p_token) || jsonb_build_object('added', added);
end $$;
revoke all on function public.family_send(text, jsonb) from public;
grant execute on function public.family_send(text, jsonb) to anon, authenticated;

-- New family links need Standard (the planner shows the lock; this stops hand-made requests).
create or replace function public.supra_family_plan_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.supra_has(new.event_id, 'families') then raise exception 'standard required' using errcode = 'P0001'; end if;
  return new;
end $$;
revoke all on function public.supra_family_plan_guard() from public, anon, authenticated;
drop trigger if exists family_links_plan_guard on public.family_links;
create trigger family_links_plan_guard before insert on public.family_links
  for each row execute function public.supra_family_plan_guard();
