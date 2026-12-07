-- Migration 022 (GP3a): guests choose the colours of their own character. Run after 021, in the Supabase SQL editor.
-- Safe to run twice.
--
-- What changes
--   * guest_looks: one row per guest of a wedding with the colours they chose ({hairColor, beardColor, outfitColor},
--     only the planner's own palettes). Kept apart from the plan so guests never write into events.data (the planner
--     saves with a version check, 010): the planner applies new choices in one undoable step (GP3c) and sets
--     `applied_at`. Owner-only (RLS): read, set applied_at, delete; nobody inserts directly.
--   * look_set(person token, look): from a person link (021) only, for a member or a plus-one already in the plan.
--     Needs Standard (`looks`) and the couple not having turned it off (`data.event.looksOff` = true). Only hair,
--     beard and clothes colours from the palettes (no clothes colour for a gown or tuxedo); never skin, eyes,
--     hairstyle or outfit, and never for the couple. An empty look takes the choice back. 30 changes an hour per guest. Answers {status: ok, look} or
--     unavailable | later (a plus-one not in the plan yet) | locked | off | rate_limited.
--   * rsvp_get draws members with their chosen colours until the planner has applied them, and tells a person link
--     whether it may change colours (`person.colors`).
--
-- Rollback
--   drop function if exists public.look_set(text, jsonb), public.supra_look_now(uuid, text, jsonb),
--     public.supra_colors_open(public.events, text), public.supra_look_palette(), public.supra_guest_look_guard();
--   drop table if exists public.guest_looks;
--   then re-run rsvp_get from 021.

-- 1. The palettes (keep in step with OPT.hairColor and OPT.outfitColor in js/core.js) -------------------------------
create or replace function public.supra_look_palette() returns jsonb
language sql immutable set search_path = public as $$
  select jsonb_build_object(
    'hairColor', '["#1E1916","#3A2618","#6A4226","#9C6430","#D2AE6B","#B4472C","#9B9792","#ECE6DA"]'::jsonb,
    'beardColor', '["#1E1916","#3A2618","#6A4226","#9C6430","#D2AE6B","#B4472C","#9B9792","#ECE6DA"]'::jsonb,
    'outfitColor', '["#1E2A3D","#2A2A2C","#4A5568","#6B4E3D","#6F8F72","#B4506F","#E2A9BA","#8E7CC3","#3D7EA6","#E3C066","#F4F0E6","#9C3F3A"]'::jsonb)
$$;
revoke all on function public.supra_look_palette() from public, anon, authenticated;

-- 2. The table ------------------------------------------------------------------------------------------------------
create table if not exists public.guest_looks (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events(id) on delete cascade,
  gid           text not null check (char_length(gid) between 1 and 64),
  look          jsonb not null default '{}'::jsonb check (jsonb_typeof(look) = 'object'),
  updated_at    timestamptz not null default now(),
  applied_at    timestamptz,
  window_start  timestamptz not null default now(),
  changes       int not null default 0,
  unique (event_id, gid)
);
alter table public.guest_looks enable row level security;
drop policy if exists "owner reads guest looks" on public.guest_looks;
create policy "owner reads guest looks" on public.guest_looks for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
drop policy if exists "owner marks guest looks" on public.guest_looks;
create policy "owner marks guest looks" on public.guest_looks for update to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
drop policy if exists "owner deletes guest looks" on public.guest_looks;
create policy "owner deletes guest looks" on public.guest_looks for delete to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
revoke all on public.guest_looks from anon, authenticated;
grant select, delete on public.guest_looks to authenticated;
grant update (applied_at) on public.guest_looks to authenticated;

