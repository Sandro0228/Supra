import { appState, esc, t } from './core.js';
import { commit } from './state.js';
import { dhead, focusKeyOf, logSafe, renderLeft } from './panels.js';
import { feat, lockBox } from './access.js';
import { fmtDate } from './guest.js';
import { fmtWhen } from './rsvp.js';
/* PH3a: the Photos tab, the couple's album (migration 023). See js/README.md. Rows come from `photos` (owner-only
   RLS, ready ones only); the files are private, so thumbnails and full photos are shown through signed URLs that last
   an hour (the storage policy lets the couple read their own photos' files). Without the photo wall the tab shows
   what it does and its price (lockBox). AL is this module's state. */
const AL = { list: null, busy: false, err: '', at: 0, who: '', shown: 60, view: null, urls: {}, asking: false };
const PAGE = 60,
  ROWS = 1000, // PostgREST hands out at most 1000 rows at a time
  URL_LIFE = 3600;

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
    AL.list = all.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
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
const shownList = () => (AL.list || []).filter(p => !AL.who || whoKey(p) === AL.who);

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

function albumStatus() {
  const f = appState.ACCESS?.features || {},
    d = appState.S.event.date,
    n = (AL.list || []).length;
  return `<div class="alstat">
    <p>${d ? esc(t('alWhen', { date: fmtDate(d) })) : `${esc(t('alNoDate'))} <button type="button" class="linkbtn" data-panel="event">${t('invOpenEvent')}</button>`}</p>
    ${AL.list && f.photoCap ? `<p class="alcount">${esc(t('alCount', { count: n, cap: f.photoCap }))}</p>` : ''}
    ${f.photosUntil ? `<p class="small muted">${esc(t('alUntil', { date: fmtDate(f.photosUntil) }))}</p>` : ''}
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
    page = L.slice(0, AL.shown);
  const pick =
    groups.size > 1
      ? `<label class="field alwhof"><span>${t('alWho')}</span><select id="al-who"><option value="">${esc(t('alAll', { count: all.length }))}</option>${[
          ...groups
        ]
          .sort((a, b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name))
          .map(
            ([k, g]) => `<option value="${esc(k)}"${AL.who === k ? ' selected' : ''}>${esc(g.name)} (${g.n})</option>`
          )
          .join('')}</select></label>`
      : '';
  return `${pick}<ul class="algrid">${page
    .map(p => {
      const u = urlOf(p.thumb),
        a = t('alPhotoA11y', { name: whoName(p), when: fmtWhen(p.created_at) });
      return `<li><button type="button" class="alth${p.hidden ? ' is-hidden' : ''}" data-alview="${esc(p.id)}" aria-label="${esc(a)}">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : ''}</button></li>`;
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
    return h + albumViewer(v);
  }
  h += albumStatus();
  if (!AL.list) return h + (AL.err ? '' : `<p class="muted" role="status">${t('alLoading')}</p>`);
  h += `<div class="row alrow"><button type="button" class="btn sm" data-al="reload"${AL.busy ? ' aria-busy="true" disabled' : ''}>${t('alRefresh')}</button></div>`;
  if (!AL.list.length) return h + `<p class="muted alempty">${t('alEmpty')}</p>`;
  setTimeout(albumUrls);
  return h + albumGrid();
}
/* Opening the tab loads the album (again after 30 s). */
function albumOpen() {
  if (feat('photos') && !AL.busy && !AL.err && (AL.list === null || Date.now() - AL.at > 30000)) setTimeout(albumLoad);
}
function albumClick(b) {
  if (b.dataset.alview) {
    AL.view = b.dataset.alview;
    albumRender('[data-al="back"]');
    return true;
  }
  const k = b.dataset.al;
  if (!k) return false;
  if (k === 'reload') {
    AL.err = '';
    albumLoad();
  } else if (k === 'more') {
    AL.shown += PAGE;
    const L = shownList();
    albumRender(L[AL.shown - PAGE] ? `[data-alview="${CSS.escape(L[AL.shown - PAGE].id)}"]` : null);
  } else if (k === 'back') {
    const id = AL.view;
    AL.view = null;
    // the photo just viewed stays on screen
    const i = shownList().findIndex(p => p.id === id);
    if (i >= AL.shown) AL.shown = Math.ceil((i + 1) / PAGE) * PAGE;
    albumRender(id ? `[data-alview="${CSS.escape(id)}"]` : null);
  } else if (k === 'prev' || k === 'next') {
    const L = shownList(),
      i = L.findIndex(p => p.id === AL.view),
      j = i + (k === 'next' ? 1 : -1);
    if (L[j]) AL.view = L[j].id;
    albumRender(`[data-al="${k}"]:not([disabled])`);
    if (!document.activeElement?.dataset?.al) document.querySelector('.alnav .btn:not([disabled])')?.focus();
  }
  return true;
}
function albumInput(e) {
  const el = e.target;
  if (el.id === 'al-who') {
    if (e.type !== 'change') return true;
    AL.who = el.value;
    AL.shown = PAGE;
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

export { albumClick, albumInput, albumOpen, albumPanel };
