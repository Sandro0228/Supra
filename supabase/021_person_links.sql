-- Migration 021 (GP2a): a link for each person. Run after 020, in the Supabase SQL editor. Safe to run twice.
--
-- What changes
--   * guest_links: one personal link per household member or plus-one (token made by the server, like invitations).
--     Owner-only (RLS): the couple can read them, turn them off (`revoked`) or delete them; nobody inserts directly.
--   * person_link(household token, member id | plus-one name): the household's page asks for a person's link. Needs
--     Standard (`personLinks`); answers {status: ok, token} (the same link again if one exists), `off` (the couple
--     turned it off), `locked` (no Standard), `unknown` (not in this household), `full` (40 links) or `unavailable`.
--     A plus-one is matched by name (the Latin skeleton, as in search), so the link works as soon as the household
--     names them, and once the planner adds them as a guest (`data.rsvpExtra`) it shows their seat too.
--   * rsvp_get(token) also opens person links: that one person only (`person`: kind member | extra, name), never the
--     rest of the household, its allergies or message. Seats (020) only theirs.
--   * rsvp_answer(token, answer) with a member's link changes only that member's coming / meal / parts; the rest of
--     the household's answer stays. A plus-one's link can't answer (`readonly`): the household names its plus-ones.
--   * Invitations: an answer can now leave members unanswered (a person answered for themselves first). Such a
--     household stays `pending` until someone is coming or everyone has answered; the log counts person answers as
--     the guests'.
--   * page_mark(token) (019) also answers for person links.
--   * rotate_person_link(link): a new link for the same person (owner).
--
-- Rollback
--   drop function if exists public.person_link(text, text, text), public.rotate_person_link(uuid),
--     public.supra_person(public.invites, jsonb, public.guest_links), public.supra_guest_link_guard();
--   drop table if exists public.guest_links;
--   then re-run supra_invite_guard and supra_invite_log from 008, rsvp_answer from 018, rsvp_get from 020 and
--   page_mark from 019.

-- 1. The table ------------------------------------------------------------------------------------------------------
create table if not exists public.guest_links (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  invite_id   uuid not null references public.invites(id) on delete cascade,
  token       text not null unique,
  gid         text check (gid is null or char_length(gid) between 1 and 64),
  extra_name  text check (extra_name is null or char_length(extra_name) between 1 and 80),
  revoked     boolean not null default false,
  created_at  timestamptz not null default now(),
  check ((gid is null) <> (extra_name is null))
);
create index if not exists guest_links_event_idx on public.guest_links (event_id);
create unique index if not exists guest_links_member_uq on public.guest_links (invite_id, gid) where gid is not null;
create unique index if not exists guest_links_extra_uq on public.guest_links (invite_id, public.supra_skel(extra_name))
  where extra_name is not null;

alter table public.guest_links enable row level security;
drop policy if exists "owner reads person links" on public.guest_links;
create policy "owner reads person links" on public.guest_links for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
drop policy if exists "owner changes person links" on public.guest_links;
create policy "owner changes person links" on public.guest_links for update to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
drop policy if exists "owner deletes person links" on public.guest_links;
create policy "owner deletes person links" on public.guest_links for delete to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
revoke all on public.guest_links from anon, authenticated;
grant select, delete on public.guest_links to authenticated;
grant update (revoked) on public.guest_links to authenticated;

-- Server-made token and event; who a link is for never changes. The token changes only in rotate_person_link.
create or replace function public.supra_guest_link_guard() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if tg_op = 'INSERT' then
    new.token := public.supra_new_token();
    new.created_at := now();
    new.event_id := (select event_id from public.invites where id = new.invite_id);
  else
    if new.token is distinct from old.token and coalesce(current_setting('supra.owner_fn', true), '') <> 'on' then
      raise exception 'the person link changes only with rotate_person_link' using errcode = '42501';
    end if;
    if (new.event_id, new.invite_id, new.gid, new.extra_name, new.created_at)
       is distinct from (old.event_id, old.invite_id, old.gid, old.extra_name, old.created_at) then
      raise exception 'a person link always stays with its person' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.supra_guest_link_guard() from public, anon, authenticated;
