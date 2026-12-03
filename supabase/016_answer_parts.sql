-- Migration 016: guests say which parts of the day they will come to (roadmap T5). Run after 015_timetable.sql.
-- Safe to run twice.
--
-- When the couple let guests decide (events.data->'event'->'partsWho' is not 'couple') and the day has more than one
-- part, the invitation page asks each person who is coming which parts they will come to. The answer then carries
--   {members: {<guest id>: {coming, meal, parts: [part id, …]}}, extras: [{name, meal, parts: [part id, …]}], …}
-- An answer without "parts" (older answers, a one-part day, or the couple deciding) still means the whole day.
--   * supra_rsvp_clean (008's, same signature) keeps "parts" for people who are coming: distinct ids of up to 40
--     characters, at most 6. Not a list of text: refused for guests (22023), dropped when the couple edit.
--   * supra_answer_parts(answer, ids) checks a guest's answer against the parts this household can see: every id
--     must be one of them, and someone coming must pick at least one. rsvp_answer (009's plus this check) calls it.
--
-- Rollback
--   Re-run supra_rsvp_clean from 008_rsvp.sql and rsvp_answer from 009_trash.sql, then:
--     drop function if exists public.supra_answer_parts(jsonb, text[]), public.supra_clean_parts(jsonb, boolean);
--   Answers keep their "parts"; older code ignores them (the trigger's clean drops them at the next change).

-- 1. The answer's shape, with parts ------------------------------------------------------------------------------
create or replace function public.supra_clean_parts(v jsonb, p_strict boolean) returns jsonb
language plpgsql immutable set search_path = public as $$
declare out jsonb;
begin
  if v is null or jsonb_typeof(v) = 'null' then return null; end if;
  if jsonb_typeof(v) <> 'array' or exists (select 1 from jsonb_array_elements(v) x where jsonb_typeof(x) <> 'string') then
    if p_strict then raise exception 'parts must be a list of part ids' using errcode = '22023'; end if;
    return null;
  end if;
  select coalesce(jsonb_agg(id order by first), '[]'::jsonb) into out
    from (select x.value #>> '{}' as id, min(x.ord) as first
            from jsonb_array_elements(v) with ordinality as x(value, ord)
           where char_length(x.value #>> '{}') between 1 and 40
           group by 1
           order by 2
           limit 6) k;
  return out;
end $$;
revoke all on function public.supra_clean_parts(jsonb, boolean) from public, anon;
grant execute on function public.supra_clean_parts(jsonb, boolean) to authenticated;

create or replace function public.supra_rsvp_clean(p_members text[], p_extra int, a jsonb, p_strict boolean)
returns jsonb language plpgsql immutable set search_path = public as $$
declare
  meals constant text[] := array['', 'meat', 'fish', 'veg', 'vegan', 'kids'];
  m jsonb := '{}'::jsonb; ex jsonb := '[]'::jsonb; gid text; v jsonb; x jsonb; meal text; nm text; al text; msg text; n int := 0;
  one jsonb; pts jsonb;
begin
  if a is null then return null; end if;
  if jsonb_typeof(a) <> 'object' then raise exception 'answer must be an object' using errcode = '22023'; end if;
  if a ? 'members' and jsonb_typeof(a->'members') <> 'object' then raise exception 'members must be an object' using errcode = '22023'; end if;
  foreach gid in array p_members loop
    v := a->'members'->gid;
    if v is null or jsonb_typeof(v->'coming') is distinct from 'boolean' then
      if p_strict then raise exception 'every member needs coming yes or no' using errcode = '22023'; end if;
      continue;
    end if;
    meal := coalesce(v->>'meal', '');
    if not meal = any(meals) then raise exception 'unknown meal' using errcode = '22023'; end if;
    one := jsonb_build_object('coming', (v->>'coming')::boolean,
                              'meal', case when (v->>'coming')::boolean then meal else '' end);
    pts := case when (v->>'coming')::boolean then public.supra_clean_parts(v->'parts', p_strict) end;
    if pts is not null then one := one || jsonb_build_object('parts', pts); end if;
    m := m || jsonb_build_object(gid, one);
  end loop;
  if a ? 'extras' and jsonb_typeof(a->'extras') <> 'null' then
    if jsonb_typeof(a->'extras') <> 'array' then raise exception 'extras must be a list' using errcode = '22023'; end if;
    if p_strict and jsonb_array_length(a->'extras') > p_extra then
      raise exception 'too many extra guests' using errcode = '22023';
    end if;
    for x in select value from jsonb_array_elements(a->'extras') loop
      exit when n >= p_extra;
      nm := btrim(regexp_replace(coalesce(x->>'name', ''), '\s+', ' ', 'g'));
      if nm = '' or char_length(nm) > 80 then raise exception 'extra guest needs a name (up to 80 letters)' using errcode = '22023'; end if;
      meal := coalesce(x->>'meal', '');
      if not meal = any(meals) then raise exception 'unknown meal' using errcode = '22023'; end if;
      one := jsonb_build_object('name', nm, 'meal', meal);
      pts := public.supra_clean_parts(x->'parts', p_strict);
      if pts is not null then one := one || jsonb_build_object('parts', pts); end if;
      ex := ex || jsonb_build_array(one);
      n := n + 1;
    end loop;
  end if;
  al := btrim(coalesce(a->>'allergies', ''));
  msg := btrim(coalesce(a->>'message', ''));
  if char_length(al) > 500 then raise exception 'allergies too long' using errcode = '22023'; end if;
  if char_length(msg) > 1000 then raise exception 'message too long' using errcode = '22023'; end if;
  return jsonb_build_object('members', m, 'extras', ex, 'allergies', al, 'message', msg);
end $$;
revoke all on function public.supra_rsvp_clean(text[], int, jsonb, boolean) from public, anon;
grant execute on function public.supra_rsvp_clean(text[], int, jsonb, boolean) to authenticated;

-- 2. A guest may pick only parts their household can see, and at least one when coming --------------------------------
create or replace function public.supra_answer_parts(a jsonb, ids text[]) returns void
language plpgsql immutable set search_path = public as $$
declare v jsonb;
begin
  if jsonb_typeof(a) <> 'object' then return; end if;   -- the shape check reports it
  for v in
    select value from jsonb_each(case when jsonb_typeof(a->'members') = 'object' then a->'members' else '{}'::jsonb end)
    union all
    select value from jsonb_array_elements(case when jsonb_typeof(a->'extras') = 'array' then a->'extras' else '[]'::jsonb end)
  loop
    if jsonb_typeof(v) <> 'object' or jsonb_typeof(v->'parts') is distinct from 'array' then continue; end if;
    if (v ? 'coming') and (v->>'coming') is distinct from 'true' then continue; end if;   -- not coming: parts are dropped
    if exists (select 1 from jsonb_array_elements(v->'parts') p where not ((p #>> '{}') = any(ids))) then
      raise exception 'unknown part of the day' using errcode = '22023';
    end if;
    if jsonb_array_length(v->'parts') = 0 then
      raise exception 'choose at least one part of the day' using errcode = '22023';
    end if;
  end loop;
end $$;
revoke all on function public.supra_answer_parts(jsonb, text[]) from public, anon;
grant execute on function public.supra_answer_parts(jsonb, text[]) to authenticated;

-- 3. rsvp_answer: 009's, plus the parts check against what this household sees (as rsvp_get shows it) ----------------
create or replace function public.rsvp_answer(p_token text, p_answer jsonb) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.invites; e public.events; dl timestamptz; ids text[];
begin
  select * into i from public.invites where token = p_token and not revoked for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  select * into e from public.events where id = i.event_id;
  if e.deleted_at is not null then return jsonb_build_object('status', 'unavailable'); end if;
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
