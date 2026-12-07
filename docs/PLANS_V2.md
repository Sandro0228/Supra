# Plans v2, the guest's own page and the photo wall

Proposal, 2026-12-07. Agreed with the owner in conversation: three plans paid **per wedding**, the photo wall as an
**add-on on any plan**, **personal links instead of logins**, and guests see **only what the couple bought**. Nothing
here is built yet. Open questions are marked **Decide:** and collected at the end.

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

**Photo wall add-on** (any plan, Free included): **Decide:** price; suggested 60–80 ₾. Extra time for the album
("keep 3 more months"): **Decide:** price; suggested 20 ₾.

**Design packs:** a few frames or skins together; **Decide:** price; suggested 15–25 ₾ a pack. Not single designs at
5 ₾: every bank payment has a fee and a checkout step.

**Business (banquet halls, planners):** today's monthly "Pro" (99 ₾ a month, every event of the account).
**Decide:** keep it under the name Business, with everything in Pro for every event? Photo wall included or per
event? Price?

**Existing customers:** event passes already bought (and the `launch` passes from 011) become Standard. Today's
monthly Pro becomes Business. Free events that already use replies or family links before v2 keep those features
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

Design point to settle in GP1: today RSVP extras become guests only when the couple open the planner
(`invApply`). A plus-one's own link must work before that, so person links are made on the server for each member
and each named extra (a `guest_links` table: token, invite, member id or extra index), and `invApply` keeps them
pointing at the guest it creates.

## 4. The photo wall (add-on)

- **Guests:** a camera button on their page and on the public guest page. Photos are shrunk on the phone (longest
  side about 2000 px, about 0.4 MB) and uploaded at once, marked with who took them. Selfies, other guests, the
  couple. A guest can delete their own photos.
- **When:** open from the wedding day (**Decide:** or the evening before) until 2 days after; then closed to new
  photos.
- **The couple:** the album in the planner (newest first, by person, hide or delete any photo), "Download all" (a
  computer gets the whole album in parts of a few hundred photos; phones download in smaller parts), single
  photos, and "Share the album with guests" (on or off).
- **Kept 30 days after the wedding, then deleted**, said plainly and early:
  - on the purchase screen: "Photos are kept until 30 days after your wedding, then deleted. Download them before
    then.";
  - on the album, always: "Kept until 14 August · 12 days left", in red in the last week;
  - on "Your events" and in the planner 7 days and 1 day before;
  - by email 7 days and 1 day before (needs an email sender: **Decide:** which one);
  - guests see "the couple's album is kept until …".
  - "Keep 3 more months" for a small price.
- **Needs a wedding date:** the countdown starts from it; the add-on can't be bought without one.
- **Limits:** per event (**Decide:** e.g. 3,000 photos or 5 GB), per guest per hour, file type and size checked by
  the server, uploads only through a guest link of that event.
- **Hosting:** Supabase Storage in a private bucket, which needs the **Supabase Pro plan (about 25 $ a month)**.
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
- **P1** migration `018`: new entitlement kinds (`standard`, `pro_event`, `photos`, `photos_extend`, `design_pack`,
  `business`; existing `event_pass` = Standard, `pro` = Business), `supra_event_features()`, `event_access()` returns
  features, `rsvp_answer` and `family_send` check them, the `launch` grant for features already in use, one free
  event per account; SQL tests; the mock mirrors it.
- **P2** the planner: locks with prices on replies, families, designs and the photo wall; one panel to get a plan
  (`js/access.js`); guest and RSVP pages show only what the event has.
- **P3** pricing page, "Your events" (the plan pill), the Account page (plans and add-ons bought), and the terms
  (#90 reworked to the new plans).
- **P4** one browser test per combination (Free, Standard, Pro; with and without the photo wall), checking what the
  couple and the guests see and what the server refuses.

**The guest's own page (GP)**
- **GP1** seat on the guest's page once the couple say seating is ready; person links on the server (`guest_links`);
  migration.
- **GP2** links for each person and for plus-ones, sent from the household page.
- **GP3** the guest's character with colour changes.
- **GP4** the page redesigned around the day: what's next, where, your seat, then the reply.

**Photo wall (PH)**, needs the Supabase Pro plan
- **PH1** storage bucket, upload function (guest link, limits, window), deletion schedule; migration; SQL tests.
- **PH2** the camera button and uploads on the guest pages (shrinking on the phone, retries on bad signal).
- **PH3** the album in the planner: browse, hide, delete, download all.
- **PH4** sharing the album with guests, the warnings before deletion, "keep 3 more months".

**Extras (X)**
- **X1** design packs: the shop list, locks, the first pack.
- **X2** the animated invitation: prompts and layer list first (a doc), then the animation.

Payment stays manual (granting plans in the SQL editor) until the bank checkout (E1); everything above works with
manual grants.

## 7. Decide

1. Photo wall price (suggested 60–80 ₾) and "keep 3 more months" (suggested 20 ₾).
2. Design pack price (suggested 15–25 ₾).
3. Business for halls and planners: keep today's monthly plan under that name? Price, and is the photo wall
   included?
4. Photo window: from the wedding day, or the evening before?
5. Photo limits per event (suggested 3,000 photos or 5 GB).
6. Email reminders before photos are deleted: which email sender (Supabase sends only sign-in emails)?
7. Supabase Pro plan (about 25 $ a month) from the first photo wall sale.