drop trigger if exists guest_links_guard on public.guest_links;
create trigger guest_links_guard before insert or update on public.guest_links
  for each row execute function public.supra_guest_link_guard();

-- 2. Who a link is for, today -----------------------------------------------------------------------------------------
-- {kind: member | extra, id (the guest, once in the plan), name, extra (the household's answer for a plus-one)} or
-- null when the person is no longer part of the household.
create or replace function public.supra_person(i public.invites, d jsonb, l public.guest_links) returns jsonb
language plpgsql stable set search_path = public as $$
declare ex jsonb; g text;
begin
  if l.gid is not null then
    if not (l.gid = any(i.members)) or jsonb_typeof(d->'guests'->l.gid) is distinct from 'object' then return null; end if;
    return jsonb_build_object('kind', 'member', 'id', l.gid, 'name', d->'guests'->l.gid->>'name');
  end if;
  select x into ex from jsonb_array_elements(case when jsonb_typeof(i.answer->'extras') = 'array' then i.answer->'extras' else '[]' end) x
   where public.supra_skel(x->>'name') = public.supra_skel(l.extra_name) limit 1;
  select r.k into g from jsonb_each(case when jsonb_typeof(d->'rsvpExtra') = 'object' then d->'rsvpExtra' else '{}' end) as r(k, v)
   where jsonb_typeof(r.v) = 'object' and r.v->>'inv' = i.id::text and public.supra_skel(r.v->>'name') = public.supra_skel(l.extra_name)
     and jsonb_typeof(d->'guests'->r.k) = 'object'
   order by r.k limit 1;
  if ex is null and g is null then return null; end if;
  return jsonb_strip_nulls(jsonb_build_object('kind', 'extra', 'id', g,
           'name', coalesce(d->'guests'->g->>'name', ex->>'name', l.extra_name), 'extra', ex));
end $$;
revoke all on function public.supra_person(public.invites, jsonb, public.guest_links) from public, anon, authenticated;

-- 3. The household asks for a person's link ---------------------------------------------------------------------------
create or replace function public.person_link(p_token text, p_member text default null, p_extra text default null) returns jsonb
language plpgsql volatile security definer set search_path = public, extensions as $$
declare i public.invites; e public.events; l public.guest_links; nm text;
begin
  select * into i from public.invites where token = p_token and not revoked for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  if not public.supra_has(e.id, 'personLinks') then return jsonb_build_object('status', 'locked'); end if;
  if (p_member is null) = (p_extra is null) then raise exception 'one person: a member or a plus-one' using errcode = '22023'; end if;
  if p_member is not null then
    if not (p_member = any(i.members)) or jsonb_typeof(e.data->'guests'->p_member) is distinct from 'object' then
      return jsonb_build_object('status', 'unknown');
    end if;
    select * into l from public.guest_links where invite_id = i.id and gid = p_member;
  else
    select x->>'name' into nm
      from jsonb_array_elements(case when jsonb_typeof(i.answer->'extras') = 'array' then i.answer->'extras' else '[]' end) x
     where public.supra_skel(x->>'name') = public.supra_skel(p_extra) limit 1;
    if nm is null or public.supra_skel(nm) = '' then return jsonb_build_object('status', 'unknown'); end if;
    select * into l from public.guest_links where invite_id = i.id and extra_name is not null
       and public.supra_skel(extra_name) = public.supra_skel(nm);
  end if;
  if l.id is not null then
    if l.revoked then return jsonb_build_object('status', 'off'); end if;
    return jsonb_build_object('status', 'ok', 'token', l.token);
  end if;
  if (select count(*) from public.guest_links where invite_id = i.id) >= 40 then return jsonb_build_object('status', 'full'); end if;
  insert into public.guest_links (invite_id, event_id, token, gid, extra_name)
  values (i.id, i.event_id, '', p_member, nm) returning * into l;
  return jsonb_build_object('status', 'ok', 'token', l.token);
end $$;
revoke all on function public.person_link(text, text, text) from public;
grant execute on function public.person_link(text, text, text) to anon, authenticated;

-- New link for the same person (the old one stops working at once). Returns the new token.
create or replace function public.rotate_person_link(p_link uuid) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare tok text;
begin
  if not exists (select 1 from public.guest_links l join public.events e on e.id = l.event_id
                  where l.id = p_link and e.owner = auth.uid()) then
    raise exception 'not found' using errcode = '42501';
  end if;
  perform set_config('supra.owner_fn', 'on', true);
  update public.guest_links set token = public.supra_new_token() where id = p_link returning token into tok;
  perform set_config('supra.owner_fn', '', true);
  return tok;
end $$;
revoke all on function public.rotate_person_link(uuid) from public, anon;
grant execute on function public.rotate_person_link(uuid) to authenticated;

-- 4. Invitations: partial answers stay pending; person answers count as the guests' --------------------------------
create or replace function public.supra_invite_guard() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if tg_op = 'INSERT' then
    new.token := public.supra_new_token();
    new.created_at := now();
    new.answered_at := null;
  else
    if new.token is distinct from old.token and coalesce(current_setting('supra.owner_fn', true), '') <> 'on' then
      raise exception 'the invitation link changes only with rotate_invite_link' using errcode = '42501';
    end if;
    if new.event_id is distinct from old.event_id then
      raise exception 'an invitation cannot move to another event' using errcode = '42501';
    end if;
  end if;
  new.members := coalesce((select array_agg(distinct m) from unnest(new.members) m where m is not null and m <> ''), '{}');
  new.answer := public.supra_rsvp_clean(new.members, new.extra_allowed, new.answer,
                                        coalesce(current_setting('supra.rsvp_by', true), '') = 'guest');
  new.coming_count := coalesce((select count(*) from jsonb_each(new.answer->'members') j where (j.value->>'coming')::boolean), 0)
                      + coalesce(jsonb_array_length(new.answer->'extras'), 0);
  new.state := case when new.answer is null then 'pending'
                    when new.coming_count > 0 then 'coming'
                    when exists (select 1 from unnest(new.members) m where not (new.answer->'members') ? m) then 'pending'
                    else 'declined' end;
  if new.answer is not null and (tg_op = 'INSERT' or new.answer is distinct from old.answer) then
    new.answered_at := now();
  end if;
  new.updated_at := now();
  return new;
end $$;

create or replace function public.supra_invite_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.answer is not null and (tg_op = 'INSERT' or new.answer is distinct from old.answer
                                 or new.coming_count is distinct from old.coming_count) then
    insert into public.invite_log (invite_id, event_id, by, state_before, state_after, coming_before, coming_after)
    values (new.id, new.event_id,
            case when coalesce(current_setting('supra.rsvp_by', true), '') in ('guest', 'person') then 'guest' else 'couple' end,
            case when tg_op = 'UPDATE' then old.state end, new.state,
            case when tg_op = 'UPDATE' then old.coming_count end, new.coming_count);
  end if;
  return null;
end $$;
revoke all on function public.supra_invite_log() from public, anon, authenticated;

-- 5. rsvp_get: 020's version, also for person links ----------------------------------------------------------------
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
  select coalesce(jsonb_agg(jsonb_build_object('id', m.gid, 'name', g->>'name') || public.supra_look(g) order by m.ord), '[]'::jsonb)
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
    'person', case when p is not null then jsonb_build_object('kind', p->>'kind', 'name', p->>'name') end,
    'replies', public.supra_has(e.id, 'replies'),
    'seats', seats,
    'deadline', dl,
    'closed', not e.rsvp_open or (dl is not null and now() >= dl)));
