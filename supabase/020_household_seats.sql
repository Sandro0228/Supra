-- Migration 020 (GP1): the invitation page shows each household where they sit, once the couple say seating is
-- ready. Run after 019, in the Supabase SQL editor. Safe to run twice.
--
-- What changes
--   * The couple tick "Seating is ready" in the planner's Invitations tab; it is kept in the plan as
--     `data.event.seatsReady` (true), so nobody sees a half-made plan.
--   * rsvp_get(token) then also returns `seats`: for each seated member of the household and each plus-one the
--     couple already added to the plan (`data.rsvpExtra`, set by the planner's invApply), their name, table index and
--     name, seat number (none when the couple seat by table, `seatMode` = 'table') and, only when the couple show
--     tablemates on the guest page (`show_tablemates`), the names of the others at that table (not this household).
--   * Nothing else about other guests is sent: no meals, groups, allergies, notes or ids of other guests.
--   * Seats are shown on every plan (the public guest page shows them on Free too).
--
-- Rollback
--   drop function if exists public.supra_household_seats(jsonb, text[], boolean);
--   then re-run section 6's rsvp_get from 018.

-- 1. The seats of some guests of a plan --------------------------------------------------------------------------
create or replace function public.supra_household_seats(p_data jsonb, p_ids text[], p_mates boolean) returns jsonb
language sql immutable set search_path = public as $$
  with seated as (
    select (ti - 1)::int as tidx, t->>'name' as tname, (si - 1)::int as sidx, s #>> '{}' as gid,
           p_data->'guests'->(s #>> '{}') as gu
      from jsonb_array_elements(case when jsonb_typeof(p_data->'tables') = 'array' then p_data->'tables' else '[]' end)
             with ordinality as x(t, ti),
           jsonb_array_elements(case when jsonb_typeof(t->'seats') = 'array' then t->'seats' else '[]' end)
             with ordinality as z(s, si)
     where jsonb_typeof(s) = 'string'
       and jsonb_typeof(p_data->'guests'->(s #>> '{}')) = 'object')
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', h.gid, 'name', h.gu->>'name', 'table', h.tidx, 'tableName', h.tname,
           'seat', case when coalesce(p_data#>>'{event,seatMode}', 'seat') = 'table' then null else h.sidx + 1 end,
           'mates', case when p_mates then
                      (select coalesce(jsonb_agg(o.gu->>'name' order by o.sidx), '[]'::jsonb)
                         from seated o where o.tidx = h.tidx and o.sidx <> h.sidx and not (o.gid = any(p_ids))) end))
         order by array_position(p_ids, h.gid), h.tidx, h.sidx), '[]'::jsonb)
    from seated h
   where h.gid = any(p_ids)
$$;
revoke all on function public.supra_household_seats(jsonb, text[], boolean) from public, anon, authenticated;

-- 2. rsvp_get: 018's version plus `seats` ------------------------------------------------------------------------
create or replace function public.rsvp_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.invites; e public.events; dl timestamptz; mem jsonb; who text; ids text[]; seats jsonb;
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
  -- GP1: where the household sits, once the couple say seating is ready (plus-ones the planner already added)
  if e.data#>>'{event,seatsReady}' = 'true' then
    ids := i.members || coalesce(array(
      select x.k from jsonb_each(case when jsonb_typeof(e.data->'rsvpExtra') = 'object' then e.data->'rsvpExtra' else '{}'::jsonb end) as x(k, v)
       where jsonb_typeof(x.v) = 'object' and x.v->>'inv' = i.id::text order by x.k), '{}');
    seats := public.supra_household_seats(e.data, ids, e.show_tablemates);
  end if;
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
    'seats', seats,
    'deadline', dl,
    'closed', not e.rsvp_open or (dl is not null and now() >= dl)));
end $$;
revoke all on function public.rsvp_get(text) from public;
grant execute on function public.rsvp_get(text) to anon, authenticated;
