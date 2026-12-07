-- Migration 019: "Made with Supra" on the guest pages by plan (roadmap P2b, docs/PLANS_V2.md). Run after
-- 018_plans_v2.sql. Safe to run twice.
--
-- page_mark(token) tells a guest page how to show the Supra mark in its footer: 'full' (Free), 'small' (Standard) or
-- 'none' (Pro and Business), from supra_event_features(). The token is any guest link: the guest page (events.slug),
-- an invitation (invites.token) or a family link (family_links.token). Unknown, turned-off and trashed links get
-- null, and the page keeps the full mark. It says nothing else about the wedding or its plan.
--
-- Rollback
--   drop function if exists public.page_mark(text);

create or replace function public.page_mark(p_token text) returns text
language plpgsql stable security definer set search_path = public as $$
declare ev uuid;
begin
  if p_token is null or length(p_token) < 8 or length(p_token) > 64 then return null; end if;
  select e.id into ev from public.events e where e.slug = p_token and e.deleted_at is null;
  if ev is null then
    select i.event_id into ev from public.invites i join public.events e on e.id = i.event_id
     where i.token = p_token and not i.revoked and e.deleted_at is null;
  end if;
  if ev is null then
    select l.event_id into ev from public.family_links l join public.events e on e.id = l.event_id
     where l.token = p_token and e.deleted_at is null;
  end if;
  if ev is null then return null; end if;
  return public.supra_event_features(ev)->>'mark';
end $$;
revoke all on function public.page_mark(text) from public;
grant execute on function public.page_mark(text) to anon, authenticated;
