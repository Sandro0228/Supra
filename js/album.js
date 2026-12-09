import { appState, esc, t, tn } from './core.js';
import { commit } from './state.js';
import { dhead, focusKeyOf, logSafe, renderLeft } from './panels.js';
import { feat, lockBox } from './access.js';
import { fmtDate } from './guest.js';
import { fmtWhen } from './rsvp.js';
import { dlBox, dlClick } from './albumsave.js';
/* PH3a: the Photos tab, the couple's album (migration 023). See js/README.md. Rows come from `photos` (owner-only
   RLS, ready ones only); the files are private, so thumbnails and full photos are shown through signed URLs that last
   an hour (the storage policy lets the couple read their own photos' files). Without the photo wall the tab shows
   what it does and its price (lockBox). AL is this module's state. PH3b: the couple hide photos from guests (`hidden`,
   the only column they may change) or delete them (`photos_remove`; the purge removes the files), one at a time in the
   viewer or several chosen in the grid (AL.pick). */
const AL = {
  list: null,
  busy: false,
  err: '',
  at: 0,
  who: '',
  shown: 60,
  view: null,
  urls: {},
  asking: false,
  pick: null, // a Set of chosen ids while choosing
  ask: '', // 'del' (the chosen photos) or 'one' (the one in the viewer): asking before deleting
  doing: false,
  note: ''
};
const PAGE = 60,
  ROWS = 1000, // PostgREST hands out at most 1000 rows at a time
  URL_LIFE = 3600,
  ID_BATCH = 100;

async function albumLoad() {
  if (!appState.SB || !appState.ROW || AL.busy) return;
  AL.busy = true;
  AL.err = '';
  try {
    const all = [];
    for (let from = 0; ; from += ROWS) {
      const { data, error } = await appState.SB.from('photos')
        .select('id,path,thumb,kind,who_key,by_name,hidden,created_at')
        .eq('event_id', appState.ROW.id)
        .eq('state', 'ready')
        .order('created_at', { ascending: false })
        .range(from, from + ROWS - 1);
      if (error) throw error;
      all.push(...(data || []));
      if (!data || data.length < ROWS) break;
    }
    // photos arriving while the pages load shift the next page by a row: keep each photo once
    const seen = new Set();
    AL.list = all
      .filter(p => !seen.has(p.id) && seen.add(p.id))
      .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
    if (AL.view && !AL.list.some(p => p.id === AL.view)) AL.view = null;
  } catch (e) {
    logSafe('photos', e);
    AL.err = t('alLoadErr');
  }
  AL.busy = false;
  AL.at = Date.now();
  albumRender();
}
function albumRender(focus) {
  if (appState.panel !== 'photos' || appState.sel.kind) return;
  const fk = focus || focusKeyOf(document.activeElement);
  renderLeft();
  const el = fk && document.querySelector(fk);
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
}

// who sent it: each household or person, the find-my-seat page's phones together, the couple
const whoKey = p => (p.kind === 'guest' ? 'page' : p.kind === 'couple' ? 'couple' : p.who_key);
const whoName = p => (p.kind === 'guest' ? t('alFromPage') : p.kind === 'couple' ? t('alYours') : p.by_name || '');
const shownList = () => (AL.list || []).filter(p => !AL.who || (AL.who === 'hidden' ? p.hidden : whoKey(p) === AL.who));

/* Signed URLs for what is on screen (thumbnails of the shown page, the photo being viewed), asked in one call. */
async function albumUrls() {
  if (AL.asking || !AL.list) return;
  const now = Date.now(),
    fresh = n => AL.urls[n] && AL.urls[n].until > now,
    want = shownList()
      .slice(0, AL.shown)
      .map(p => p.thumb);
  const v = AL.view && AL.list.find(p => p.id === AL.view);
  if (v) want.push(v.path);
  const names = want.filter(n => !fresh(n));
  if (!names.length) return;
  AL.asking = true;
  try {
    const { data, error } = await appState.SB.storage.from('photos').createSignedUrls(names, URL_LIFE);
    if (error) throw error;
    for (const x of data || [])
      if (x.signedUrl) AL.urls[x.path] = { url: x.signedUrl, until: now + (URL_LIFE - 300) * 1000 };
  } catch (e) {
    logSafe('photo urls', e);
    for (const n of names) AL.urls[n] = { url: '', until: now + 30000 }; // try again a little later
  }
  AL.asking = false;
  albumRender();
}
const urlOf = n => AL.urls[n]?.url || '';

