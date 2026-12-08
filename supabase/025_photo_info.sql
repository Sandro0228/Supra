-- Migration 025 (PH2a): what a guest page needs to know about the photo wall. Run after 024, in the Supabase SQL
-- editor. Safe to run twice.
--
-- What changes
--   * photo_info(token, device): for a household link, a person link or the published guest page (with the phone's
--     device key), whether to show the camera and when, without making an upload slot:
--       {status: 'none'}                                  no photo wall (or no wedding date): guests see nothing
--       {status: 'soon',   opens, closes}                 before 08:00 on the wedding day (Tbilisi)
--       {status: 'open',   opens, closes, sent, limit, left, full}
--                                                         sent: this guest's photos so far; left: how many more
--                                                         they may send; full: the album has no room
--       {status: 'closed', opens, closes}                 from 03:00 the next night
--       {status: 'unavailable'}                           unknown or turned-off link, trashed wedding
--     Guests never learn the plan or the price: without the add-on the answer is just 'none'.
--   * supra_photo_per(event): each guest's share (200, or `data.event.photoPer`, 1–2000), as supra_photo_new counts it.
--
-- Rollback
--   drop function if exists public.photo_info(text, text), public.supra_photo_per(uuid);

create or replace function public.supra_photo_per(p_event uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(1, least(2000, coalesce(case when e.data#>>'{event,photoPer}' ~ '^\d{1,4}$'
                                               then (e.data#>>'{event,photoPer}')::int end, 200)))
    from public.events e where e.id = p_event
$$;
revoke all on function public.supra_photo_per(uuid) from public, anon, authenticated;

create or replace function public.photo_info(p_token text, p_device text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare w jsonb := public.supra_photo_who(p_token, p_device); ev uuid; f jsonb; d date; win tstzrange;
        per int; sent int; used int; inalbum int; now_ timestamptz := public.supra_now();
        live constant interval := interval '2 hours';
begin
  if w is null then return jsonb_build_object('status', 'unavailable'); end if;
  ev := (w->>'event')::uuid;
  f := public.supra_event_features(ev);
  select event_date into d from public.events where id = ev;
  if not coalesce((f->>'photos')::boolean, false) or d is null then return jsonb_build_object('status', 'none'); end if;
  win := public.supra_photo_window(d);
  if now_ < lower(win) then
    return jsonb_build_object('status', 'soon', 'opens', lower(win), 'closes', upper(win));
  end if;
  if now_ >= upper(win) then
    return jsonb_build_object('status', 'closed', 'opens', lower(win), 'closes', upper(win));
  end if;
  per := public.supra_photo_per(ev);
  -- counted as photo_begin counts them: ready photos and uploads under way (pending, under two hours old)
  select count(*) filter (where state = 'ready'),
         count(*) filter (where state = 'ready' or (state = 'pending' and created_at > now() - live))
    into sent, used
    from public.photos where event_id = ev and who_key = w->>'key';
  select count(*) into inalbum from public.photos
   where event_id = ev and (state = 'ready' or (state = 'pending' and created_at > now() - live));
  return jsonb_build_object('status', 'open', 'opens', lower(win), 'closes', upper(win), 'sent', sent,
                            'limit', per, 'left', greatest(0, per - used),
                            'full', inalbum >= coalesce((f->>'photoCap')::int, 0));
end $$;
revoke all on function public.photo_info(text, text) from public;
grant execute on function public.photo_info(text, text) to anon, authenticated;
