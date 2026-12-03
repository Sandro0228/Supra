-- Migration 015: the day timetable on invitation links (roadmap T2). Run after 014_hosts.sql. Safe to run twice.
--
-- Since T1 the planner keeps the parts of the wedding day (church, civil registration, reception…) in the plan, as
-- events.data->'event'->'parts' = [{id, name, time, place, map}], and who decides who goes where as
-- events.data->'event'->'partsWho' = 'guests' (default: everyone sees every part) | 'couple' (each household sees
-- only the parts it is invited to). This migration lets invited households see them:
--   * invites gain "parts": the ids of the parts this household is invited to; null = every part. Only the owner
--     can read or change it, like the rest of the row (RLS unchanged).
--   * supra_parts(data, invited) is what guests may see of the timetable: id, name, time, place, and the map link
--     only when it is https (at most 500 characters); the first 6 parts, text cut to the planner's limits, parts with
--     neither a name nor a place left out. Nothing else from the plan.
--   * rsvp_get (same as 009 otherwise) returns event.parts and event.partsWho. When the couple decide, a household
--     sees only its own parts (every part while invites.parts is null). rsvp_answer returns rsvp_get, so it follows.
-- The planner works the same before and after this runs; guests see the timetable once it has run (T3 draws it).
--
-- Rollback
--   Re-run the rsvp_get function from 009_trash.sql, then:
--     drop function if exists public.supra_parts(jsonb, text[]);
--   The invites.parts column can stay (older code ignores it), or: alter table public.invites drop column if exists parts;

-- 1. Which parts a household is invited to ----------------------------------------------------------------------
alter table public.invites add column if not exists parts text[];
do $$ begin
  alter table public.invites add constraint invites_parts_len
    check (parts is null or (cardinality(parts) <= 6 and char_length(array_to_string(parts, '')) <= 240));
exception when duplicate_object then null; end $$;

-- 2. What guests may see of the timetable --------------------------------------------------------------------------
create or replace function public.supra_parts(d jsonb, invited text[]) returns jsonb
language sql immutable set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
           'id', left(p->>'id', 40),
           'name', nullif(left(btrim(coalesce(p->>'name', '')), 60), ''),
           'time', case when p->>'time' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then p->>'time' end,
           'place', nullif(left(btrim(coalesce(p->>'place', '')), 200), ''),
           'map', case when p->>'map' ~ '^https://\S+$' and char_length(p->>'map') <= 500 then p->>'map' end))
         order by v.ord), '[]'::jsonb)
    from (select x.p, x.ord   -- the plan's first six parts with an id and a name or place
            from jsonb_array_elements(case when jsonb_typeof(d#>'{event,parts}') = 'array' then d#>'{event,parts}' else '[]'::jsonb end)
                 with ordinality as x(p, ord)
           where jsonb_typeof(x.p) = 'object'
             and coalesce(x.p->>'id', '') <> ''
             and (btrim(coalesce(x.p->>'name', '')) <> '' or btrim(coalesce(x.p->>'place', '')) <> '')
           order by x.ord
           limit 6) v(p, ord)
   where invited is null or v.p->>'id' = any(invited)
$$;
revoke all on function public.supra_parts(jsonb, text[]) from public, anon;
grant execute on function public.supra_parts(jsonb, text[]) to authenticated;

-- 3. The invitation link shows the timetable (009's rsvp_get plus parts and partsWho) --------------------------------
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
    'deadline', dl,
    'closed', not e.rsvp_open or (dl is not null and now() >= dl)));
end $$;
revoke all on function public.rsvp_get(text) from public;
grant execute on function public.rsvp_get(text) to anon, authenticated;
