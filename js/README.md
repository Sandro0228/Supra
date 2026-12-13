# Planner code (`app.html`)

The planner, the public "find my seat" page and the RSVP page are one program made of ES modules. `app.html` loads only `main.js`, which imports the others and then calls `boot()`.

| File | What it holds |
|---|---|
| `main.js` | Entry point: imports every module, exposes `window.__supra` for tests, calls `boot()` |
| `core.js` | Shared helpers (`$`, `esc`, `uid`), text (`t`, `tn`, `UL`), name matching (`skel`), choices (`OPT`, meals, palettes), the character drawing, drawings loading (`loadImages`, `lookImages`), and **`appState`** |
| `state.js` | Plan helpers: `mkGuest`, `normalize`, `markDirty`, `commit`, `undo`, drafts, toasts |
| `layout.js` | Table geometry, "Arrange tables", view rotation, seating rules |
| `draw.js` | Drawing the plan as SVG (`planSVG`) |
| `panels.js` | Top bar, side panels (Event, Guests, Invitations, Share), guest-link settings, inspector, `ICON` |
| `actions.js` | `renderAll`, `renderPlan` and every click, key and input handler in the planner |
| `files.js` | Saving (`savePlan`), downloads (PNG, PDF, place cards, caterer list, CSV, Excel export), the modal |
| `access.js` | Plans: the event's plan (`loadAccess`), the free guest limit used by `commit()`, the Guests-panel meter and the "get the event pass" panel |
| `import.js` | Guest import: reading Excel/CSV (own CSV reader for Georgian text), column detection, the preview with column mapping and duplicates, applying it as one undoable change |
| `history.js` | Version history: the History section of the Event panel, Restore, restore points (`addRestorePoint`) |
| `conflict.js` | Two tabs or devices: the version check behind `savePlan`, the "which version to keep" question, loading a newer plan when the tab comes back |
| `guest.js` | Public "find my seat" page (`/e/<token>`), `route()` |
| `rsvp.js` | Household RSVP page (`/r/<token>`) |
| `album.js` | PH3a the Photos tab (`appState.panel === 'photos'`): the couple's album from `photos` (ready rows, 1000 at a time), thumbnails and the full photo through signed URLs (an hour), who sent it, the per-guest share (`S.event.photoPer`); without the photo wall `lockBox('photos')`; module state `AL`; PH3b hide and delete (one in the viewer or several chosen, `AL.pick`). |
| `albumsave.js` | PH3c "Download the photos" in the Photos tab (`dlBox`, `dlClick`): the photos "Sent by" shows as ZIP files of up to 200, fetched through signed URLs four at a time with retries |
| `zip.js` | A small ZIP writer (`makeZip`, `crc32`): stored files, UTF-8 names; no imports |
| `photos.js` | PH2b/PH2c the photo wall on the invitation page and the find-my-seat page (`photoKey`, the phone's random key there): `photo_info` (`photosLoad`), the "Your photos" section (`photoSection('top' \| 'end')`), shrinking on the phone, the upload queue with retries (`photoPick`, `photoClick`); redraws only its own section |
| `guestalbum.js` | PH4c "The couple's album" on the invitation page and the find-my-seat page (`guestAlbumLoad`, `guestAlbumSection`, `guestAlbumClick`): `album_info`, pages from the Edge Function `album-photos`, one photo at a time; no names |
| `listview.js` | List view (C2): "Plan / List" switch (`appState.view`, remembered per device), the plan as tables of guests; rows reuse `clickSeat` / `selectItem` / the waiting list; C6 picking (`appState.pick`) and the bulk bar (`pickBar`, `bulk`) |
| `quicklist.js` | G2 quick list typing: `parseQuickList()` reads `# group` headings (side from bride/groom words), couples with `&` and partners with `+ wife` / `+1` (one household, `hh`), and the live counts under the Add guests box; `cleanLine()` cleans text pasted from WhatsApp or Notes (G3b) |
| `groups.js` | G4 groups suggested from shared surnames after a paste or an import (`suggestGroups`, `offerGroups`, `groupHintBox`, `makeGroups`); the box then offers "Seat by groups" |
| `minimap.js` | C4 minimap: a small overview of the room above the zoom bar while the plan is bigger than the view (desktop only); click or drag on it to move the view (`drawMinimap` from `renderPlan`, `updateMinimap` on scroll and zoom) |
| `cards.js` | F2 invitation cards: the card designer in the Invitations tab (`cardPanel`, `cardClick`, `appState.cardOpen`), `cardSVG()` draws one A6 card (viewBox 0 0 420 592) in the card's own language from `S.event.card` (`cardOf`) |
| `packs.js` | X1a design packs: `PACKS` (id, card designs), `PACK_PRICE`, `packOf`, `packOwned` (from `features.packs`) and `packArt()`, the drawings of the packs' card designs (or, for a pack with `art`, its picture; `packEmbed` before printing) |
| `pagelook.js` | X1c the card's design on the guests' pages: `planLook`, `pageDesign` (from `appState.PLOOK` on guest pages), `lookHead()` around the page's heading, and the card designer's switch (`lookField`, `lookInput`) |
| `intro.js` | X2 the animated invitation: `playIntro({names, date, lang})` loads the scene's layers (`art/intro/<scene>/`, `SCENES`), plays it over the page (clouds part, layers settle, names written in; Skip, Escape, a tap) or shows it still under reduce motion, and leaves it out when the pictures are slow; `cover` hides the page while a guest's opening loads; `introSeen`/`introDone` keep it to once per invitation link on each phone (X2c) |
| `timetable.js` | T1 day timetable: the parts of the day (church, civil registration, reception…) in the Event panel (`timetableField`, `ttClick`, `ttChange`), stored as `S.event.parts` sorted by time (`partsOf`, `shownParts`); the cards show them |
| `families.js` | G6b family links: the Guests tab's "Ask the families" section (`famSection`): make a link (label, side, group), copy / WhatsApp / QR, turn off, new link; links live in `public.family_links` (migration 017), saved at once, not undoable |
| `familypage.js` | G6c the family page (`/f/<token>`, `appState.MODE === 'family'`): relatives paste the guests from their side (the quick-list parser), send them (`family_send`) and see what their link sent; `appState.F` is `family_get`'s answer |
| `invites.js` | Invitations tab, `eventCols()`, and answers flowing into the plan (`invRefresh`, `invApply`) |
| `pay.js` | E1c paying from the plans panel: with `SUPRA_CONFIG.payments` on, a Pay button per plan card (`payButton`, `payClick` → the Edge Function `checkout`, then the bank's page), and coming back with `?pay=<order>` (`payReturn`: asks `checkout` every 3 s for about a minute, `PAYWAIT`; paid reloads `event_access`) |
| `ptour.js` | O3 the planner's guided tour (`startPlannerTour`, `ptourSeen`): eight steps over the hall, layout tools, tabs, Plan / List and the ? button, in a modal `<dialog id="ptour">`; first open on a device (`supra.ptour`) and from the hint's "Show me around" |
| `boot.js` | `boot()`: picks the page (planner, guest page or RSVP) and loads its data |

## Rules
1. **Each file imports what it uses and exports what others use.** `import { renderAll } from './actions.js';`. Circular imports are fine for functions.
2. **State that several files change lives in `appState`** (`core.js`): the plan `appState.S`, the selection `appState.sel`, the open `appState.panel`, `appState.MODE` and so on. A module can't reassign another module's variable, so never add a top-level `let` that other files need to change. Add it to `appState` instead. A `let` that only its own file changes is fine and can still be exported for reading.
3. **Nothing runs at load time except definitions and event-listener setup.** Modules run in dependency order, not file order, so code at the top of a file must not call into other files or read their `const`/`let` values. Startup work belongs in `boot()`. (Assigning `onclick = () => …` is fine: it runs later.)
4. **Don't name a local variable `appState`.** It would hide the shared one.
5. Classic scripts loaded before the modules (`config.js`, `assets.js`, `names.js`, `i18n.js`, `brand.js`) put their values on `window` (`SUPRA_CONFIG`, `SUPRA_IMG`, `SupraNames`, `SUPRA_I18N`, `SupraLogo`). Modules use them from there.

A broken import or load-order mistake shows up as a page error in the browser tests (`python3 tests/e2e/run_all.py`): every test fails on any page error.

New code goes in the file for its topic. If a file grows past roughly 400 lines of logic, split it by topic and import from the new file.
