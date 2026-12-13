-- Migration 032: testing mode. While it is on, every wedding of every account has everything: the Pro plan with every
-- design pack, the animated invitation and no "Made with Supra", no guest limit, and the photo wall (2000 photos, kept
-- 30 days after the wedding). Nothing is granted or paid: entitlements stay as they are, so turning it off puts every
-- wedding back on the plan it really has.
-- Run after 031, in the Supabase SQL editor. Safe to run twice (it switches testing mode on).
--
-- Turn testing mode off (after testing):  update public.supra_settings set value = 'false' where key = 'all_features';
-- Turn it on again:                        update public.supra_settings set value = 'true'  where key = 'all_features';
-- Is it on?                                select public.supra_testing();
--
-- Rollback: turn it off as above, or remove it entirely:
--   re-run 018's supra_event_plan and supra_event_features (sections 1 and 2), then
--   drop function if exists public.supra_testing(); drop table if exists public.supra_settings;

create table if not exists public.supra_settings (
  key   text primary key,
  value jsonb not null
);
alter table public.supra_settings enable row level security;   -- no policies and no grants: SQL editor only
revoke all on public.supra_settings from anon, authenticated;

insert into public.supra_settings (key, value) values ('all_features', 'true')
  on conflict (key) do update set value = 'true';

create or replace function public.supra_testing() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true'::jsonb from public.supra_settings where key = 'all_features'), false)
$$;
revoke all on function public.supra_testing() from public, anon, authenticated;

-- 018's plan, with testing mode on top: Pro for every wedding (account-wide Pro is 'business', the same features).
create or replace function public.supra_event_plan(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when public.supra_testing() then 'pro'
              when bool_or(kind = 'pro') then 'business'
              when bool_or(kind = 'pro_event') then 'pro'
              when bool_or(kind in ('event_pass', 'standard')) then 'standard' end
    from public.supra_event_ents(p_event)
$$;

-- 018's features; only the photo wall changes: on in testing mode.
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
  ph := ph or public.supra_testing();
  select event_date into d from public.events where id = p_event;
  return jsonb_strip_nulls(jsonb_build_object(
    'plan', pl,
    'replies', paid,
    'families', paid,
    'personLinks', paid,
    'looks', paid,
    'designs', case when top then 'all' when paid then 'standard' else 'basic' end,
    'packs', case when top then '"all"'::jsonb else packs end,
    'animated', top,
    'mark', case when top then 'none' when paid then 'small' else 'full' end,
    'photos', ph,
    'photoCap', case when ph then 2000 + more end,
    'photosUntil', case when ph and d is not null then d + 30 + 90 * ext end));
end $$;
revoke all on function public.supra_event_plan(uuid) from public, anon, authenticated;
revoke all on function public.supra_event_features(uuid) from public, anon, authenticated;
