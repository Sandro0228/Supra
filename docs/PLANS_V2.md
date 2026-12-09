# Plans v2, the guest's own page and the photo wall

Proposal, 2026-12-07. Agreed with the owner in conversation: three plans paid **per wedding**, the photo wall as an
**add-on on any plan**, **personal links instead of logins**, and guests see **only what the couple bought**. The
owner answered the open questions the same day (section 7). Nothing here is built yet.

## 1. Why

Today the only difference between free and paid is the 40-guest limit, so a couple with 35 guests never pays. Plans
v2 sells features that save the couple real work (replies, families adding guests, the photo album) and features
that make the day beautiful (designs, the animated invitation). The guest's own page answers the questions guests
ask the couple most: when, where, can I bring someone, where do I sit, where are the photos.

## 2. The plans

Paid once per wedding (couples plan one wedding; a monthly price feels like a subscription trap to them).

| | Free | Standard 79 ₾ | Pro 99 ₾ |
|---|---|---|---|
| Events | 1 (the sample wedding doesn't count) | the wedding it is bought for | the wedding it is bought for |
| Guests | up to 40 (the couple don't count) | any number | any number |
| Seating plan, list view, printing the plan, Excel import and export | ✓ | ✓ | ✓ |
| Public "find my seat" page and its QR | ✓ | ✓ | ✓ |
| Personal invitation links: date, timetable, places, maps, their seat | ✓ | ✓ | ✓ |
| Replies: coming or not, meals, which parts of the day, plus-ones | — | ✓ | ✓ |
| Families add their guests (G6) | — | ✓ | ✓ |
| A link for each person, not only each household | — | ✓ | ✓ |
| Guests change their character's colours | — | ✓ | ✓ |
| Invitation cards and place cards | the classic design, with a small Supra mark | all five current designs, no mark | every design and frame, now and later |
| "Made with Supra" on the guest pages | shown | small | none |
| Animated invitation opening | — | — | ✓ |
| Design packs (new frames and skins) | — | buy a pack | all included |
| **Photo wall** | add-on | add-on | add-on |

**Photo wall add-on** (any plan, Free included): **69 ₾**, up to 2,000 photos. More room: **+2,000 photos (4,000 in
all) 29 ₾**, **+4,000 photos (6,000 in all) 49 ₾**. Keeping the album 3 more months: **19 ₾**. (Prices to be tried
and changed after launch.)

**Design packs:** a few frames or skins together, **19 ₾** a pack. Not single designs at 5 ₾: every bank payment
has a fee and a checkout step.

**Business (banquet halls, planners):** later, after launch, once Supra is known: talk to halls and planners first
and shape a plan around what they need. Until then the monthly plan is not sold; the `pro` kind from 011 stays
readable so a grant made by hand keeps working.

**Existing customers:** event passes already bought (and the `launch` passes from 011) become Standard. Today's
monthly Pro (none sold) keeps working as everything for every event. Free events that already use replies or family links before v2 keep those features
(a `launch` grant), so nobody loses something that worked yesterday.

### How locked features look

Shown with a small lock and the price, never hidden: people don't buy what they never see.

- **Planner:** the Invitations tab shows replies, meals and plus-ones greyed with "Standard · 79 ₾"; the photo wall
  section says what it does and its price; locked card designs show a lock on their picture.
- **Guest pages:** guests never see locks or prices. Without replies there are simply no reply buttons; without the
  photo wall, no camera button.
- One "Get Standard / Pro / the photo wall" panel (today's `paywall()`), opened from any lock, showing what that plan
  adds for this wedding.

### Where it is checked

The **server** decides, as the 40-guest limit does today (011). A locked feature must not work just because someone
changed the page in the browser.

- `supra_event_features(event)` returns what an event has: `{plan, replies, families, personLinks, looks, designs,
  animated, photos, photosUntil}`; `event_access()` returns it to the planner.
- `rsvp_answer` refuses replies without `replies` (the page shows the invitation without buttons); `family_send`
  refuses without `families`; photo uploads refuse without `photos`; `rsvp_get` returns only what the plan allows.
- Losing a plan (refund) never deletes anything: features stop, data stays.

## 3. The guest's own page

**Personal links, no logins.** Many guests are older relatives; a username, password or code loses many of them
at the first step. A personal link carries a long secret nobody can guess, so opening it is signing in. Each printed
invitation already has its own QR code (F2b). A link that reaches the wrong person can be turned off or renewed.

It grows the existing RSVP page (`/r/<token>`, one link per household, migration 008) instead of starting over. The
public "find my seat" page (`/e/<token>`) stays for the QR at the hall entrance and for guests who lost their link.

What the page shows (each part only when the plan includes it):

- **The wedding:** names, date, the day's timetable with places and maps (T1–T5), the couple's message.
- **Reply:** coming or not, meals, which parts of the day, plus-ones (Standard and up; built in 008, 016).
- **Their seat:** "Table 4, between Nino and Giorgi", only after the couple says seating is ready
  (`S.event.seatsReady`), so nobody sees a half-made plan. Tablemates follow the couple's existing setting
  (`show_tablemates`).
- **Their character:** drawn as in the plan. With Standard, colours can be changed (clothes, hair) from a fixed
  palette; never the face or body. The couple can turn this off. Changes go through a server function that accepts
  only palette colours; the planner shows them and marks the look as the guest's.
- **Plus-ones:** when the couple allowed one, the guest types the name and it goes straight into the plan, no
  approval. The couple see it in "recent replies" and on "Your events". The plus-one gets their own link, which the
  guest can send by WhatsApp.
- **A link for each person** (Standard): from the household page, "Send Ana her own page". Photos and character
  colours then belong to the right person.
- **On the day:** a large "Take a photo" button with one line on what it does (photo wall only).
- **After the wedding:** the album, if the couple share it (photo wall only).

Design point settled in GP1 (2026-12-07): the seat needs no person links. `rsvp_get` finds the household's plus-ones
through `data.rsvpExtra` (set by `invApply` when the couple open the planner), so a plus-one's seat shows once they are
in the plan. Person links (`guest_links`: token, invite, member id or extra index, kept pointing at the guest `invApply`
creates) move to GP2, where they are first sent.

## 4. The photo wall (add-on)

- **Guests:** a camera button on their page and on the public guest page. Photos are shrunk on the phone (longest
  side about 2000 px, about 0.4 MB) and uploaded at once, marked with who took them. Selfies, other guests, the
  couple. A guest can delete their own photos.
- **When:** guests can take photos on the wedding day from **08:00 until 03:00 the next night** (Tbilisi time;
  weddings often go on past midnight). The couple can upload their own until the album is deleted.
- **The couple:** the album in the planner (newest first, by person, hide or delete any photo), "Download all" (a
  computer gets the whole album in parts of a few hundred photos; phones download in smaller parts), single
  photos, and "Share the album with guests" (on or off).
- **Kept 30 days after the wedding, then deleted**, said plainly and early:
  - on the purchase screen: "Photos are kept until 30 days after your wedding, then deleted. Download them before
    then.";
  - on the album, always: "Kept until 14 August · 12 days left", in red in the last week;
  - on "Your events" and in the planner 7 days and 1 day before;
  - by email 7 days and 1 day before (through the email service chosen at launch, section 8);
  - guests see "the couple's album is kept until …".
  - "Keep 3 more months" for a small price.
- **Needs a wedding date:** the countdown starts from it; the add-on can't be bought without one.
- **Limits:** 2,000 photos per wedding (more can be bought, above). No fixed share per guest, since many guests
  take none: instead one guest can take at most 200 photos (the couple can raise it) and at most 60 in an hour, so
  one enthusiastic guest can't fill the album. When the album is nearly full the couple are told, with the option
  to add room. File type and size checked by the server; uploads only through a guest link of that event.
- **Hosting:** Supabase Storage in a private bucket, which needs the **Supabase Pro plan (about 25 $ a month)**,
  switched on at launch (section 8).
  A wedding of 150 guests who take many photos is about 1–2 GB, so storage per wedding costs little; the price is
  about the memories, not the storage. Deleting needs a scheduled server function (Storage files can't be removed
  from SQL alone).
- **Privacy:** the privacy page and the terms state who sees the photos, the 30 days, and that guests and the couple
  can delete them. Photos are never public: only links of that event, and the couple.

## 5. The beautiful extras

- **Design packs:** new invitation frames and guest-page skins, drawn from prompts (as the feast painting and the
  drawings were, `docs/ART.md`), sold as packs or included in Pro.
- **Animated invitation opening** (Pro): when a guest opens their link, clouds part, the scene comes forward in
  layers and the couple's names are written in, then the page appears. Built from layered artwork made with an image
  or video tool from prompts (the owner makes the art; Claude writes the prompts and the layer list, then builds the
  animation). No real 3D: layers moving at different speeds look 3D and load in a second or two on mobile data. Shown
  once per guest, skippable, and a still version under "reduce motion".

## 6. The work, in small PRs

Plans first, because everything else depends on them.

**Plans v2 (P)**
- **P1** (done, migration `018`): new entitlement kinds (`standard`, `pro_event`, `photos`, `photos_more` with `qty`,
  `photos_extend`, `design_pack` with `item`; 011's `event_pass` counts as Standard and its account-wide `pro` is
  Business), `supra_event_features()` / `supra_has()`, `event_access()` returns `features`, `rsvp_get`/`rsvp_answer`
  take no replies and `family_get`/`family_send` answer `closed` without Standard, family links need Standard
  (trigger), `supra_grant()` for the SQL editor, a Standard launch grant for free weddings already using invitations or
  family links, one free wedding per account (the sample and the trash don't count); SQL tests (`150`); the mock
  mirrors it; the RSVP page of a free wedding shows the day with no form.
- **P2** the planner, in three steps:
  - **P2a** (done): one panel to get a plan (`paywall(why)` in `js/access.js`: a card per plan the wedding doesn't
    have yet, Standard, Pro and the photo wall add-on, the one that answers `why` marked) and locks with their price
    (`lockBox(why)`) on replies (the Invitations tab: counts and reply settings) and family links.
  - **P2b** (done): card designs and the Supra mark by plan (`designOk`, `cardMark` in `js/access.js`): Free prints
    the classic design with a small "Made with Supra" under the QR code; Standard all five designs, no mark; the other
    designs stay visible with a lock and open the panel; a design the plan no longer has prints as classic, and the
    choice stays in the plan. "Made with Supra" on the guest pages by plan came with migration `019`:
    `page_mark(token)` (any guest link) gives `full` (Free), `small` (Standard) or `none` (Pro); `poweredBy()` in
    `js/guest.js` draws it on the guest, RSVP and family pages.
  - **P2c** the photo wall section in the planner (with PH1).
- **P3** in three steps:
  - **P3a** (done): the pricing page (`pricing.html`, keys `pp*`): Free, Standard and Pro per wedding, the photo wall
    as its own add-on card ("coming soon") with more room and longer keeping, design packs, and FAQ answers on
    subscriptions and on halls and planners.
  - **P3b** (done): "Your events" names each wedding's plan (Standard, Pro, Business for 011's account-wide `pro`,
    or the free count) and shows the photo wall add-on; the Account page lists Business and, per wedding, its plan and
    add-ons (photo wall with its room, longer keeping, design packs). `planOf()` and `plansList()` in `dash.js`.
  - **P3c** (done in #90; the owner agreed the refunds, notice periods, limit of responsibility and age on 2026-12-07): the terms reworked to the new plans: one free wedding,
    Standard and Pro paid once per wedding with no subscription, add-ons, photos from guests (who may send what, 30
    days then deleted), refunds (14 days before the wedding; the photo wall until the first photo), what stops when a
    plan is refunded, responsibility limited to what was paid for that wedding.
- **P4** (done): one browser test per combination (Free, Standard, Pro; with and without the photo wall) in
  `tests/e2e/test_plan_matrix.py`, checking what the couple see (features, reply and family locks, card designs and
  mark), what the server refuses (family links, replies), what guests see (RSVP form or the day, family page, "Made
  with Supra") and the plan named in Your events.

**The guest's own page (GP)**
- **GP1** (done, migration 020): "Seating is ready" in the Invitations tab; the invitation page then shows the
  household's tables and seats (plus-ones already in the plan, tablemates when the guest page shows them), on every plan.
- **GP2** links for each person and plus-one, in three steps:
  - **GP2a** (done, migration 021): `guest_links` on the server; the household asks `person_link` for a member's or a
    plus-one's link (Standard); a person link shows that person only, a member answers only for themselves, a
    plus-one's link shows their seat once the planner adds them and doesn't answer.
  - **GP2b** (done): the household page's "Their own pages" (share, WhatsApp, copy); a member's page asks only them; a
    plus-one's page says they are on the list; a household with someone unanswered is asked the rest.
  - **GP2c** (done): the planner's invitation form lists its person links (make, copy, turn off and on, new link;
    locked with its price on Free); the guest card says "Has their own link".
- **GP3** the guest's character with colour changes, in three steps:
  - **GP3a** (done, migration 022): `guest_looks` and `look_set` on the server (palette colours only, kept apart from
    the plan so guests never write `events.data`); `rsvp_get` draws pending choices.
  - **GP3b** (done) the person page: "Your colours" swatches under their drawing, live preview, Save and "Go back
    to the couple's colours" (an empty look).
  - **GP3c** (done) the planner applies choices in one undoable step (marked as the guest's), "Colours chosen by the guest" on
    the guest card, and the couple's "Guests can change their colours" switch.
- **GP4** the page redesigned around the day: what's next, where, your seat, then the reply, in steps:
  - **GP4a** (done) a "What's next" card under the names: a countdown and how the day starts; on the day what is on
    now and next (until 04:00 the next night); a thank-you afterwards. Tbilisi time, redrawn each minute.
  - **GP4b** (done) the page in the day's order: names, what's next, your seat, your reply (one line once answered; out of
    the way on the day), the whole day, then colours and own pages.
  - **GP4c** (optional, migration) the couple's own words on the page.

**Photo wall (PH)**, needs the Supabase Pro plan
- **PH1** storage bucket, upload function (guest link, limits, window), deletion schedule; migration; SQL tests:
  - **PH1a** (done, migration 023): the bucket, `photos`, upload slots with every limit, the couple's reads and deletes.
  - **PH1b** (done, migration 024): files to remove are listed by a trigger whenever a photo row goes (deleted photos
    after an hour, unfinished uploads after 3 hours, albums past `photosUntil`, weddings deleted forever, deleted
    accounts); the Edge Function `purge-photos` removes them through the Storage API, daily from pg_cron.
  Decided 2026-12-07: Supabase Storage (not R2); thumbnails are made on the phone (Supabase's resizing is Pro-only and
  charged per image); building and testing work on the free plan (1 GB).
- **PH2** the camera button and uploads on the guest pages (shrinking on the phone, retries on bad signal).
  - **PH2a** (done, migration 025): `photo_info` tells a guest page whether and when to show the camera, and the
    mock does the photo wall and uploads.
  - **PH2b** (done) the camera on the invitation page (household and person links): shrinking on the phone, sending
    one at a time with retries, "Your photos" with remove, a note before the day; the privacy page.
  - **PH2c** (done) the camera on the public guest page, under the seat search (a random key kept on the phone).
- **PH3** the album in the planner: browse, hide, delete, download all:
  - **PH3a** (done) the Photos tab: locked with its price, or the album through signed URLs, who sent what, one photo
    at a time, each guest's share.
  - **PH3b** (done) hide from guests and delete for good, one in the viewer or several chosen in the grid. The
    couple's own uploads are left for later.
  - **PH3c** (done) download as ZIP files (our own writer, 200 photos a part, following "Sent by").
- **PH4** sharing the album with guests, the warnings before deletion, "keep 3 more months". Decided 2026-12-08:
  guests see no names (only the couple know who sent what), save photos one at a time (no download all), and
  sharing is off until the couple turn it on. Guests have no login, so an Edge Function signs their URLs.
  - **PH4a** (migration `026`, Edge Function `album-photos`): `data.event.albumShared`, `album_info(token)` for
    guest pages, `album_page` for the function only (newest first, no hidden photos, 3,000 pages an hour per
    wedding), kept until `photosUntil`.
  - **PH4b** (done) the Photos tab: the share switch, "Kept until … · n days left" (red in the last week), "Keep 3 more
    months" and "More room" through the plans panel.
  - **PH4c** (done) "The couple's album" on the invitation page and the find-my-seat page: pages of 60 thumbnails,
    one photo at a time, "Open full size" to save it.
  - **PH4d** (done) Your events: the warning from 7 days before the album is deleted, louder on the last two days
    (email waits for launch).

**Extras (X)**
- **X1** design packs (split agreed 2026-12-08):
  - **X1a** (done) the pack list (`js/packs.js`), locks and the plans panel's pack card, the first pack "Kartuli"
    (vine, ornament, pomegranate) drawn in code; packs need Standard (a free wedding is shown Standard first).
  - **X1b** (done) prompts for real artwork (`docs/ART.md`, `tools/pack_art.py`), then pack 2 "Saperavi"
    (vineyard, rtveli, old Tbilisi) from the owner's Gemini pictures.
  - **X1c** (done) matching looks for the invitation and guest pages (migration 027, `page_look`; shown only when the
    wedding owns the pack or has Pro, never a lock for guests; the couple turn it on under the card designs).
  - **X1d** (done) the packs on the pricing page, each with pictures of its cards (`tools/pack_previews.py`); the
    terms already say it right (19 ₾ each, with Standard, all in Pro, add-ons belong to their wedding).
- **X2** the animated invitation (Pro):
  - **X2a** (done) the scene, its layers, the Gemini prompts and the timeline (`docs/ART.md` "The animated
    invitation"), and `tools/intro_art.py`, which cuts the layers out and checks them.
  - **X2b** (done) the opening (`js/intro.js`) from the owner's layers (`art/intro/dawn/`): loaded first, left out
    if slow, clouds part, layers settle, names written in, Skip, the still picture under reduce motion; the couple
    play it from the Invitations tab on Pro.
  - **X2c** (done) guests' invitation pages play it once per guest and device; the server says when (migration 028: Pro and
    not turned off by the couple); the couple's switch in the Invitations tab, a lock with Pro's price below Pro;
    "coming soon" off the pricing page.

Payment stays manual (granting plans in the SQL editor) until the bank checkout (E1, designed in `docs/PAYMENTS.md`); everything above works with
manual grants.

## 7. Decided (owner, 2026-12-07)

1. Photo wall 69 ₾ (2,000 photos); +2,000 photos 29 ₾, +4,000 photos 49 ₾; keep 3 more months 19 ₾.
2. Design packs 19 ₾ each.
3. Business plan for halls and planners: after launch, once Supra is known, shaped with them.
4. Photos open on the wedding day from 08:00 until 03:00 the next night.
5. 2,000 photos per wedding, with per-guest limits so one guest can't fill it (200 each, 60 an hour; the couple can
   raise a guest's limit).
6. Email service: Claude's suggestion, chosen at launch (section 8).
7. Supabase Pro, the domain and the email service at launch, after testing with friends (section 8).
8. (2026-12-09) A wedding on Standard moves to Pro for the 20 ₾ difference (granted as `pro_event` with 20 ₾; until
   the bank checkout, by hand: `supra_grant(event, 'pro_event', 'grant', '<ref>', 20)`).

Still to confirm: "+2,000 photos 29 ₾ and +4,000 photos 49 ₾" is how the owner's spoken numbers were read; the
per-guest limits (200, 60 an hour) are Claude's suggestion.

## 8. Launch checklist

Order agreed: finish the product, test it (the owner, then friends), then launch:

1. **Supabase Pro plan** (about 25 $ a month): needed for photo storage, daily backups, and so the database never
   pauses (free projects pause after a week without use).
2. **The domain:** buy it, point it at Vercel, and add it in Supabase (sign-in redirect addresses) and in the guest
   links.
3. **An email service**, used both for Supabase's sign-in emails (its built-in sender allows only a few emails an hour
   and isn't meant for real use) and for reminders. Suggested: **Resend** (free up to about 3,000 emails a month,
   simple, works as Supabase's email sender); alternative **Brevo** (free about 300 a day). Both need the domain
   first, so emails come from it.
4. **Payments** (E1): the bank merchant account.
5. **Terms** (#90, rewritten to these plans) and the privacy page updated for photos.
6. **pg_cron schedules** for every clean-up job, and `supportEmail` and `operator` in `config.js`.

**Hosting choice:** stay on Supabase. Moving the database (Firebase, Neon with separate sign-in, and others) would
mean rewriting sign-in, the security rules and every server function for little saving. The one change worth
weighing is **Cloudflare R2 for the photos only**: about the same storage price, with no charge when guests view and
download photos, which is where photo costs grow. Decide when building PH1, by the prices of that day.