// today in Tbilisi (UTC+4, no summer time), as the server counts the keeping date
const tbToday = () => new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/* PH4b: how long the album is kept. From the wedding day on, the days left (red in the last week); "Keep 3 more
   months" opens the plans panel. */
function keepLine(f, d) {
  const until = f.photosUntil;
  if (!until) return '';
  const today = tbToday(),
    left = daysBetween(today, until),
    started = d && today >= d,
    date = fmtDate(until);
  const text = !started
    ? t('alUntil', { date })
    : left <= 0
      ? t('alLastDay', { date })
      : tn('alDaysLeft', left, { date });
  return `<p class="alkeep${started && left <= 7 ? ' soon' : ''}">${esc(text)} <button type="button" class="linkbtn" data-getplan="keep">${esc(t('alKeepMore', { p: 19 }))}</button></p>`;
}
// nearly full (90 %) or full: "More room" opens the plans panel
function roomLine(f, n) {
  if (!AL.list || !f.photoCap || n < f.photoCap * 0.9) return '';
  return `<p class="alroom${n >= f.photoCap ? ' full' : ''}">${esc(t(n >= f.photoCap ? 'alFull' : 'alNearFull'))} <button type="button" class="linkbtn" data-getplan="room">${esc(t('alMoreRoom'))}</button></p>`;
}
/* PH4a/b: the couple share the album with guests (S.event.albumShared; off unless they turn it on). Guests never see
   hidden photos or who sent them (migration 026). */
