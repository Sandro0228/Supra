-- Migration 017: families add their own guests through a link (roadmap G6a). Run after 016_answer_parts.sql.
-- Safe to run twice.
--
-- The couple make links for relatives ("Bride's parents", "Aunt Nana"); whoever has a link types or pastes names on a
-- family page (/f/<token>, G6c). The names wait for the couple, who add them to the plan or not (G6d).
--   * family_links: one row per link (label, side, optional group, open or turned off). Only the event's owner can
--     read or change it (RLS). The server makes the 128-bit token; it changes only through rotate_family_link.
--   * family_names: the names a link sent, each waiting, added or declined. Only the owner can read them, change their
--     status or delete them; nobody inserts directly: names arrive only through family_send.
--   * Families (anon) call only family_get(token), family_send(token, names) and family_withdraw(token, id). They see
--     the event's name and date, the link's label and the names *this link* sent with their status: never the couple's
--     guest list and never another link's names.
--   * Limits: up to 150 names per link (withdrawn names free their place), names up to 80 letters, 30 sends per hour
--     per link. A turned-off link or a trashed event stops taking names.
--   * Keep time: names stay (so families see what happened to them) until 90 days after the wedding, then
--     supra_purge_family_names() deletes them (schedule it daily with pg_cron, like supra_purge_rsvp_contacts).
-- Nothing here touches events.data: names reach the plan only when the couple add them in the planner.
--
-- Rollback
--   drop table if exists public.family_names, public.family_links;
--   drop function if exists public.family_get(text), public.family_send(text, jsonb), public.family_withdraw(text, uuid),
--     public.rotate_family_link(uuid), public.supra_purge_family_names(), public.supra_family_link_guard(),
--     public.supra_family_name_guard(), public.supra_family_norm(text);

-- 1. Tables --------------------------------------------------------------------------------------------------------
create table if not exists public.family_links (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  token       text not null unique,
  label       text not null default '' check (char_length(label) <= 80),
  side        text not null default '' check (side in ('', 'bride', 'groom', 'both')),
  group_name  text not null default '' check (char_length(group_name) <= 60),
  open        boolean not null default true,
  created_at  timestamptz not null default now(),
  send_window timestamptz,
  send_count  int not null default 0
);
create index if not exists family_links_event_idx on public.family_links (event_id);

create table if not exists public.family_names (
  id          uuid primary key default gen_random_uuid(),
  link_id     uuid not null references public.family_links(id) on delete cascade,
  event_id    uuid not null references public.events(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  group_name  text not null default '' check (char_length(group_name) <= 60),
  hh          text not null default '' check (char_length(hh) <= 40),
  status      text not null default 'waiting' check (status in ('waiting', 'added', 'declined')),
  sent_at     timestamptz not null default now(),
  decided_at  timestamptz
);
create index if not exists family_names_link_idx on public.family_names (link_id, sent_at);
create index if not exists family_names_event_idx on public.family_names (event_id, status);

alter table public.family_links enable row level security;
alter table public.family_names enable row level security;
revoke all on public.family_links, public.family_names from anon, authenticated;
grant select, insert, update, delete on public.family_links to authenticated;
grant select, update, delete on public.family_names to authenticated;     -- no insert: only family_send adds names

drop policy if exists "owner manages family links" on public.family_links;
create policy "owner manages family links" on public.family_links for all to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));
drop policy if exists "owner manages family names" on public.family_names;
create policy "owner manages family names" on public.family_names for all to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner = (select auth.uid())));

-- 2. Guards: the server makes tokens; rows can't move to another event or link ----------------------------------------
create or replace function public.supra_family_link_guard() returns trigger
language plpgsql set search_path = public, extensions as $$
begin
  if tg_op = 'INSERT' then
    new.token := public.supra_new_token();
    new.created_at := now();
    new.send_window := null;
    new.send_count := 0;
  else
    if new.token is distinct from old.token and coalesce(current_setting('supra.owner_fn', true), '') <> 'on' then
      raise exception 'the family link changes only with rotate_family_link' using errcode = '42501';
    end if;
    if new.event_id is distinct from old.event_id then
      raise exception 'a family link cannot move to another event' using errcode = '42501';
    end if;
    new.created_at := old.created_at;
  end if;
  new.label := btrim(regexp_replace(new.label, '\s+', ' ', 'g'));
  new.group_name := btrim(regexp_replace(new.group_name, '\s+', ' ', 'g'));
  return new;
end $$;
drop trigger if exists family_links_guard on public.family_links;
create trigger family_links_guard before insert or update on public.family_links
  for each row execute function public.supra_family_link_guard();

