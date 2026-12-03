import { ICON } from './panels.js';
import { $, appState, esc, t, uid } from './core.js';
import { commit } from './state.js';
import { okMapUrl } from './invites.js';
/* T1 day timetable: a wedding day often has several places (church, civil registration, reception). The couple list
   the parts in the Event panel; each has a name, time, place and map link. They live in the plan
   (S.event.parts: [{id, name, time, place, map}]), sorted by time, and the invitation cards show them instead of the
   start time and venue. Guests will see them on their invitation link (T2, T3). Part of the planner; see js/README.md. */
const MAX = 6,
  SUGGEST = ['church', 'civil', 'photo', 'feast'];

// The parts as stored, cleaned: at most MAX, sorted by time (parts without a time last, in the order added).
function partsOf(e) {
  return (Array.isArray(e.parts) ? e.parts : [])
    .filter(x => x && typeof x === 'object' && x.id)
    .slice(0, MAX)
    .map(x => ({
      id: String(x.id),
      name: String(x.name || ''),
      time: /^\d\d:\d\d$/.test(x.time || '') ? x.time : '',
      place: String(x.place || ''),
      map: String(x.map || '')
    }));
}
function sortParts(list) {
  return list
    .map((x, i) => [x, i])
    .sort(([a, i], [b, j]) => (a.time && b.time ? a.time.localeCompare(b.time) : a.time ? -1 : b.time ? 1 : 0) || i - j)
    .map(([x]) => x);
}
// Parts worth showing to guests: those with a name or a place.
const shownParts = e => partsOf(e).filter(x => x.name.trim() || x.place.trim());

/* ---------- the Event panel field ---------- */
function timetableField(e) {
  const L = partsOf(e);
  let h = `<fieldset class="field ttfield"><legend class="lbl">${t('ttTitle')}</legend><p class="muted small" id="tt-h">${t('ttHint')}</p>`;
  L.forEach((x, k) => {
    const ok = okMapUrl(x.map),
      nm = x.name.trim() || t('ttPartN', { n: k + 1 }),
      a = `data-ti="${esc(x.id)}"`;
    h += `<div class="ttpart" role="group" aria-label="${esc(nm)}">
      <div class="row2 top"><label class="field"><span class="lbl">${t('ttName')}</span><input class="inp" ${a} data-tt="name" maxlength="60" value="${esc(x.name)}" placeholder="${esc(t('ttS_church'))}"></label>
      <label class="field"><span class="lbl">${t('ttTime')}</span><input class="inp" type="time" ${a} data-tt="time" value="${esc(x.time)}"></label></div>
      <label class="field"><span class="lbl">${t('ttPlace')}</span><input class="inp" ${a} data-tt="place" maxlength="200" value="${esc(x.place)}" placeholder="${esc(t('ttPlacePh'))}"></label>
      <label class="field"><span class="lbl">${t('evMap')}</span><input class="inp" type="url" inputmode="url" maxlength="500" ${a} data-tt="map" value="${esc(x.map)}" placeholder="https://maps.app.goo.gl/…"${ok ? '' : ` aria-invalid="true" aria-describedby="tt-bad-${esc(x.id)}"`}>${ok ? '' : `<span class="small err" id="tt-bad-${esc(x.id)}">${t('evMapBad')}</span>`}</label>
      <div class="row"><button type="button" class="btn sm" data-ttdel="${esc(x.id)}">${ICON.close}<span>${esc(t('ttDel', { name: nm }))}</span></button></div></div>`;
  });
  if (L.length < MAX) {
    const used = new Set(L.map(x => x.name.trim()));
    const sug = SUGGEST.map(k => t('ttS_' + k)).filter(n => !used.has(n));
    h += `<div class="row ttadd"><button type="button" class="btn sm" data-ttadd="">${t('ttAdd')}</button>${sug
      .map(n => `<button type="button" class="chip" data-ttadd="${esc(n)}">+ ${esc(n)}</button>`)
      .join('')}</div>`;
  } else h += `<p class="muted small">${esc(t('ttMax', { n: MAX }))}</p>`;
  return h + '</fieldset>';
}
function setParts(fn) {
  commit(() => {
    const e = appState.S.event;
    e.parts = sortParts(fn(partsOf(e)));
    if (!e.parts.length) delete e.parts;
  });
}
/* Clicks: add a part (empty or a suggestion) and remove one; true when handled. */
function ttClick(b) {
  const d = b.dataset;
  if (d.ttadd != null) {
    const id = uid();
    setParts(L => (L.length < MAX ? [...L, { id, name: d.ttadd, time: '', place: '', map: '' }] : L));
    $(`[data-ti="${id}"][data-tt="${d.ttadd ? 'time' : 'name'}"]`)?.focus();
    return true;
  }
  if (d.ttdel) {
    const L = partsOf(appState.S.event),
      k = L.findIndex(x => x.id === d.ttdel);
    setParts(list => list.filter(x => x.id !== d.ttdel));
    // focus the next part's remove button, else the add button
    const next = partsOf(appState.S.event)[Math.min(k, L.length - 2)];
    (next ? $(`[data-ttdel="${next.id}"]`) : $('[data-ttadd=""]'))?.focus();
    return true;
  }
  return false;
}
/* Changes to a part's fields (on change, like the other Event fields); true when handled. */
function ttChange(el) {
  const f = el.dataset?.tt,
    id = el.dataset?.ti;
  if (!f || !id) return false;
  const v = f === 'time' ? el.value : el.value.trim();
  setParts(L => L.map(x => (x.id === id ? Object.assign({}, x, { [f]: v }) : x)));
  $(`[data-ti="${id}"][data-tt="${f}"]`)?.focus();
  return true;
}

export { partsOf, shownParts, timetableField, ttChange, ttClick };
