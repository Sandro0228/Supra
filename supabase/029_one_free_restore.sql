-- Migration 029 (Q1): the one free wedding per account (018) also holds when a wedding comes back from the trash or a
-- sample wedding stops being a sample. Run after 028, in the Supabase SQL editor. Safe to run twice.
--
-- Why
--   018 checks only new weddings. Trashing the free wedding, starting another one and then restoring the first gave
--   an account two free weddings; so did removing `event.sample` from a sample wedding's plan through the API.
--
-- What changes
--   * supra_one_free_guard() also runs on update: when deleted_at goes back to null (restore_event), or when the plan
--     loses `event.sample`, and the wedding has no plan of its own, another free wedding (not trashed, not a sample)
--     makes it refuse with 'free event used', as for a new wedding. Weddings with a plan are never stopped; saving a
--     plan that stays the same kind costs nothing (the check runs only on those two changes).
--   * Existing accounts that already have two free weddings keep them; nothing is moved or deleted.
--
-- Rollback
--   drop trigger if exists events_one_free_update on public.events;
--   (018's insert trigger and its function stay; re-running 018's function body restores the insert-only version.)

create or replace function public.supra_one_free_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    -- only a wedding coming back from the trash, or a sample becoming a real wedding
    if not ((old.deleted_at is not null and new.deleted_at is null)
            or (public.supra_is_sample(old.data) and not public.supra_is_sample(new.data))) then
      return new;
    end if;
    if new.deleted_at is not null or public.supra_event_plan(new.id) is not null then return new; end if;
  end if;
  if public.supra_is_sample(new.data) then return new; end if;
  if exists (select 1 from public.events o
              where o.owner = new.owner and o.id <> new.id and o.deleted_at is null
                and not public.supra_is_sample(o.data)
                and public.supra_event_plan(o.id) is null) then
    raise exception 'free event used' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.supra_one_free_guard() from public, anon, authenticated;
drop trigger if exists events_one_free_update on public.events;
create trigger events_one_free_update before update of deleted_at, data on public.events
  for each row execute function public.supra_one_free_guard();
