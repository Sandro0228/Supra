# Trying Supra on a test project (Q2)

A checklist for trying every plan by hand before friends do, and then for friends. Everything here runs against a
**separate test Supabase project**, never the live one: the live project has real couples' weddings, and grants made
there are real plans. The tools below refuse the live project where they can tell.

You need: a Supabase account, Python 3, a phone on the same Wi-Fi as the computer, and (for the album guests see)
Node.js for the Supabase CLI. It takes about 20 minutes to set up and an hour or two to go through.

## Setting up (once)

1. **Make the test project.** supabase.com → New project, named e.g. `supra-test` (the free plan is enough; photos
   use its 1 GB of storage). Then, in the test project:
   - Authentication → Sign In / Providers → Email: turn **Confirm email** off, so test accounts work at once.
   - Authentication → URL Configuration: Site URL `http://localhost:8000`; under Redirect URLs also add the phone
     address from step 4 (`http://192.168.x.x:8000`), so password-reset emails lead back to the test copy.
2. **Point a local copy at it.** Copy `config.js` to `config.test.js` (it is never committed) and put in the **test**
   project's URL and publishable key (Project Settings → API). Leave `supportEmail` and `operator` as you like.
3. **Make the database.** Run
   ```bash
   python3 tools/test_project.py sql
   ```
   then paste `build/test-project.sql` into the test project's SQL editor (New query → Run). It holds every migration
   in order and stops at once, changing nothing, in a project that already has Supra's tables.
4. **Start Supra with it.**
   ```bash
   python3 tools/test_project.py serve --lan
   ```
   It prints two addresses: one for this computer and one for the phone. It won't start with the live project's
   address in `config.test.js`.
