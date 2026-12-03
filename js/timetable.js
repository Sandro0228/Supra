import { ICON, det, logSafe, radios } from './panels.js';
import { $, appState, esc, t, uid } from './core.js';
import { commit, toast } from './state.js';
import { INV, invPut, invRender, okMapUrl } from './invites.js';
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
/* T4: who decides who goes where. 'guests' (the default): every household is invited to every part. 'couple': the
   couple tick the parts for each household (invites.parts; null = every part), as the server does (migration 015). */
const coupleDecides = e => e.partsWho === 'couple' && shownParts(e).length > 0;
const invitedTo = (inv, x) => !Array.isArray(inv?.parts) || inv.parts.includes(x.id);
// The parts one household is invited to (every part unless the couple decide).
const partsFor = (e, inv) => shownParts(e).filter(x => !coupleDecides(e) || !inv || invitedTo(inv, x));
// From ticked ids to what invites.parts stores: null when every part is ticked (so later parts are included too).
function storeParts(ids) {
  const all = shownParts(appState.S.event).map(x => x.id),
    keep = all.filter(id => ids.includes(id));
  return keep.length === all.length ? null : keep;
}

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
  if (shownParts(e).length)
    h += `<div class="field ttwho"><span class="lbl">${t('ttWho')}</span>${radios(
      t('ttWho'),
      ['guests', 'couple'].map(k => ({
        attr: `data-ttwho="${k}"`,
        cls: 'chip cardtext',
        on: (e.partsWho === 'couple' ? 'couple' : 'guests') === k,
        html: esc(t('ttWho_' + k))
      }))
    )}<p class="muted small">${t(e.partsWho === 'couple' ? 'ttWhoCoupleHint' : 'ttWhoGuestsHint')}${
      e.partsWho === 'couple'
        ? ` <button type="button" class="linkbtn" data-panel="invites">${t('ttOpenInv')}</button>`
        : ''
    }</p></div>`;
  return h + '</fieldset>';
}
function setParts(fn) {
  commit(() => {
    const e = appState.S.event;
    e.parts = sortParts(fn(partsOf(e)));
    if (!e.parts.length) delete e.parts;
  });
}
/* Clicks: add a part (empty or a suggestion), remove one, who decides, and the "who goes where" table's columns;
   true when handled. */
function ttClick(b) {
  const d = b.dataset;
  if (d.ttwho) {
    commit(() => {
      if (d.ttwho === 'couple') appState.S.event.partsWho = 'couple';
      else delete appState.S.event.partsWho;
    });
    $(`[data-ttwho="${d.ttwho}"]`)?.focus();
    return true;
  }
  if (d.ipall) {
    ipColumn(d.ipall);
    return true;
  }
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
  if (el.dataset?.ipinv) {
    ipCell(el);
    return true;
  }
  if (el.dataset?.ifpart) {
    const f = INV.form;
    if (f) {
      const ticked = [...document.querySelectorAll('[data-ifpart]')].filter(x => x.checked).map(x => x.dataset.ifpart);
      f.parts = storeParts(ticked);
    }
    return true;
  }
  const f = el.dataset?.tt,
    id = el.dataset?.ti;
  if (!f || !id) return false;
  const v = f === 'time' ? el.value : el.value.trim();
  setParts(L => L.map(x => (x.id === id ? Object.assign({}, x, { [f]: v }) : x)));
  $(`[data-ti="${id}"][data-tt="${f}"]`)?.focus();
  return true;
}

