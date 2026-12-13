-- Migration 031: signed-in couples may use their own events (row level security still allows only their own).
-- Run after 030, in the Supabase SQL editor. Safe to run twice.
--
-- Why: schema.sql never granted the table to `authenticated`; older Supabase projects (the live one) gave every new
-- table to anon and authenticated by default, so it worked there. Newer projects no longer do, and there a signed-in
-- couple got "permission denied for table events" (found on the test project, 2026-12-13): Your events didn't load,
-- and invites, family names and the rest failed too, since their policies look up events. Every other table the
-- pages use has its own grant already. In the live project this changes nothing.
--
-- Rollback: nothing to undo in a project that gave the table by default. Elsewhere:
--   revoke select, insert, update, delete on public.events from authenticated;

grant select, insert, update, delete on public.events to authenticated;
