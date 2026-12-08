-- Migration 027 (X1c): the guests' pages wear the invitation card's design from a design pack. Run after 026, in the
-- Supabase SQL editor. Safe to run twice.
--
-- What changes
--   * The couple's choice is in the plan: `data.event.pageLook` (true = use the card's design on the guests' pages;
--     missing = not) and the design itself, `data.event.card.design` (F2d, X1a/X1b).
--   * page_look(token): for a household link, a person link or the published guest page, the design to draw at the
--     top of the page, or null. Only a design from a pack the wedding owns (018's features.packs: a list of pack ids,
--     or "all" on Pro); otherwise null, and the page looks as before: guests never see a lock or a price.
--     Unknown, turned-off and trashed links get null too. It says nothing else about the wedding.
--   * Which pack a design comes from is listed here (supra_pack_of): keep it in step with PACKS in js/packs.js.
--
-- Rollback
--   drop function if exists public.page_look(text), public.supra_pack_of(text);

create or replace function public.supra_pack_of(p_design text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_design in ('vine', 'ornament', 'pomegranate') then 'kartuli'
    when p_design in ('vineyard', 'rtveli', 'balcony') then 'saperavi'
  end
$$;
revoke all on function public.supra_pack_of(text) from public, anon, authenticated;

create or replace function public.page_look(p_token text) returns text
language plpgsql stable security definer set search_path = public as $$
declare ev uuid := public.supra_album_event(p_token); on_ boolean; design text; pack text; packs jsonb;
begin
  if ev is null then return null; end if;
  select coalesce(e.data#>>'{event,pageLook}' = 'true', false), e.data#>>'{event,card,design}' into on_, design
    from public.events e where e.id = ev;
  pack := public.supra_pack_of(design);
  if not on_ or pack is null then return null; end if;
  packs := public.supra_event_features(ev)->'packs';
  if packs = '"all"'::jsonb or (jsonb_typeof(packs) = 'array' and packs ? pack) then return design; end if;
  return null;
end $$;
revoke all on function public.page_look(text) from public;
grant execute on function public.page_look(text) to anon, authenticated;