end $$;
revoke all on function public.rsvp_get(text) from public;
grant execute on function public.rsvp_get(text) to anon, authenticated;

-- 6. rsvp_answer: 018's version; a member's link answers only for that member --------------------------------------
create or replace function public.rsvp_answer(p_token text, p_answer jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.invites; e public.events; l public.guest_links; p jsonb; pid text; v jsonb; dl timestamptz; ids text[];
begin
  select * into i from public.invites where token = p_token and not revoked for update;
  if not found then
    select * into l from public.guest_links where token = p_token and not revoked;
    if not found then return jsonb_build_object('status', 'unavailable'); end if;
    select * into i from public.invites where id = l.invite_id and not revoked for update;
    if not found then return jsonb_build_object('status', 'unavailable'); end if;
  end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  if l.id is not null then
    p := public.supra_person(i, e.data, l);
    if p is null then return jsonb_build_object('status', 'unavailable'); end if;
  end if;
  -- P1: without Standard the invitation shows the day but takes no replies (the page has no buttons)
  if not public.supra_has(e.id, 'replies') then return public.rsvp_get(p_token); end if;
  dl := public.supra_rsvp_deadline(e.id);
  if not e.rsvp_open or (dl is not null and now() >= dl) then
    return public.rsvp_get(p_token) || jsonb_build_object('status', 'closed');
  end if;
  if p is not null and p->>'kind' <> 'member' then
    return public.rsvp_get(p_token) || jsonb_build_object('status', 'readonly');
  end if;
  if (select count(*) from public.invite_log where invite_id = i.id and by = 'guest' and at > now() - interval '1 hour') >= 20 then
    return jsonb_build_object('status', 'rate_limited', 'retry_after', 3600);
  end if;
  if pg_column_size(p_answer) > 16384 then raise exception 'answer too large' using errcode = '22023'; end if;
  ids := array(select x->>'id' from jsonb_array_elements(public.supra_parts(e.data,
                 case when e.data#>>'{event,partsWho}' = 'couple' then i.parts end)) x);
  if p is null then
    perform public.supra_answer_parts(p_answer, ids);
    perform set_config('supra.rsvp_by', 'guest', true);
    update public.invites set answer = p_answer where id = i.id;
  else
    -- the same shape as the household's answer; only this member's part is read
    pid := p->>'id';
    v := case when jsonb_typeof(p_answer) = 'object' and jsonb_typeof(p_answer->'members') = 'object' then p_answer->'members'->pid end;
    if v is null or jsonb_typeof(v) <> 'object' or jsonb_typeof(v->'coming') is distinct from 'boolean' then
      raise exception 'say coming yes or no' using errcode = '22023';
    end if;
    perform public.supra_answer_parts(jsonb_build_object('members', jsonb_build_object(pid, v)), ids);
    perform set_config('supra.rsvp_by', 'person', true);
    update public.invites
       set answer = jsonb_set(coalesce(i.answer, '{"members": {}, "extras": []}'::jsonb)
                              || jsonb_build_object('members', coalesce(i.answer->'members', '{}'::jsonb)), array['members', pid], v)
     where id = i.id;
  end if;
  perform set_config('supra.rsvp_by', '', true);
  return public.rsvp_get(p_token);
end $$;
revoke all on function public.rsvp_answer(text, jsonb) from public;
grant execute on function public.rsvp_answer(text, jsonb) to anon, authenticated;

-- 7. page_mark (019) for person links too ---------------------------------------------------------------------------
create or replace function public.page_mark(p_token text) returns text
language plpgsql stable security definer set search_path = public as $$
declare ev uuid;
begin
  if p_token is null or length(p_token) < 8 or length(p_token) > 64 then return null; end if;
  select e.id into ev from public.events e where e.slug = p_token and e.deleted_at is null;
  if ev is null then select i.event_id into ev from public.invites i join public.events e on e.id = i.event_id
     where i.token = p_token and not i.revoked and e.deleted_at is null; end if;
  if ev is null then select l.event_id into ev from public.family_links l join public.events e on e.id = l.event_id
     where l.token = p_token and e.deleted_at is null; end if;
  if ev is null then select g.event_id into ev from public.guest_links g join public.invites i on i.id = g.invite_id
     join public.events e on e.id = g.event_id
     where g.token = p_token and not g.revoked and not i.revoked and e.deleted_at is null; end if;
  if ev is null then return null; end if;
  return public.supra_event_features(ev)->>'mark';
end $$;
revoke all on function public.page_mark(text) from public;
grant execute on function public.page_mark(text) to anon, authenticated;
