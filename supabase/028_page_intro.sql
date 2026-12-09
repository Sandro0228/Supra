-- Migration 028 (X2c): the animated invitation on guests' invitation pages. Run after 027, in the Supabase SQL
-- editor. Safe to run twice.
--
-- What changes
--   * page_intro(token): for a household's or a person's invitation link (not the find-my-seat page, which guests
--     open at the venue), the opening's scene to play ('dawn'), or null. Only when the wedding has Pro
--     (018's features.animated) and the couple haven't turned it off (`data.event.introOff` = true); otherwise null,
--     and the page opens as before: guests never see a lock. Turned-off links, turned-off invitations and trashed
--     weddings get null too. It says nothing else about the wedding.
--   * Whether a guest has already seen it is kept on their phone (localStorage), never on the server.
--
-- Rollback
--   drop function if exists public.page_intro(text);

create or replace function public.page_intro(p_token text) returns text
language plpgsql stable security definer set search_path = public as $$
declare ev uuid; off_ boolean;
begin
  if p_token is null or length(p_token) < 8 or length(p_token) > 64 then return null; end if;
  select i.event_id into ev from public.guest_links l join public.invites i on i.id = l.invite_id
   where l.token = p_token and not l.revoked and not i.revoked;
  if ev is null then
    select i.event_id into ev from public.invites i where i.token = p_token and not i.revoked;
  end if;
  if ev is null then return null; end if;
  select coalesce(e.data#>>'{event,introOff}' = 'true', false) into off_
    from public.events e where e.id = ev and e.deleted_at is null;
  if off_ is null or off_ then return null; end if;
  if not coalesce((public.supra_event_features(ev)->>'animated')::boolean, false) then return null; end if;
  return 'dawn';
end $$;
revoke all on function public.page_intro(text) from public;
grant execute on function public.page_intro(text) to anon, authenticated;
