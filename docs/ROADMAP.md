# Supra — path to a commercially ready product

This document is updated as work lands. Section 0 is the current status and the backlog; the rest is the original
plan, findings and risk register.

## 0. Status and what's next (2026-12-13)

The product is built: everything in Plans v2 (`docs/PLANS_V2.md`) has landed, migrations `schema.sql` and `002`–`032`
have all been run in Supabase, and 486 browser tests and the SQL tests pass in CI (Chromium, Firefox, WebKit). The
agreed order from here: make it solid, test it (the owner, then friends), then launch (`docs/PLANS_V2.md` section 8).

### Next, in small steps (one PR each)
- **Q1** ✅ (2026-12-09) **bug hunt before testing with friends**: plus-ones' keys on the invitation page, hiding and marking more than 100 photos or family names at once (batched), the guests' album after its links expire, and a second free wedding restored from the trash (migration `029`).
- **Q2** ✅ (2026-12-09) **a test guide for the owner** (`docs/TESTING.md`, `tools/test_project.py`): a checklist to try every plan on a separate test Supabase project (never the live one): a wedding on each plan granted in the SQL editor, the guest links on a phone, photos on a pretend wedding day. Reused for friends.
- **E1 bank checkout** ✅ built, switched off (2026-12-10; design `docs/PAYMENTS.md`): E1a orders and the server's prices (migration `030`, run), E1b the Edge Functions `checkout` and `bank-callback` with Bank of Georgia (`supabase/functions/_shared/pay.js`), E1c Pay buttons in the plans panel and the way back from the bank (`js/pay.js`), E1d payments on the Account page, pricing, terms and privacy. Standard → Pro costs the 20 ₾ difference (owner, 2026-12-09). **Switching on** waits for the merchant account (below): deploy both functions (`bank-callback` with `--no-verify-jwt`), set their secrets, pay 1 ₾ in the bank's test environment (check the receipt's amount and currency fields), then `payments: true` in `config.js`. Open: whether packs bought before Pro count towards the upgrade (suggested no); an accountant on invoices and VAT.
- **Q3** ✅ (2026-12-13) **found while setting up the test project**: newer Supabase projects don't give new tables to signed-in users, so `events` needed its own grant (migration `031`; the live project already had it). The owner chose to test on the live project instead, with **testing mode** (migration `032`, on): every wedding of every account has Pro and the photo wall, without granting anything. A presentation of every feature was made for the owner.

### Waiting on the owner
- `supportEmail` in `config.js` (how to buy a plan until online payment exists), and `operator` (who runs Supra and from where, for the privacy page and the terms).
- pg_cron schedules for `supra_purge_trash()`, `supra_purge_rsvp_contacts()`, `supra_purge_family_names()` and the daily call to the `purge-photos` Edge Function (with `x-purge-secret`); deploy `purge-photos` and `album-photos` (`--no-verify-jwt`).
- A Bank of Georgia (suggested) or TBC merchant account with test credentials, Apple Pay and Google Pay (E1); then the secrets `PAY_BANK`, `BOG_CLIENT_ID`, `BOG_CLIENT_SECRET`, `BOG_PUBLIC_KEY`, `SITE_URL` (`supabase secrets set`, never in code or chat).
- **Before launch: turn testing mode off** (`update public.supra_settings set value = 'false' where key = 'all_features';` in the SQL editor), or every wedding stays free with every feature.
- At launch, after testing with friends: the Supabase Pro plan (needed for photo storage), the domain and an email service (`docs/PLANS_V2.md` section 8).

### Later
- **G7 Photo of a handwritten list** read into names, and **F2e** AI-suggested card wordings: both need an AI service and have a running cost.
- **Business plan** for halls and planners: after launch, shaped with them.
- Email reminders (the album's deletion, RSVP deadlines): once the email service exists.

### Done
Foundations (before 2026-11-26):
- **Privacy and sharing (P0A):** server-made guest links, draft/publish/revoke/rotate, privacy presets, organiser preview, backoff, counts-only telemetry (006); Latin/Georgian name matching (007).
- **RSVP (008):** one link per household, answers flow into the plan.
- **Safety (P0B, P1D):** trash with 30-day restore (009); saving from two tabs never overwrites newer work (010); version history with restore points (013).
- **Plans and account (P0B):** free up to 40 guests, event pass 79 ₾, Pro 99 ₾/month, pricing page, launch passes (011); account page and privacy page (012).
- **Big weddings (P1B):** partial redraws, one Tab stop per table, table search with zoom; dots when zoomed far out (C3) and a minimap (C4).
- **Safer import (P1C):** preview, column mapping, duplicates, seats, Georgian CSV.
- **Redesign, direction A** ("a calm table, warm guests"), nine steps: shared theme, sentence-case labels, the guest's seat reveal, RSVP thank-you, landing, event cards with ⋯ menu, planner top bar, selection toolbar, pricing/account/privacy.

Signed-in home (2026-11-26 → 12-02):
- Account menu behind an initials button; greeting, the next wedding and its one next step; a checklist with a progress ring and invitation replies on each card; recent replies and quick actions (copy link, place cards, invitations); a sample wedding to explore (A4); the feast painting above the greeting.

Planner (2026-11-27 → 12-02):
- **Side counts in words (B1, R11):** "Bride 7 · Groom 7" next to the colour dots.
- **Guest filters (C1):** without a seat, bride's/groom's side, group, allergies, combined with the guest search.
- **List view (C2):** "Plan / List"; the plan as tables of guests (seat, side, group, role, meal, allergies) with the same selecting and seating as the drawing.
- **Seating rules list (C5):** every rule in words, broken first with where the guests sit now, "Show me"; the top-bar warning opens the rules.
- **Several guests at once (C6):** checkboxes in the list view and a bar to set side, group or meal, seat them at a table, move them to unseated or remove them; Shift/Ctrl/Cmd-click or Shift+Enter on the drawn plan; "Pick all" on search and filter results.
- **Removing guests** also takes them out of their RSVP invitations (an unanswered invitation left empty is deleted).

The couple and the wedding party (H1, H2):
- **H1a** new plans start with the bride and groom as hosts in the middle of the head table, named from the event name and editable in the Event panel; they can't be removed or moved off it and don't count as guests, can't be picked and get no invitation, but are drawn, eat and get place cards. **H1b** migration 014: the server's free-limit count and `find_seat` skip them (run in Supabase on 2026-12-02). **H1c** older plans are asked once whether their gown-and-tuxedo pair at the head table is the couple.
- **H2a** a Role on each guest (best man / სიძის მეჯვარე, maid of honour / პატარძლის მეჯვარე, bridesmaid, groomsman), shown above the name tag and in the list view; the couple's tags say Bride / Groom. **H2b** "Seat the wedding party" puts them beside the couple, each on their side's half. **H2c** a Role column in the import, Supra's own Excel export and the template.

Easy guest list (G):
- **G1** guest-list template (Excel with dropdowns, CSV; en and ka) that imports with no column mapping, offered on an empty Guests panel, under Add guests and in the import dialog.
- **G2** quick list typing: `# heading` lines set the group (and side), "Giorgi & Ana Kapanadze" adds a couple, "+ wife" / "+1" a partner, each pair one household (`hh`); live counts per side and group.
- **G3** more ways in: phone contacts (.vcf) and Word (.docx) through the import preview; text pasted from WhatsApp or Notes is cleaned (timestamps, senders, bullets, numbers).
- **G5** "Make invitations" gives each household one invitation ("Giorgi & Ana Kapanadze", "Levan Lomidze +1").
- **G4** (2026-12-03) groups suggested for you: after a paste or an import, guests without a group who share a surname (Latin and Georgian spellings, Ivanov/Ivanova as one family; three or more) are offered as groups, one checkbox per family; once made, "Seat by groups" seats them together. Each step is one Undo.

Quality (2026-12-02):
- A bug-focused review of the C6 work (six fixes, each with a test); tests also run in Firefox (`SUPRA_BROWSER`); the real Excel template is imported through the real SheetJS in a test.
- **GitHub Actions CI** on every pull request and on main: browser tests in Chromium, Firefox and WebKit (Safari's engine), the SQL tests against Postgres 16, and the Prettier check. PRs are merged only when every check passes. 246 browser tests.

Phones and follow-ups (2026-12-03):
- **Phone planner (B3):** looked at on a 390×844 phone with the fixture and 150 guests, then in four steps: **B3a** "Move to another seat" on the guest card (a table with a free seat, or swap places with a guest; the couple stay put); **B3b** a one-row top bar with a ⋯ menu for language and theme, the layout tools behind "Edit layout", every control at least 44 px (the plan starts at 123 px instead of 200); **B3c** on touch, a swipe over a table scrolls, and a table moves once selected or while Edit layout is on; **B3d** big plans (seats under 24 px) open in the list view on phones unless a view was chosen by hand. Tab names and the counts fit on phones in both languages ("18/18 seats").
- **H1d** the couple marked by hand on a guest's card for older plans H1c can't read; **D3** CI on the Node 24 actions; the import preview shows the Role column.
- Still to watch: one WebKit PDF test (`by_table_lists_come_first_in_number_order`) timed out once on a slow runner; give it more time if it happens again.

Plans v2 (2026-12-07 → 12-09; details in `docs/PLANS_V2.md` section 6):
- **P1–P4** Free (one wedding, 40 guests), Standard 79 ₾ and Pro 99 ₾ per wedding, checked by the server (018); locked features shown with their plan and price and one plans panel; card designs by plan; the pricing page, Your events and the account by plan; the terms reworked; a browser test for every plan combination; "Made with Supra" on guest pages by plan (019).
- **GP1–GP4** the guest's own page: their seat once seating is ready (020); a link for each person and plus-one (021); guests choose their drawing's colours, applied in the planner (022); "What's next" and the page in the day's order.
- **PH1–PH4** the photo wall add-on (69 ₾; it replaces F1): uploads from guests' phones on the wedding day, shrunk on the phone (023, 025); files purged by an Edge Function (024); the couple's album in the Photos tab with hiding, deleting and ZIP downloads; sharing the album with guests through the `album-photos` Edge Function (026); keeping it longer and more room; a warning on Your events before it is deleted.
- **X1** design packs (19 ₾ each): "Kartuli" drawn in code, "Saperavi" from paintings, the card's design at the top of guests' pages (027), the packs on the pricing page.
- **X2** the animated invitation (Pro): the owner's Gemini layers cut out by `tools/intro_art.py`; clouds part and the couple's names are written into the sky, played by the couple in the planner and once per phone on guests' invitation links (028); a switch to turn it off.

Easy guest list, continued:
- **G6 Families add their own guests** through a link and the couple approves (split agreed 2026-12-04; any number of links, each with a label and a side; a family sees only what its link sent; names, groups and households only; up to 150 names per link):
  - **G6a** ✅ (2026-12-04, migration `017_family_links.sql` waiting for the owner to run it) `family_links` and `family_names` (owner-only), `family_get` / `family_send` / `family_withdraw` for the family page (only this link's names; 150 per link, 30 sends an hour, duplicates skipped), `rotate_family_link`, trashed events and turned-off links stop taking names, `supra_purge_family_names()` 90 days after the wedding (schedule with pg_cron); SQL tests; privacy page.
  - **G6b** ✅ (2026-12-04, held until G6c so links never lead to a missing page) the Guests tab's "Ask the families" (`js/families.js`): make a link (who it's for, side, optional group), copy / WhatsApp (with a message in the planner's language) / QR, turn off and on, new link (asked first); each link says how many names wait and how many were added.
  - **G6c** ✅ (2026-12-04) the family page `/f/<token>` (`js/familypage.js`, `MODE 'family'`, Vercel rewrite): phone first, en/ka, the quick-list box (`# headings`, couples, `+1`, pasted WhatsApp lists) with live counts, sending (households kept together; names already sent are skipped), then what this link sent (waiting, added, not added) and taking back waiting names; turned-off, full and unknown links say so.
  - **G6d** ✅ (2026-12-04) review in the planner: names waiting load when the planner opens and open "Ask the families" with "From the families · n new" (the count also on the section); each name ticked unless already in the plan (`skel`) or sent twice; Add puts the ticked ones into Unseated guests with the link's side and the group from the family's heading or the link, households kept (one undoable `commit`, free limit as usual; the family's list keeps "Added" after an undo), then the group suggestions; Don't add (asked first) marks them declined. Also fixed: a redraw of the Guests tab (invitations or family names arriving) no longer wipes a list being typed into "Add guests".
  - **G6e** ✅ (2026-12-04) "Your events": names waiting from families come first as the next step ("The families sent 7 new names", Review the names → the Guests tab) and as a line on the event's card; the account's data download includes the family links and names.

Planner and pages:
- **B2** ✅ (2026-12-03) accessibility pass of account, pricing and privacy (en/ka, light/dark, 1280 and 320 px): pricing and privacy passed; the account page got its own title, reflows at 320 px in Georgian, shows the password rule up front and has 24 px links (#71).
- **C3** ✅ (2026-12-03) zoomed far out (a seat under 14 px), guests are dots in their side's colour and empty seats rings, without the drawings and name cards; zooming a 1000-guest plan takes about half the time. On screen only: printed plans keep the drawings.
- **C4** ✅ (2026-12-03) minimap: while the plan is bigger than the view (desktop), a small overview of the room sits above the zoom bar with a frame around the part on screen; clicking or dragging on it moves the view there. Full tables are green, tables with free seats grey.
- **D1** ✅ (2026-12-03) ESLint in CI (`eslint.config.js`: ESLint's bug rules, no style rules; it found only dead code, now removed).
- **D2** ✅ (2026-12-03) unchanged tables keep their drawings when tables are added, removed or reordered or the room grows, and a table that only moved just gets its new position. At 1000 guests adding a table takes about 0.25 s instead of 0.8 s, undo about 0.18 s instead of 0.75 s.

Invitation cards and the day timetable (2026-12-03):
- **F2 Invitation card designer** (owner, 2026-12-03: the couple design them; A6, 105 × 148 mm):
  - **F2a** ✅ (2026-12-03) "Design the invitation cards" in the Invitations tab: a live A6 preview with the couple's names, date, time and place, one household's name and where its QR code goes; card language and three suggested wordings in en/ka, saved in the plan (`S.event.card`, `js/cards.js`).
  - **F2b** ✅ (2026-12-03) printing: one card per invitation (turned-off ones skipped) with the household's name and its own RSVP QR code: a PDF with four A6 cards on each A4 sheet and grey cut lines (home printing), a PDF with one A6 card per page (print shops), and a PNG of one household's card for WhatsApp or Viber. Drawn on a canvas at about 300 dpi so the page's fonts print.
  - Owner confirmed (2026-12-03) that the timetable offers both ways: each couple picks whether they choose who goes where (T4) or the guests do (T5).
  - **F2c** ✅ (2026-12-03) "Your own words" (a line above and below the names, up to 60 letters each, starting from the chosen wording; the preview follows each letter and the plan saves when the field is left), the colour of the names (wedding colour, wine, green, navy, black; print colours) and the letters (classic serif or modern sans), in the preview and in print.
  - **F2d** ✅ (2026-12-03) five designs to choose from, each with a small picture: classic (as before), flowers (bouquets from the planner's drawings peeping in at two corners), garden (greenery and a sage frame), arch (a gold doorway) and simple (one fine line). Drawn in code and from the existing drawings, so they print the same; new Gemini artwork can be added later as more designs.
- **T Day timetable** (owner, 2026-12-03): a wedding day often has several places (church, civil registration, restaurant) and not every guest goes to all of them. Guests see the timetable on their invitation link; either the couple choose who is invited to which part, or the guests say which parts they will come to.
  - **T1** ✅ (2026-12-03) "Day timetable" in the Event panel: up to six parts with a name, time, place and map link, kept in time order, with one-tap suggestions (church ceremony, civil registration, photos, reception); stored in the plan (`S.event.parts`, `js/timetable.js`). The cards list the parts instead of the start time and venue. Map links are checked like the event's (`okMapUrl`); T3 must show guests only valid ones.
  - **T2** ✅ (2026-12-03, waiting for the owner to run it) migration `015_timetable.sql`: the timetable is read from the saved plan (no new event column), `rsvp_get` returns a cleaned copy (`supra_parts`) and who decides (`partsWho`); `invites.parts` holds the parts a household is invited to (null = all); SQL tests `tests/sql/120_timetable_test.sql`; the mock mirrors it; privacy page updated.
  - **T3** ✅ (2026-12-03) the RSVP page (`/r/<token>`) shows "The day" under the heading in every state (answering, answered, closed): time, what, place and an "Open map" link per part (https only, named after its part for screen readers); with a timetable the header shows the date only and no single venue line, as on the cards.
  - **T4** ✅ (2026-12-03) "Who goes where" in the Event panel's timetable: everyone to every part (default) or "we choose". When the couple choose: an "Invited to" box per part in the invitation form, and a "Who goes where" table in the Invitations tab (one row per household, a button per column for everyone or no one); saved in `invites.parts` (all ticked = null, so later parts are included); each household's card lists only its parts. Nothing about parts is sent while guests decide.
  - **T5** ✅ (2026-12-03, migration `016_answer_parts.sql` waiting for the owner to run it) "the guests choose": when guests decide and the day has two or more parts, the RSVP page asks each person coming (and each extra guest) which parts, all ticked at first; an answer lists parts only when someone left one out (no list = the whole day, including parts added later). The server keeps them (`supra_rsvp_clean`) and checks a guest's picks against the household's parts, at least one when coming (`supra_answer_parts` in `rsvp_answer`). The Invitations tab counts who is coming to each part.

Pages:
- **E2** ✅ (2026-12-07, draft for the owner to check) terms page `/terms` (en/ka, plain words; keys `trm*`): account, guest list, links, plans and prices, paying and refunds (14 days, before the wedding), what happens when a pass ends, what's not allowed, availability (30 days' notice before closing), responsibility, closing an account, changes (14 days' notice), Georgian law. Who runs Supra comes from `config.js` `operator`. Linked from every page footer and from the sign-up form.

## 1. Architecture findings

| Area | What exists today |
|---|---|
| Front end | Static site, no build step: `index.html` + `dash.js` (landing, sign-in, Your events, account); `app.html` + ES modules in `js/` (planner `/edit/:id`, guest page `/e/:token`, RSVP `/r/:token`); `pricing.html`, `privacy.html`. Plain ES2020, no framework, string-template rendering; shared state in `appState` (`js/core.js`). |
| Shared code | `theme.css` (design tokens), `i18n.js` (≈990 keys, EN/KA), `names.js` (gender guess from names), `brand.js/.css` (logo), `assets.js` + `img/*.webp` (drawings as cached files). |
| Hosting | Vercel static, `vercel.json` clean URLs + rewrites `/edit/*`, `/e/*`, `/r/*` → `/app`, `/account` → `/`. Auto-deploy from `main`. |
| Auth | Supabase Auth, email + password (email confirmation currently off), optional magic link. Session in supabase-js local storage. |
| Database | One table `public.events` (owner uuid, name, type, event_date, `slug` = guest-link token, `data` jsonb = whole plan, `guest_page` bool, lookup settings). RLS: owner-only select/insert/update/delete. |
| Server logic | Postgres functions only (no API server): guests call `public_plan`, `find_seat`, `rsvp_get`, `rsvp_answer`; owners use share, trash, restore-point and account functions. Migrations 002–013 are additive. |
| Saving | Whole-plan update debounced 1.5 s with a version precondition (010); draft copy in localStorage; version history (013). |
| Tests | `tests/sql` (Postgres 16 + Supabase stub; privacy and authorization, all migrations), `tests/e2e` (Python Playwright against a supabase-js stand-in; 166 tests in 27 files). No linter/typecheck/build yet (D1 proposes ESLint). |
| Design tokens | One shared `theme.css` (design direction A) with light/dark via `data-theme` + `prefers-color-scheme`; the event's own plan palettes in `PALETTES`. |

## 2. Risk register

| # | Risk | Likelihood | Impact | Current state | Phase |
|---|---|---|---|---|---|
| R1 | Guest enumeration through 3-letter prefix search, “many” status and search-as-you-type | High | High | ✅ Submit-only search, full-name default, generic outcomes (006) | **P0A** |
| R2 | Guest link can't be revoked/rotated; 10-char token (~51 bits) chosen by the client | Medium | High | ✅ Server-made 128-bit token; rotate and revoke (006) | **P0A** |
| R3 | New events publish immediately with layout and drawings | High | Medium | ✅ New events start as private drafts (006) | **P0A** |
| R4 | Organiser cannot see exactly what is public before publishing | High | Medium | ✅ Organiser preview while still a draft (006) | **P0A** |
| R5 | Rate limit is flat (30/10 min); no backoff; IP stored in clear | Medium | Medium | ✅ Backoff, per-link cap, hashed addresses kept 1 day (006) | **P0A** |
| R6 | Different wording/latency for “not found”, “wrong code”, “too many” | Medium | Medium | ✅ One wording and ~250 ms response for every outcome (006) | **P0A** |
| R7 | One-click delete of a whole wedding plan, no restore | Medium | High | ✅ Trash with 30-day restore, delete for good only from the trash after typing the name (009) | P0B |
| R8 | Last-write-wins between two tabs/devices silently loses work | Medium | High | ✅ Version precondition on save; organiser chooses which version to keep (010) | P1D |
| R9 | 300+ guest plans: ~1 000 focusable SVG nodes, heavy DOM | High | Medium | ✅ Partial redraws, one Tab stop per table, table search with zoom (2026-11-26); 500 guests: typing 572→33 ms, selecting a seat 164→88 ms | P1B |
| R10 | Import with no preview/undo; Georgian round-trip not verified for CSV | Medium | Medium | ✅ Preview, column mapping, duplicates, seats, undo; Georgian CSV/UTF-16 and export round trip tested (2026-11-26) | P1C |
| R11 | Colour-only side indicators in the header | High | Low | ✅ 2026-11-26: "Bride 7 · Groom 7" next to the dots | P2 |
| R12 | Console logging of raw error objects | Low | Medium | ✅ `logSafe` logs only an error code; no raw objects | **P0A** |

## 3. Schema and API changes

All changes are additive, `create … if not exists` / `create or replace`, and keep existing links working.

**Migration 006 — share lifecycle and privacy (P0A)**
- `events`: `share_status` (`draft` | `published` | `revoked`, default `draft`), `share_expires_at`, `share_published_at`, `show_layout` (default false). Existing rows are backfilled to keep today's behaviour (published ⇔ `guest_page`, layout on).
- Insert trigger: server-generated 128-bit link token (22 url-safe chars), `draft`, Balanced preset. The client can no longer pick the token.
- Update trigger: the token and the code hash can only change through the owner functions; `guest_page` is kept in sync with `share_status` for older clients.
- `share_links` history (event, sha-256 of each token, created/retired) for audit; owner-readable.
- `lookup_stats` (event, hour, outcome, count) — the only lookup telemetry. No IPs, names or queries.
- `seat_lookups.client` stores sha-256(ip ‖ token), kept 1 day.
- Owner functions (all check `owner = auth.uid()`): `publish_guest_page(event, expires)`, `unpublish_guest_page`, `revoke_guest_link`, `rotate_guest_link → token`, `set_guest_privacy(event, mode, mates, layout)`, `apply_privacy_preset(event, preset, pin)`, `preview_public_plan(event)`, `preview_find_seat(event, query)`.
- Public functions: `public_plan(token)` and `find_seat(token, query, code)` answer only for published, unexpired links; generic statuses; exponential backoff; ~250 ms constant-ish response time.

**Rollback (006):** the new columns/tables can stay (nothing reads them in older clients). To restore 005 behaviour, re-run `005_table_people.sql` and `004_seat_choice.sql` (they replace the two public functions), then `drop trigger events_share_defaults, events_share_guard on public.events`.

Later migrations (all landed): 007 name skeleton, 008 RSVP, 009 trash, 010 plan version, 011 entitlements, 012 account deletion, 013 version history, 014 the couple as hosts. Still open: `audit_log`, account settings (names for the greeting), bank checkout callback.

## 4. Staged implementation plan

Each stage is one reviewable commit (or a few), tests included.

1. **P0A-1 Database** — migration 006, SQL tests (unpublished, revoked, expired, wrong code, backoff, exact match, generic outcomes, authorization, token immutability, defaults). ✅ this round
2. **P0A-2 Share panel** — status badge, publish/unpublish/expiry, rotate/revoke with confirmations, presets (Open needs explicit confirmation), organiser preview, semantic preview link. ✅ this round
3. **P0A-3 Guest page** — submit-only search, empty/short validation (`aria-invalid`, live), generic no-match, retry-after on rate limit, layout-off card. ✅ this round
4. **P0B** — ✅ (2026-11-24, migration 009) soft delete + trash (30 days), typed confirmation; ✅ (2026-11-26) overflow menu (⋯ on event cards); ✅ (2026-11-24, migration 011) entitlements: free up to 40 guests, event pass 79 ₾, Pro 99 ₾/month, pricing page, launch passes for existing events; ✅ (2026-11-24, migration 012) account page (password, sign out everywhere, plans, download all data, delete account) and privacy page; next: bank checkout (TBC / Bank of Georgia), terms of service; entitlement interface; audit events.
5. **P1A** — ✅ (2026-11-26) card metadata (guest page, plan, seated, free seats, last edited); ✅ (2026-11-26) next step on the signed-in home; ✅ (2026-11-26) checklist on cards; ✅ (2026-11-26) sample wedding (`event.sample`, its own card label, skipped by the home hero).
6. **P1B** — ✅ (2026-11-26) partial redraws, roving-tabindex seats, search-and-zoom with tables, perf fixture (`tests/e2e/bigplan.py`); ✅ (2026-11-27) list view (C2); ✅ (2026-12-03) level-of-detail dots (C3) and minimap (C4).
7. **P1C** — ✅ (2026-11-26) import preview/mapping/validation/duplicates/undo; ✅ (2026-11-27) guest filters (C1); ✅ (2026-12-02) multi-select (C6), guest-list template, quick list, contacts/Word/WhatsApp import (G1–G3); still to do: conflict queue.
8. **P1D** — ✅ (2026-11-24, migration 010) optimistic concurrency: a server-side plan `version` precondition and a "which version to keep" prompt (no field-level merge). ✅ (2026-11-24, migration 013) version history + restore points (History in the Event panel).
9. **P2** — ✅ (2026-11-26) contrast of every theme colour checked (AA), sentence-case labels, choice icons on RSVP; ✅ (2026-11-26) side counts in words in the planner top bar (B1, R11); ✅ (2026-12-02) tests run in Chromium, Firefox and WebKit on every PR (CI); ✅ (2026-12-03) phone organiser priorities (B3); still to do: remaining WCAG 2.2 AA pass (B2), real-device and screen-reader checks.

## 4b. Deferred code work (agreed 2026-11-17, do when no feature is in progress)
Do these between features, not during one, because each touches almost every line:
1. ✅ (2026-11-17) **ES modules.** Turn `js/*.js` (plain scripts sharing one scope) into real modules with explicit `import`/`export`, so each file declares what it uses. Shared mutable state (`S`, `sel`, `MODE`, …) moves into one state object.
2. ✅ (2026-11-17) **Readable formatting.** Reformat the dense one-line code (e.g. with Prettier) so diffs and reviews are easier. Do it in its own commit with no other change.
3. ✅ (2026-11-17) **Lighter guest pages.** On a slow 3G phone the guest page is usable after 2.9 s instead of 8.5 s, the RSVP page after 3.5 s; RSVP downloads 527 KB instead of 1.5 MB. `assets.js` (1.1 MB of embedded images) loads on the guest and RSVP pages too. Serve the images as separate cached files and load only what a page needs (risk R9-adjacent; matters for guests on phones at the venue).
Good moments: after RSVP M4, or before the launch work (pricing, payments).

## 5. Test matrix (P0A)

| Scenario | SQL | E2E |
|---|---|---|
| New event is draft, unguessable token, Balanced preset | ✔ | ✔ |
| Draft / unpublished link → generic “unavailable” | ✔ | ✔ |
| Published → lookup works; expired → unavailable | ✔ | |
| Revoked link never works again; rotate gives a new token, old token dead | ✔ | ✔ |
| Wrong / missing code → `code` status; no guest data | ✔ | ✔ |
| Exact mode: partial name finds nothing; full name (either order) finds | ✔ | ✔ |
| No-match and not-published answer with the same wording | ✔ | ✔ |
| Backoff after 8 misses (10 s doubling, max 5 min); 60/10 min per client; 1 500/h per link | ✔ | ✔ (message + retry time) |
| Another user cannot publish/rotate/revoke/preview/change privacy | ✔ | |
| Token and code hash cannot be changed by a direct table update | ✔ | |
| Layout off → no tables/drawings in public response | ✔ | ✔ |
| Telemetry rows hold counts only (no IP, name, query) | ✔ | |
| Organiser preview shows exactly the public payload while draft | ✔ | ✔ |
| Empty search → “Enter your name” + focus; 1–2 letters → “Type at least 3 letters” | | ✔ |
| Search runs only on submit (no autocomplete payloads) | | ✔ |
| Preview link is `<a target="_blank" rel="noopener noreferrer">` | | ✔ |
| Open preset requires explicit confirmation | | ✔ |
| Existing published events keep working after the migration | ✔ (backfill) | live check |

There is no build step, linter or type checker in this repository; “build passes” means the static files load without console errors in the browser tests. Adding ESLint/TypeScript checking is proposed for P0B.