-- The couple change only a name's status (or delete it); when it was decided is the server's.
create or replace function public.supra_family_name_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  new.link_id := old.link_id;
  new.event_id := old.event_id;
  new.sent_at := old.sent_at;
  if new.status is distinct from old.status then
    new.decided_at := case when new.status = 'waiting' then null else now() end;
  else
    new.decided_at := old.decided_at;
  end if;
  return new;
end $$;
drop trigger if exists family_names_guard on public.family_names;
create trigger family_names_guard before update on public.family_names
  for each row execute function public.supra_family_name_guard();
revoke all on function public.supra_family_link_guard(), public.supra_family_name_guard() from public, anon, authenticated;

-- 3. Family functions (anon) ------------------------------------------------------------------------------------------
create or replace function public.supra_family_norm(s text) returns text
language sql immutable set search_path = public as $$
  select btrim(regexp_replace(coalesce(s, ''), '\s+', ' ', 'g'))
$$;
revoke all on function public.supra_family_norm(text) from public, anon;
grant execute on function public.supra_family_norm(text) to authenticated;

-- status: unavailable | closed | ok. Only this link's own names, newest last.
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
    'status', case when l.open then 'ok' else 'closed' end,
    'event', jsonb_build_object('name', e.data#>'{event,name}', 'date', e.data#>'{event,date}',
                                'lang', e.data#>'{event,lang}', 'palette', e.data#>'{event,palette}'),
    'link', jsonb_build_object('label', nullif(l.label, ''), 'side', nullif(l.side, '')),
    'names', names,
    'left', greatest(0, 150 - n)));
end $$;
revoke all on function public.family_get(text) from public;
grant execute on function public.family_get(text) to anon, authenticated;

-- p_names: [{name, group?, hh?}, …]. Names already sent by this link (same letters, any case) are skipped.
-- status: unavailable | closed | rate_limited | full | ok (with family_get's payload and "added": how many were new).
-- A malformed list raises 22023; the page checks before sending, so that only happens to hand-made requests.
create or replace function public.family_send(p_token text, p_names jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l public.family_links; e public.events; x jsonb; nm text; grp text; hh text; n int; added int := 0;
begin
  select * into l from public.family_links where token = p_token for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = l.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  if not l.open then return public.family_get(p_token) || jsonb_build_object('status', 'closed'); end if;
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
    -- clock_timestamp, not now(): names sent together keep the order they were typed in
    insert into public.family_names (link_id, event_id, name, group_name, hh, sent_at)
    values (l.id, l.event_id, nm, grp, hh, clock_timestamp());
    n := n + 1;
    added := added + 1;
  end loop;
  return public.family_get(p_token) || jsonb_build_object('added', added);
end $$;
revoke all on function public.family_send(text, jsonb) from public;
grant execute on function public.family_send(text, jsonb) to anon, authenticated;

-- A family takes back a name the couple haven't decided on yet. Returns family_get.
create or replace function public.family_withdraw(p_token text, p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare l public.family_links; e public.events;
begin
  select * into l from public.family_links where token = p_token;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = l.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
  if l.open then
    delete from public.family_names where id = p_id and link_id = l.id and status = 'waiting';
  end if;
  return public.family_get(p_token);
end $$;
revoke all on function public.family_withdraw(text, uuid) from public;
grant execute on function public.family_withdraw(text, uuid) to anon, authenticated;

-- 4. Owner functions ----------------------------------------------------------------------------------------------------
-- New link for the same family (the old one stops working at once). Returns the new token.
create or replace function public.rotate_family_link(p_link uuid) returns text
language plpgsql volatile security definer set search_path = public, extensions as $$
declare tok text;
begin
  if not exists (select 1 from public.family_links l join public.events e on e.id = l.event_id
                  where l.id = p_link and e.owner = auth.uid()) then
    raise exception 'not found' using errcode = '42501';
  end if;
  perform set_config('supra.owner_fn', 'on', true);
  update public.family_links set token = public.supra_new_token() where id = p_link returning token into tok;
  perform set_config('supra.owner_fn', '', true);
  return tok;
end $$;
revoke all on function public.rotate_family_link(uuid) from public, anon;
grant execute on function public.rotate_family_link(uuid) to authenticated;

-- Daily (pg_cron): names sent by families are deleted 90 days after the wedding.
create or replace function public.supra_purge_family_names() returns int
language plpgsql volatile security definer set search_path = public as $$
declare n int;
begin
  delete from public.family_names f using public.events e
   where e.id = f.event_id and coalesce(e.starts_at, e.event_date::timestamptz) < now() - interval '90 days';
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.supra_purge_family_names() from public, anon, authenticated;
