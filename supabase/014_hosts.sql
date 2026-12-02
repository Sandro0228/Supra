-- Migration 014: the couple are hosts, not guests (roadmap H1b). Run after 013_versions.sql.
--
-- Since H1a the planner keeps the bride and groom in events.data->'guests' with "host": "bride" | "groom", so the
-- guest page still draws them at the head table (public_plan sends looks only). This migration makes the server
-- agree with the planner:
--   * supra_guest_count(d) no longer counts hosts. It decides when a free event is over its 40 guests (publishing
--     and new invitations are refused above it) and is shown as the guest count in event_access() and versions.
--   * supra_search() (behind find_seat on the guest page) no longer returns hosts, so typing the bride's name
--     doesn't reveal where she sits. Hosts still appear among their table's mates when tablemates are shown.
-- Both are "create or replace" with the same signatures, so grants and callers are unchanged. Safe to run twice.
--
-- Rollback: re-run the supra_guest_count function from 011_entitlements.sql and the supra_search function from
-- 007_name_skeleton.sql.

create or replace function public.supra_guest_count(d jsonb) returns int
language sql immutable as $$
  select case when jsonb_typeof(d->'guests') = 'object'
              then (select count(*)::int from jsonb_each(d->'guests') g
                     where coalesce(g.value->>'host', '') not in ('bride', 'groom'))
              else 0 end
$$;

create or replace function public.supra_search(p_event uuid, p_query text) returns jsonb
language plpgsql stable security definer set search_path = public, extensions as $$
declare e record; q text; qs text; ql text; k text; ks text; kl text; use_k boolean; n int; res jsonb; tbl_only boolean;
begin
  q := public.supra_norm(p_query);
  if char_length(replace(q, ' ', '')) < 3 then return jsonb_build_object('status', 'short', 'matches', '[]'::jsonb); end if;
  select data, lookup_mode, show_tablemates into e from public.events where id = p_event;
  if not found then return jsonb_build_object('status', 'none', 'matches', '[]'::jsonb); end if;
  tbl_only := coalesce(e.data#>>'{event,seatMode}', 'seat') = 'table';
  qs := regexp_replace(q, '^(\S+) (.+)$', '\2 \1');
  ql := replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_');
  k := public.supra_skel(q);
  ks := regexp_replace(k, '^(\S+) (.+)$', '\2 \1');
  kl := replace(replace(replace(k, '\', '\\'), '%', '\%'), '_', '\_');
  use_k := char_length(replace(k, ' ', '')) >= 3;
  with seated as (
    select (ti - 1)::int as tidx, t->>'name' as tname, (si - 1)::int as sidx, e.data->'guests'->(s #>> '{}') as gu,
           public.supra_norm(e.data->'guests'->(s #>> '{}')->>'name') as nn,
           public.supra_skel(e.data->'guests'->(s #>> '{}')->>'name') as sk
      from jsonb_array_elements(coalesce(e.data->'tables', '[]'::jsonb)) with ordinality as x(t, ti),
           jsonb_array_elements(coalesce(t->'seats', '[]'::jsonb)) with ordinality as z(s, si)
     where jsonb_typeof(s) = 'string' and e.data->'guests'->(s #>> '{}') is not null),
  hit as (
    select * from seated
     where coalesce(gu->>'host', '') not in ('bride', 'groom')   -- 014: the couple are not searchable
       and case when e.lookup_mode = 'exact' then nn = q or nn = qs or (use_k and (sk = k or sk = ks))
                else nn like ql || '%' or nn like '% ' || ql || '%'
                     or (use_k and (sk like kl || '%' or sk like '% ' || kl || '%')) end)
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
           'name', h.gu->>'name', 'look', public.supra_look(h.gu)->'look', 'kid', coalesce((h.gu->>'kid')::boolean, false),
           'table', h.tidx, 'tableName', h.tname, 'seat', case when tbl_only then null else h.sidx + 1 end,
           'mates', case when e.show_tablemates then
                      (select coalesce(jsonb_agg(o.gu->>'name' order by case when tbl_only then o.gu->>'name' end, o.sidx), '[]'::jsonb)
                         from seated o where o.tidx = h.tidx and o.sidx <> h.sidx) end)
         order by h.nn, h.tidx), '[]'::jsonb)
    into n, res from hit h;
  if n = 0 then return jsonb_build_object('status', 'none', 'matches', '[]'::jsonb); end if;
  if n > 5 then return jsonb_build_object('status', 'many', 'matches', '[]'::jsonb); end if;
  return jsonb_build_object('status', 'ok', 'matches', res);
end $$;
revoke all on function public.supra_search(uuid, text) from public, anon, authenticated;