5. **The album guests see** (only for section D's last steps) needs the Edge Function in the test project:
   ```bash
   npx supabase login
   npx supabase functions deploy album-photos --no-verify-jwt --use-api --project-ref <test project ref>
   ```
   The ref is the part before `.supabase.co` in the test project's URL. `purge-photos` isn't needed for testing.

**Granting plans** happens in the test project's SQL editor, by the wedding's name (each grant needs its own last
text, the "payment reference", e.g. `test-1`, `test-2`):

```sql
select public.supra_grant((select id from public.events where name = 'Test Standard'), 'standard', 'grant', 'test-1', 79);
select public.supra_grant((select id from public.events where name = 'Test Pro'), 'pro_event', 'grant', 'test-2', 99);
select public.supra_grant((select id from public.events where name = 'Test Photos'), 'photos', 'grant', 'test-3', 69);
select public.supra_grant((select id from public.events where name = 'Test Photos'), 'photos_more', 'grant', 'test-4', 29, 2000);
select public.supra_grant((select id from public.events where name = 'Test Photos'), 'photos_extend', 'grant', 'test-5', 19);
select public.supra_grant((select id from public.events where name = 'Test Standard'), 'design_pack', 'grant', 'test-6', 19, null, 'saperavi');
```

Reload the planner after a grant. An account has **one free wedding**, so make each wedding, grant its plan, then
make the next one; the free wedding (section A) comes last, or use a second account for it.

## A. Free

Account 1, a wedding named `Test Free`.

- [ ] The new-event panel makes the wedding; Your events shows it with "Free" and its next step.
- [ ] Paste 45 names into Add guests: nothing is added and the plans panel opens; 40 names go in (the couple don't
      count).
- [ ] A second wedding is refused with a message naming `Test Free`; the sample wedding is still allowed.
- [ ] Invitations tab: invitation links work, replies show a lock with "Standard · 79 ₾"; the animated invitation
      shows a lock with Pro's price; each lock opens the plans panel.
- [ ] Card designer: only the classic design prints; the others have a lock; printed cards say "Made with Supra".
- [ ] Publish the guest page and open it on the phone: find a seat; "Made with Supra" is shown in full.
- [ ] Open an invitation link on the phone: the day and the place, no reply buttons, no lock or price anywhere.
- [ ] Last: move `Test Free` to the trash, make another wedding, then try to restore `Test Free`: it says why it
      can't come back (029).

## B. Standard

A wedding named `Test Standard`, granted `standard`.

- [ ] The plan has no guest limit; the locks for replies, family links, own links and colours are gone.
- [ ] On the phone, answer an invitation: coming / not, meals, a plus-one, the parts of the day if there is a
      timetable. Back in the planner, the answer reaches the plan (meals, the plus-one in Unseated guests).
- [ ] "Their own pages" on the household's page: make a link for one person, open it, answer only for them.
- [ ] On that person's page, change the drawing's colours; the planner applies them and says "Colours chosen by
      the guest".
- [ ] Guests tab → Ask the families: make a link, open it on the phone, paste a WhatsApp-style list, send. Review it
      in the planner: add some names, turn down others; the family's page says which.
- [ ] "Seating is ready": the invitation page shows each person's table.
- [ ] Design packs show "19 ₾" and a lock; after the `design_pack` grant for `saperavi`, its three designs work and
      "Use … at the top of the guests' pages too" changes the invitation and guest pages.
- [ ] "Made with Supra" is small on the guest and invitation pages.

## C. Pro

A wedding named `Test Pro`, granted `pro_event`.

- [ ] Every card design and every pack's design works; no "Made with Supra" anywhere.
- [ ] Invitations tab → "Play the opening": clouds part, the names are written in; Skip, Escape and a tap end it.
- [ ] Open an invitation link on the phone: the opening plays once; reload the page: it doesn't play again.
- [ ] Turn "Guests see the opening…" off; another invitation link opens without it.
- [ ] With the phone set to reduce motion, the opening stands still with "See the invitation".

## D. The photo wall

A wedding named `Test Photos`, any plan, granted `photos`. Set its date to **today** in the Event panel (photos
open on the wedding day from 08:00 until 03:00 the next night, Tbilisi time).

- [ ] Before the add-on, the Photos tab shows what it does and 69 ₾; after it, the counter and the keeping date.
- [ ] On the phone, open an invitation link: "Your photos" → Add photos; send several; remove one.
- [ ] Open the find-my-seat page on another phone (or a private window): photos can be sent there too.
- [ ] Turn the phone's Wi-Fi off in the middle of sending: the photo waits, and goes by itself when it's back.
- [ ] "Photos each guest can send" at 3: the fourth is refused with the limit.
- [ ] Photos tab: the photos appear, newest first, by who sent them; hide one, delete one, choose several and hide
      them; Download the photos gives a ZIP.
- [ ] "Share the album with guests" (needs `album-photos`, step 5): the invitation and find-my-seat pages show "The
      couple's album" without names; hidden photos are not in it.
- [ ] Set the date to 25 days ago: Your events warns that the album will be deleted in a few days.
- [ ] Grant `photos_extend` and `photos_more`: the warning goes, the keeping date moves 90 days, the room grows by
      2,000.

## E. Account-wide Pro (Business)

`select public.supra_grant_pro((select id from auth.users where email = '<account 1 email>'), 1, 'grant', 'test-7', 99);`

- [ ] Every wedding of the account shows Pro features; Your events and the Account page name the plan.

## On the phone, everywhere

Go through B and D once in Georgian and once in the dark theme:

- [ ] Every button is easy to tap and nothing is cut off or overlaps.
- [ ] Georgian text reads naturally (note anything that sounds formal or odd).
- [ ] Back, reload and opening a link a second time keep the page where it was.

## Reporting what you find

For each problem: the section and step, what you expected, what happened, and a screenshot. Include the page's
address if it is an invitation or guest link: it is a test link, so it is safe to share.

## Starting again

Delete the test project (Project Settings → General → Delete project) and start from step 1, or keep it and make new
weddings. Never run `build/test-project.sql` or a grant in the live project.