/* ---------- the Invitations tab (T4, T5) ---------- */
// T5: how many people are coming to each part: everyone coming whose household is invited to it and who didn't
// leave it out (an answer without parts means the whole day).
function partCounts() {
  const e = appState.S.event,
    P = shownParts(e);
  if (P.length < 2 || !INV.list) return '';
  const n = Object.fromEntries(P.map(x => [x.id, 0]));
  INV.list
    .filter(i => !i.revoked && i.answer)
    .forEach(i => {
      const people = [...Object.values(i.answer.members || {}).filter(m => m.coming), ...(i.answer.extras || [])];
      people.forEach(m =>
        P.forEach(x => {
          if ((!coupleDecides(e) || invitedTo(i, x)) && (!Array.isArray(m.parts) || m.parts.includes(x.id))) n[x.id]++;
        })
      );
    });
  return `<h3 class="small lbl">${t('ipCounts')}</h3><ul class="ipcounts">${P.map(
    x => `<li><span>${esc(partLabel(x))}</span><b>${n[x.id]}</b></li>`
  ).join('')}</ul>`;
}
// The invitation form's "Invited to" boxes, when the couple decide.
function formParts(f) {
  const e = appState.S.event;
  if (!coupleDecides(e)) return '';
  return `<fieldset class="field"><legend class="lbl">${t('ipFormTitle')}</legend>${shownParts(e)
    .map(
      x =>
        `<label class="check"><input type="checkbox" data-ifpart="${esc(x.id)}"${invitedTo(f, x) ? ' checked' : ''}> <span>${esc(partLabel(x))}</span></label>`
    )
    .join('')}</fieldset>`;
}
const partLabel = x => [x.time, x.name.trim() || x.place.trim()].filter(Boolean).join(' ');
// "Who goes where": one row per invitation, one box per part, and a button per column for everyone at once.
function partsTable() {
  const e = appState.S.event,
    L = (INV.list || []).filter(i => !i.revoked);
  if (!coupleDecides(e) || !L.length) return '';
  const P = shownParts(e);
  const head = P.map(x => {
    const all = L.every(i => invitedTo(i, x));
    return `<th scope="col"><span>${esc(partLabel(x))}</span><button type="button" class="linkbtn" data-ipall="${esc(x.id)}">${esc(t(all ? 'ipNone' : 'ipAll'))}<span class="sr"> · ${esc(partLabel(x))}</span></button></th>`;
  }).join('');
  const rows = L.map(
    i =>
      `<tr><th scope="row">${esc(i.name || '')}</th>${P.map(
        x =>
          `<td><label class="ipc"><input type="checkbox" data-ipinv="${esc(i.id)}" data-ippart="${esc(x.id)}"${invitedTo(i, x) ? ' checked' : ''} aria-label="${esc(t('ipCell', { name: i.name || '', part: partLabel(x) }))}"></label></td>`
      ).join('')}</tr>`
  ).join('');
  return det(
    'invparts',
    t('ipTitle'),
    `<p class="small muted">${t('ipHint')}</p><div class="iptable"><table><thead><tr><td></td>${head}</tr></thead><tbody>${rows}</tbody></table></div>`
  );
}
async function ipSave(i, parts) {
  const { data, error } = await appState.SB.from('invites').update({ parts }).eq('id', i.id).select().single();
  if (error) throw error;
  invPut(data);
}
async function ipCell(el) {
  const i = INV.list?.find(x => x.id === el.dataset.ipinv);
  if (!i) return;
  const P = shownParts(appState.S.event),
    ticked = P.filter(x => (x.id === el.dataset.ippart ? el.checked : invitedTo(i, x))).map(x => x.id);
  try {
    await ipSave(i, storeParts(ticked));
  } catch (e) {
    logSafe('invparts', e);
    toast(t('invSaveErr'));
  }
  invRender(`[data-ipinv="${CSS.escape(i.id)}"][data-ippart="${CSS.escape(el.dataset.ippart)}"]`);
}
// A column's button: everyone to this part, or (when everyone is already invited) no one.
async function ipColumn(pid) {
  const P = shownParts(appState.S.event),
    L = (INV.list || []).filter(i => !i.revoked),
    x = P.find(p => p.id === pid);
  if (!x) return;
  const on = !L.every(i => invitedTo(i, x));
  try {
    for (const i of L) {
      if (invitedTo(i, x) === on) continue;
      const ticked = P.filter(p => (p.id === pid ? on : invitedTo(i, p))).map(p => p.id);
      await ipSave(i, storeParts(ticked));
    }
  } catch (e) {
    logSafe('invparts', e);
    toast(t('invSaveErr'));
  }
  invRender(`[data-ipall="${CSS.escape(pid)}"]`);
}

export {
  coupleDecides as coupleDecidesFor,
  formParts,
  partCounts,
  partsFor,
  partsOf,
  partsTable,
  shownParts,
  timetableField,
  ttChange,
  ttClick
};