-- 3. What a guest may change, and how they look now ---------------------------------------------------------------
-- Colours are open for a guest of a Standard wedding, unless the couple turned them off; never for the couple.
-- (A gown or tuxedo is drawn without a clothes colour: look_set drops outfitColor for them.)
create or replace function public.supra_colors_open(e public.events, p_gid text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.supra_has(e.id, 'looks')
     and coalesce(e.data#>>'{event,looksOff}', '') <> 'true'
     and jsonb_typeof(e.data->'guests'->p_gid) = 'object'
     and coalesce(e.data->'guests'->p_gid->>'host', '') not in ('bride', 'groom')
$$;
revoke all on function public.supra_colors_open(public.events, text) from public, anon, authenticated;

-- 006's supra_look, with the colours a guest chose that the planner hasn't applied yet
create or replace function public.supra_look_now(p_event uuid, p_gid text, g jsonb) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when x.look is null then public.supra_look(g)
              else jsonb_set(public.supra_look(g), '{look}', (public.supra_look(g)->'look') || x.look) end
    from (select (select l.look from public.guest_looks l
                   where l.event_id = p_event and l.gid = p_gid and l.applied_at is null) as look) x
$$;
revoke all on function public.supra_look_now(uuid, text, jsonb) from public, anon, authenticated;

-- 4. A guest chooses their colours --------------------------------------------------------------------------------
create or replace function public.look_set(p_token text, p_look jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l public.guest_links; i public.invites; e public.events; p jsonb; pid text; pal jsonb := public.supra_look_palette();
        k text; v text; hit text; clean jsonb := '{}'::jsonb; r public.guest_looks;
begin
  select * into l from public.guest_links where token = p_token and not revoked;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into i from public.invites where id = l.invite_id and not revoked;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  p := public.supra_person(i, e.data, l);
  if p is null then return jsonb_build_object('status', 'unavailable'); end if;
  pid := p->>'id';
  if pid is null then return jsonb_build_object('status', 'later'); end if;
  if not public.supra_has(e.id, 'looks') then return jsonb_build_object('status', 'locked'); end if;
  if not public.supra_colors_open(e, pid) then return jsonb_build_object('status', 'off'); end if;
  if jsonb_typeof(p_look) is distinct from 'object' then raise exception 'look must be an object' using errcode = '22023'; end if;
  for k, v in select key, value #>> '{}' from jsonb_each(p_look) loop
    if not pal ? k then raise exception 'only hair, beard and clothes colours' using errcode = '22023'; end if;
    select c into hit from jsonb_array_elements_text(pal->k) c where upper(c) = upper(coalesce(v, '')) limit 1;
    if hit is null then raise exception 'not a palette colour' using errcode = '22023'; end if;
    clean := clean || jsonb_build_object(k, hit);
  end loop;
  if coalesce(e.data->'guests'->pid->'look'->>'outfit', '') in ('gown', 'tuxedo') then clean := clean - 'outfitColor'; end if;
  select * into r from public.guest_looks where event_id = e.id and gid = pid for update;
  if r.id is not null and r.window_start > now() - interval '1 hour' and r.changes >= 30 then
    return jsonb_build_object('status', 'rate_limited', 'retry_after', 3600);
  end if;
  if clean = '{}'::jsonb then
    delete from public.guest_looks where event_id = e.id and gid = pid;
    return jsonb_build_object('status', 'ok', 'look', '{}'::jsonb);
  end if;
  insert into public.guest_looks (event_id, gid, look, changes) values (e.id, pid, clean, 1)
  on conflict (event_id, gid) do update
     set look = excluded.look, updated_at = now(), applied_at = null,
         window_start = case when guest_looks.window_start > now() - interval '1 hour' then guest_looks.window_start else now() end,
         changes = case when guest_looks.window_start > now() - interval '1 hour' then guest_looks.changes + 1 else 1 end;
  return jsonb_build_object('status', 'ok', 'look', clean);
end $$;
revoke all on function public.look_set(text, jsonb) from public;
grant execute on function public.look_set(text, jsonb) to anon, authenticated;

-- 5. rsvp_get: 021's version, drawing chosen colours and saying whether a person may change them -------------------
create or replace function public.rsvp_get(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.invites; e public.events; l public.guest_links; p jsonb; pid text; dl timestamptz; mem jsonb; who text;
        ids text[]; seats jsonb; ans jsonb;
begin
  select * into i from public.invites where token = p_token and not revoked;
  if not found then
    select * into l from public.guest_links where token = p_token and not revoked;
    if not found then return jsonb_build_object('status', 'unavailable'); end if;
    select * into i from public.invites where id = l.invite_id and not revoked;
    if not found then return jsonb_build_object('status', 'unavailable'); end if;
  end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  if l.id is not null then
    p := public.supra_person(i, e.data, l);
    if p is null then return jsonb_build_object('status', 'unavailable'); end if;
    pid := p->>'id';
  end if;
  dl := public.supra_rsvp_deadline(e.id);
  select coalesce(jsonb_agg(jsonb_build_object('id', m.gid, 'name', g->>'name') || public.supra_look_now(e.id, m.gid, g) order by m.ord), '[]'::jsonb)
    into mem
    from unnest(i.members) with ordinality as m(gid, ord)
    cross join lateral (select e.data->'guests'->m.gid as g) gg
   where g is not null and (p is null or (p->>'kind' = 'member' and m.gid = pid));
  ans := i.answer;
  if p is not null then
    ans := case when i.answer is null then null
                when p->>'kind' = 'member' then
                  case when i.answer->'members' ? pid
                       then jsonb_build_object('members', jsonb_build_object(pid, i.answer->'members'->pid), 'extras', '[]'::jsonb) end
                when p ? 'extra' then jsonb_build_object('members', '{}'::jsonb, 'extras', jsonb_build_array(p->'extra')) end;
  end if;
  who := case when e.data#>>'{event,partsWho}' = 'couple' then 'couple' else 'guests' end;
  -- GP1 (020): where the household sits, once the couple say seating is ready; a person link shows only its person
  if e.data#>>'{event,seatsReady}' = 'true' then
    if p is null then
      ids := i.members || coalesce(array(
        select x.k from jsonb_each(case when jsonb_typeof(e.data->'rsvpExtra') = 'object' then e.data->'rsvpExtra' else '{}'::jsonb end) as x(k, v)
         where jsonb_typeof(x.v) = 'object' and x.v->>'inv' = i.id::text order by x.k), '{}');
    else
      ids := case when pid is null then '{}'::text[] else array[pid] end;
    end if;
    seats := public.supra_household_seats(e.data, ids, e.show_tablemates);
  end if;
  return jsonb_strip_nulls(jsonb_build_object(
    'status', 'ok',
    'event', jsonb_build_object('name', e.data#>'{event,name}', 'date', e.data#>'{event,date}', 'type', e.data#>'{event,type}',
                                'palette', e.data#>'{event,palette}', 'lang', e.data#>'{event,lang}',
                                'startsAt', e.starts_at, 'venue', e.venue_name, 'mapUrl', e.venue_map_url,
                                'parts', public.supra_parts(e.data, case when who = 'couple' then i.parts end),
                                'partsWho', who),
    'invite', jsonb_build_object('name', i.name, 'lang', i.lang,
                                 'extraAllowed', case when p is null then i.extra_allowed else 0 end, 'members', mem,
                                 'answer', ans, 'answeredAt', case when ans is not null then i.answered_at end),
    'person', case when p is not null then jsonb_build_object('kind', p->>'kind', 'name', p->>'name',
                'colors', pid is not null and public.supra_colors_open(e, pid)) end,
    'replies', public.supra_has(e.id, 'replies'),
    'seats', seats,
    'deadline', dl,
    'closed', not e.rsvp_open or (dl is not null and now() >= dl)));
end $$;
revoke all on function public.rsvp_get(text) from public;
grant execute on function public.rsvp_get(text) to anon, authenticated;