function shareField(f) {
  const on = appState.S.event.albumShared === true,
    seen = (AL.list || []).filter(p => !p.hidden).length,
    hint = f.photosUntil ? t('alShareHint', { date: fmtDate(f.photosUntil) }) : t('alShareHint0');
  return `<div class="field alshare"><label class="check"><input type="checkbox" id="al-share"${on ? ' checked' : ''} aria-describedby="al-share-hint"> ${t('alShare')}</label>
    <small id="al-share-hint" class="muted">${esc(hint)}${on && AL.list ? ' ' + esc(tn('alShareN', seen)) : ''}</small></div>`;
}
function albumStatus() {
  const f = appState.ACCESS?.features || {},
    d = appState.S.event.date,
    n = (AL.list || []).length;
  return `<div class="alstat">
    <p>${d ? esc(t('alWhen', { date: fmtDate(d) })) : `${esc(t('alNoDate'))} <button type="button" class="linkbtn" data-panel="event">${t('invOpenEvent')}</button>`}</p>
    ${AL.list && f.photoCap ? `<p class="alcount">${esc(t('alCount', { count: n, cap: f.photoCap }))}</p>` : ''}
    ${roomLine(f, n)}
    ${keepLine(f, d)}
    ${shareField(f)}
    <label class="field alper"><span>${t('alPer')}</span><input id="al-per" type="number" min="1" max="2000" step="1" inputmode="numeric" value="${esc(String(appState.S.event.photoPer || 200))}" aria-describedby="al-per-hint"><small id="al-per-hint" class="muted">${t('alPerHint')}</small></label>
  </div>`;
}
function albumViewer(p) {
  const L = shownList(),
    i = L.indexOf(p),
    u = urlOf(p.path) || urlOf(p.thumb),
    name = whoName(p),
    when = fmtWhen(p.created_at);
  return `<div class="alview" role="group" aria-label="${esc(t('alPhotoA11y', { name, when }))}">
    <button type="button" class="linkbtn" data-al="back">${t('alBack')}</button>
    <div class="albig">${u ? `<img src="${esc(u)}" alt="${esc(t('alPhotoA11y', { name, when }))}">` : `<p class="muted" role="status">${t('alLoading')}</p>`}</div>
    <p class="alwho"><b>${esc(name)}</b><span class="muted">${esc(when)}</span>${p.hidden ? `<span class="altag">${t('alHidden')}</span>` : ''}</p>
    <div class="row alnav"><button type="button" class="btn sm" data-al="prev"${i <= 0 ? ' disabled' : ''}>${t('alPrev')}</button><span class="muted small">${esc(t('alNofM', { n: i + 1, m: L.length }))}</span><button type="button" class="btn sm" data-al="next"${i >= L.length - 1 ? ' disabled' : ''}>${t('alNext')}</button></div>
    ${urlOf(p.path) ? `<a class="linkbtn" href="${esc(urlOf(p.path))}" target="_blank" rel="noopener noreferrer">${t('alOpenFull')}</a>` : ''}
    ${
      AL.ask === 'one'
        ? delAsk(1)
        : `<div class="row alact"><button type="button" class="btn sm" data-al="${p.hidden ? 'show1' : 'hide1'}"${AL.doing ? ' disabled' : ''}>${t(p.hidden ? 'alShow' : 'alHide')}</button><button type="button" class="btn sm danger" data-al="del1"${AL.doing ? ' disabled' : ''}>${t('alDelete')}</button></div>`
    }
  </div>`;
}
function delAsk(n) {
  return `<div class="confirm danger" role="alert"><span>${esc(tn('alDelQ', n))}</span><div class="row"><button type="button" class="btn sm danger" data-al="del-yes"${AL.doing ? ' disabled' : ''}>${t('alDelYes')}</button><button type="button" class="btn sm" data-al="del-no">${t('alKeep')}</button></div></div>`;
}
/* The bar over the grid while choosing: how many, choose all, hide, show, delete, done. */
function pickBar() {
  const n = AL.pick.size,
    off = !n || AL.doing ? ' disabled' : '';
  return `<div class="alpick" role="group" aria-label="${esc(t('alPickA11y'))}">
    <p class="alchosen" aria-live="polite">${esc(tn('alChosen', n))}</p>
    <div class="row"><button type="button" class="btn sm" data-al="${n ? 'none' : 'all'}">${t(n ? 'alPickNone' : 'alPickAll')}</button><button type="button" class="btn sm" data-al="hide"${off}>${t('alHide')}</button><button type="button" class="btn sm" data-al="show"${off}>${t('alShow')}</button><button type="button" class="btn sm danger" data-al="del"${off}>${t('alDelete')}</button><button type="button" class="btn sm" data-al="done">${t('alDone')}</button></div>
    ${AL.ask === 'del' && n ? delAsk(n) : ''}
    <p class="small muted">${t('alHiddenHint')}</p>
  </div>`;
}
function albumGrid() {
  const all = AL.list,
    groups = new Map();
  for (const p of all) {
    const k = whoKey(p);
    if (!groups.has(k)) groups.set(k, { name: whoName(p), n: 0 });
    groups.get(k).n++;
  }
  const L = shownList(),
    page = L.slice(0, AL.shown),
    hid = all.filter(p => p.hidden).length;
  const pick =
    groups.size > 1 || hid
      ? `<label class="field alwhof"><span>${t('alWho')}</span><select id="al-who"><option value="">${esc(t('alAll', { count: all.length }))}</option>${[
          ...groups
        ]
          .sort((a, b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name))
          .map(
            ([k, g]) => `<option value="${esc(k)}"${AL.who === k ? ' selected' : ''}>${esc(g.name)} (${g.n})</option>`
          )
          .join(
            ''
          )}${hid ? `<option value="hidden"${AL.who === 'hidden' ? ' selected' : ''}>${esc(t('alHiddenOnly', { count: hid }))}</option>` : ''}</select></label>`
      : '';
  return `${pick}${AL.pick ? pickBar() : ''}<ul class="algrid${AL.pick ? ' picking' : ''}">${page
    .map(p => {
      const u = urlOf(p.thumb),
        a = t('alPhotoA11y', { name: whoName(p), when: fmtWhen(p.created_at) });
      const on = AL.pick && AL.pick.has(p.id);
      return `<li><button type="button" class="alth${p.hidden ? ' is-hidden' : ''}${on ? ' is-picked' : ''}" data-alview="${esc(p.id)}" aria-label="${esc(p.hidden ? a + ', ' + t('alHidden') : a)}"${AL.pick ? ` aria-pressed="${on}"` : ''}>${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : ''}${p.hidden ? `<span class="altag">${t('alHidden')}</span>` : ''}</button></li>`;
    })
    .join(
      ''
    )}</ul>${L.length > AL.shown ? `<div class="row"><button type="button" class="btn sm" data-al="more">${t('alMore')}</button></div>` : ''}`;
}
/* The Photos tab (renderLeft). */
function albumPanel() {
  let h = dhead(t('tabPhotos'));
  if (!feat('photos')) return h + lockBox('photos', 'photos');
  if (AL.err)
    h += `<div class="confirm danger" role="alert"><span>${esc(AL.err)}</span><div class="row"><button type="button" class="btn sm" data-al="reload">${t('alRetry')}</button></div></div>`;
  const v = AL.view && AL.list && AL.list.find(p => p.id === AL.view);
  if (v) {
    setTimeout(albumUrls);
    return h + `<p class="alnote" role="status">${esc(AL.note)}</p>` + albumViewer(v);
  }
  h += albumStatus();
  if (!AL.list) return h + (AL.err ? '' : `<p class="muted" role="status">${t('alLoading')}</p>`);
  h += `<div class="row alrow"><button type="button" class="btn sm" data-al="reload"${AL.busy ? ' aria-busy="true" disabled' : ''}>${t('alRefresh')}</button>${AL.list.length && !AL.pick ? `<button type="button" class="btn sm" data-al="pick">${t('alPick')}</button>` : ''}</div>`;
  h += `<p class="alnote" role="status">${esc(AL.note)}</p>`;
  if (!AL.pick) h += dlBox();
  if (!AL.list.length) return h + `<p class="muted alempty">${t('alEmpty')}</p>`;
  setTimeout(albumUrls);
  return h + albumGrid();
}
/* Opening the tab loads the album (again after 30 s). */
function albumOpen() {
  if (feat('photos') && !AL.busy && !AL.err && (AL.list === null || Date.now() - AL.at > 30000)) setTimeout(albumLoad);
}
/* Hide or show photos: only `hidden` changes (023's policy). */
async function setHidden(ids, hidden) {
  AL.doing = true;
  AL.note = '';
  albumRender();
  // in batches: every id goes into the address, which a few hundred would make too long for the server
  let error = null;
  for (let i = 0; i < ids.length && !error; i += ID_BATCH)
    ({ error } = await appState.SB.from('photos')
      .update({ hidden })
      .eq('event_id', appState.ROW.id)
      .in('id', ids.slice(i, i + ID_BATCH)));
  AL.doing = false;
  if (error) {
    logSafe('photo hide', error);
    AL.note = t('alSaveErr');
  } else {
    for (const p of AL.list) if (ids.includes(p.id)) p.hidden = hidden;
    AL.note = tn(hidden ? 'alHid' : 'alShown', ids.length);
    if (AL.who === 'hidden' && !AL.list.some(p => p.hidden)) AL.who = '';
  }
  albumRender();
}
/* Delete photos for good: rows are marked at once, the purge function removes the files (PH1b). */
async function remove(ids) {
  AL.doing = true;
  AL.note = '';
  albumRender();
  const { error } = await appState.SB.rpc('photos_remove', { p_ids: ids });
  AL.doing = false;
  AL.ask = '';
  if (error) {
    logSafe('photos remove', error);
    AL.note = t('alSaveErr');
    albumRender();
    return;
  }
  const gone = new Set(ids),
    L = shownList();
  let focus = '[data-al="pick"]';
  if (AL.view && gone.has(AL.view)) {
    // the viewer moves on to the next photo, or back to the album after the last one
    const i = L.findIndex(p => p.id === AL.view),
      next =
        L.slice(i + 1).find(p => !gone.has(p.id)) ||
        L.slice(0, i)
          .reverse()
          .find(p => !gone.has(p.id));
    AL.view = next ? next.id : null;
    focus = next ? '[data-al="back"]' : '[data-al="reload"]';
  }
  AL.list = AL.list.filter(p => !gone.has(p.id));
  if (AL.pick) {
    for (const id of ids) AL.pick.delete(id);
    focus = '[data-al="done"]';
  }
  if (AL.who && !shownList().length) AL.who = '';
  AL.note = tn('alDeleted', ids.length);
  albumRender(focus);
}
function albumClick(b) {
  if (dlClick(b)) return true;
  if (b.dataset.alview && AL.pick) {
    const id = b.dataset.alview;
    if (AL.pick.has(id)) AL.pick.delete(id);
    else AL.pick.add(id);
    AL.ask = '';
    albumRender(`[data-alview="${CSS.escape(id)}"]`);
    return true;
  }
  if (b.dataset.alview) {
    AL.view = b.dataset.alview;
    AL.ask = '';
    AL.note = '';
    albumRender('[data-al="back"]');
    return true;
  }
  const k = b.dataset.al;
  if (!k) return false;
  const picked = () => (AL.list || []).filter(p => AL.pick && AL.pick.has(p.id)).map(p => p.id);
  if (k === 'reload') {
    AL.err = '';
    albumLoad();
  } else if (k === 'pick') {
    AL.pick = new Set();
    AL.note = '';
    albumRender('[data-al="all"]');
  } else if (k === 'done') {
    AL.pick = null;
    AL.ask = '';
    albumRender('[data-al="pick"]');
  } else if (k === 'all') {
    for (const p of shownList().slice(0, AL.shown)) AL.pick.add(p.id);
    albumRender('[data-al="none"]');
  } else if (k === 'none') {
    AL.pick.clear();
    AL.ask = '';
    albumRender('[data-al="all"]');
  } else if (k === 'hide' || k === 'show') {
    if (picked().length) setHidden(picked(), k === 'hide');
  } else if (k === 'hide1' || k === 'show1') {
    if (AL.view) setHidden([AL.view], k === 'hide1');
  } else if (k === 'del' || k === 'del1') {
    AL.ask = k === 'del' ? 'del' : 'one';
    albumRender('[data-al="del-no"]');
  } else if (k === 'del-no') {
    const was = AL.ask;
    AL.ask = '';
    albumRender(was === 'one' ? '[data-al="del1"]' : '[data-al="del"]');
  } else if (k === 'del-yes') {
    const ids = AL.ask === 'one' ? [AL.view] : picked();
    if (ids.length && ids[0]) remove(ids);
  } else if (k === 'more') {
    AL.shown += PAGE;
    const L = shownList();
    albumRender(L[AL.shown - PAGE] ? `[data-alview="${CSS.escape(L[AL.shown - PAGE].id)}"]` : null);
  } else if (k === 'back') {
    const id = AL.view;
    AL.view = null;
    AL.ask = '';
    // the photo just viewed stays on screen
    const i = shownList().findIndex(p => p.id === id);
    if (i >= AL.shown) AL.shown = Math.ceil((i + 1) / PAGE) * PAGE;
    albumRender(id ? `[data-alview="${CSS.escape(id)}"]` : null);
  } else if (k === 'prev' || k === 'next') {
    const L = shownList(),
      i = L.findIndex(p => p.id === AL.view),
      j = i + (k === 'next' ? 1 : -1);
    if (L[j]) AL.view = L[j].id;
    AL.ask = '';
    AL.note = '';
    albumRender(`[data-al="${k}"]:not([disabled])`);
    if (!document.activeElement?.dataset?.al) document.querySelector('.alnav .btn:not([disabled])')?.focus();
  }
  return true;
}
function albumInput(e) {
  const el = e.target;
  if (el.id === 'al-share') {
    if (e.type !== 'change') return true;
    const on = el.checked;
    commit(() => {
      if (on) appState.S.event.albumShared = true;
      else delete appState.S.event.albumShared;
    });
    return true;
  }
  if (el.id === 'al-who') {
    if (e.type !== 'change') return true;
    AL.who = el.value;
    AL.shown = PAGE;
    AL.ask = '';
    albumRender('#al-who');
    return true;
  }
  if (el.id === 'al-per') {
    if (e.type !== 'change') return true;
    const v = Math.round(+el.value);
    if (!(v >= 1 && v <= 2000)) {
      el.value = String(appState.S.event.photoPer || 200);
      return true;
    }
    if (v !== (appState.S.event.photoPer || 200))
      commit(() => {
        if (v === 200) delete appState.S.event.photoPer;
        else appState.S.event.photoPer = v;
      });
    return true;
  }
  return false;
}

const albumFilter = () => AL.who;

export { albumClick, albumFilter, albumInput, albumOpen, albumPanel, albumRender, shownList, whoName };
