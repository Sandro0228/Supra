/* List view (C2): the same plan as a list, one section per table with its guests in seat order, then the guests
   without a seat. Easier than the drawing on a phone, with a screen reader, or in a 300-guest hall. Rows use the
   plan's own handlers (clickSeat, selectItem, the waiting list), so the inspector does all the editing.
   C6: checkboxes pick several guests; the bar above the list changes them together, one undoable step each. */
import { $, MEALS, MEAL_LBL, SIDES, SIDE_COL, appState, esc, isHost, roleLabel, t, tn } from './core.js';
import { T, commit, tName, toast, where } from './state.js';
import { invDropGuests, invHolding } from './invites.js';

const VIEW_KEY = 'supra.view';
function storedView() {
  try {
    return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'plan';
  } catch (e) {
    return 'plan';
  }
}
// whether this device has a Plan / List choice made by hand (B3d keeps it)
function hasStoredView() {
  try {
    return localStorage.getItem(VIEW_KEY) !== null;
  } catch (e) {
    return false;
  }
}
function setView(v) {
  appState.view = v === 'list' ? 'list' : 'plan';
  try {
    localStorage.setItem(VIEW_KEY, appState.view);
  } catch (e) {}
}

// "Plan | List" over the canvas
function renderViewSwitch() {
  const sw = $('#viewsw');
  if (!sw) return;
  sw.setAttribute('aria-label', t('lvSwitch'));
  sw.innerHTML = [
    ['plan', 'lvPlan'],
    ['list', 'lvList']
  ]
    .map(
      ([k, l]) =>
        `<button type="button" role="radio" data-view="${k}" aria-checked="${appState.view === k}" tabindex="${appState.view === k ? 0 : -1}">${esc(t(l))}</button>`
    )
    .join('');
  const list = appState.view === 'list';
  $('#canvas').classList.toggle('listmode', list);
  $('#listview').hidden = !list;
}

const sideTxt = g =>
  g.side ? `<i class="dot" style="background:${SIDE_COL[g.side]}" aria-hidden="true"></i>${esc(t(g.side))}` : '';
const mealTxt = g => (g.meal ? esc(t(MEAL_LBL[g.meal] || g.meal)) : '');
const isPicked = id => appState.pick.includes(id);
// the couple (hosts, H1) can't be picked: nothing in the bar applies to them
const pickBox = g =>
  `<td class="lvpk">${g && !isHost(g) ? `<input type="checkbox" data-pick="${esc(g.id)}" aria-label="${esc(t('pkOne', { n: g.name }))}"${isPicked(g.id) ? ' checked' : ''}>` : ''}</td>`;
function row(g, cells, cls) {
  return `<tr${cls ? ` class="${cls}"` : ''}>${pickBox(g)}${cells}<td class="lvside">${g ? sideTxt(g) : ''}</td><td class="lvgroup">${g ? esc(g.group || '') : ''}</td><td class="lvmeal">${g ? mealTxt(g) : ''}</td><td class="lvallergy">${g ? esc(g.allergies || '') : ''}</td></tr>`;
}
// in each section's heading: pick everyone in it (a table, or the unseated guests); shown on phones too
const sectionBox = (key, ids, label) => {
  const n = ids.filter(isPicked).length;
  return ids.length
    ? `<input type="checkbox" class="lvpkall" data-pickt="${esc(key)}" aria-label="${esc(t('pkAll', { n: label }))}"${n && n === ids.length ? ' checked' : ''}${n && n < ids.length ? ' data-mixed="1"' : ''}>`
    : '';
};
const head = first => {
  return `<thead><tr><th scope="col" class="lvpk"><span class="sr">${esc(t('pkCol'))}</span></th><th scope="col" class="lvnum">${esc(first)}</th><th scope="col">${esc(t('lvGuest'))}</th><th scope="col" class="lvside">${esc(t('lvSide'))}</th><th scope="col" class="lvgroup">${esc(t('lvGroup'))}</th><th scope="col" class="lvmeal">${esc(t('lvMeal'))}</th><th scope="col" class="lvallergy">${esc(t('allergies'))}</th></tr></thead>`;
};

function tableSection(x) {
  const S = appState.S,
    sel = appState.sel,
    taken = x.seats.filter(Boolean).length,
    free = x.seats.length - taken,
    picked = sel.kind === 'table' && sel.t === x.id,
    hid = 'lvh-' + x.id;
  const rows = x.seats
    .map((id, i) => {
      const g = id && S.guests[id],
        on = sel.kind === 'seat' && sel.t === x.id && sel.i === i,
        label = g
          ? `${esc(g.name)}${roleLabel(g) ? ` <small class="lvrole">${esc(roleLabel(g))}</small>` : ''}`
          : `<span class="muted">${esc(t(appState.waitSel ? 'lvSeatHere' : 'lvEmpty'))}</span>`;
      return row(
        g,
        `<td class="lvnum">${i + 1}</td><td><button type="button" class="lvname" data-lseat="${esc(x.id)}:${i}" aria-current="${on}">${label}</button></td>`,
        (on ? 'on' : '') + (g ? '' : ' empty')
      );
    })
    .join('');
  return `<section class="lvtable${picked ? ' on' : ''}" aria-labelledby="${hid}">
    <h3 id="${hid}">${sectionBox(
      x.id,
      x.seats.filter(id => id && !isHost(S.guests[id])),
      tName(x)
    )}<button type="button" class="lvtname" data-ltable="${esc(x.id)}" aria-current="${picked}">${esc(tName(x))}</button><span class="muted small">${esc(tn('nSeatsTaken', taken))}${free ? ` · ${esc(tn('nFree', free))}` : ''}</span></h3>
    <table class="lvgrid">${head(t('lvSeat'))}<tbody>${rows}</tbody></table></section>`;
}
function waitingSection() {
  const S = appState.S;
  if (!S.waiting.length) return '';
  const rows = S.waiting
    .map(id => {
      const g = S.guests[id];
      if (!g) return '';
      const on = appState.waitSel === id;
      return row(
        g,
        `<td class="lvnum">–</td><td><button type="button" class="lvname" data-wait="${esc(id)}" aria-pressed="${on}">${esc(g.name)}</button></td>`,
        on ? 'on' : ''
      );
    })
    .join('');
  return `<section class="lvtable lvwait" aria-labelledby="lvh-wait"><h3 id="lvh-wait">${sectionBox('wait', S.waiting, t('waitingTitle'))}<span>${esc(t('waitingTitle'))}</span><span class="muted small">${esc(tn('nUnseated', S.waiting.length))}</span></h3>
    <p class="muted small">${esc(t(appState.waitSel ? 'lvPickSeat' : 'lvPickGuest'))}</p>
    <table class="lvgrid">${head('')}<tbody>${rows}</tbody></table></section>`;
}
function renderList() {
  const box = $('#listview');
  if (!box) return;
  const S = appState.S;
  box.setAttribute('aria-label', t('lvA11y'));
  appState.pick = pickedIds();
  const keep = groupBox(box);
  box.innerHTML = `${pickBar()}<div class="lvinner">${waitingSection()}${S.tables.map(tableSection).join('')}${
    S.tables.length ? '' : `<p class="muted">${esc(t('lvNoTables'))}</p>`
  }</div>`;
  box.querySelectorAll('[data-mixed]').forEach(c => (c.indeterminate = true));
  keep();
}

/* ---------- C6: the bar for the picked guests ---------- */
// The bar sits above the list in the list view, and floats over the drawing in the plan view (C6b).
const pickRoot = () => (appState.view === 'list' ? '#listview' : '#pickfloat');
/* A rebuilt bar keeps what was typed in its group box (and the focus there), so picking one more guest doesn't
   throw the text away. Returns a function to call after the new markup is in place. */
function groupBox(root) {
  const el = root.querySelector('#pk-group');
  if (!el || !el.value) return () => {};
  const v = el.value,
    had = document.activeElement === el;
  return () => {
    const n = root.querySelector('#pk-group');
    if (!n) return;
    n.value = v;
    if (had) n.focus({ preventScroll: true });
  };
}
let lastBar = null; // the floating bar's markup last written (innerHTML never reads back the same string)
function renderPickFloat() {
  const f = $('#pickfloat');
  if (!f) return;
  const html = appState.view === 'list' || appState.readOnly ? '' : pickBar();
  if (html === lastBar) return; // unchanged: no rebuild, no layout read on every plan redraw
  lastBar = html;
  const keep = groupBox(f);
  f.hidden = !html;
  f.innerHTML = html;
  keep();
  // room under the plan, so the tables behind the bar can be scrolled up into view
  const sc = $('#scroller');
  if (sc) sc.style.paddingBottom = html ? f.offsetHeight + 16 + 'px' : '';
}
// re-render whichever holds the bar (the list redraws its rows too; the plan redraws itself on commit)
function renderPicks() {
  if (appState.view === 'list') renderList();
  else renderPickFloat();
}
const pickedIds = () => appState.pick.filter(id => appState.S.guests[id] && !isHost(appState.S.guests[id]));
function pickBar() {
  appState.pick = pickedIds();
  const ids = pickedIds();
  if (!ids.length) return '';
  const S = appState.S,
    // a table qualifies when its free seats fit the picked guests who aren't already there
    fits = x => x.seats.filter(v => !v).length >= ids.filter(id => !x.seats.includes(id)).length,
    seatOpts = S.tables
      .filter(x => ids.some(id => !x.seats.includes(id)))
      .map(
        x =>
          `<option value="${esc(x.id)}"${fits(x) ? '' : ' disabled'}>${esc(tName(x))} (${esc(tn('nFree', x.seats.filter(v => !v).length))})</option>`
      )
      .join('');
  return `<div class="lvbar" role="toolbar" aria-label="${esc(t('pkBar'))}">
    <span class="lvbarn" aria-live="polite">${esc(tn('pkN', ids.length))}</span>
    <div class="lvbarrow">${SIDES.map(k => `<button type="button" class="chip" data-bulk="side:${k}">${k ? `<i class="dot" style="background:${SIDE_COL[k]}" aria-hidden="true"></i>` : ''}${esc(t(k || 'sideNone'))}</button>`).join('')}</div>
    <div class="lvbarrow">
      <select id="pk-meal" aria-label="${esc(t('pkMeal'))}"><option value="" selected disabled>${esc(t('pkMeal'))}</option>${MEALS.map(m => `<option value="${m || '__none'}">${esc(t(MEAL_LBL[m] || m))}</option>`).join('')}</select>
      <span class="pkgroup"><input id="pk-group" class="inp" placeholder="${esc(t('pkGroupPh'))}" aria-label="${esc(t('lvGroup'))}"><button type="button" class="btn sm" data-bulk="group">${esc(t('pkGroupSet'))}</button></span>
      ${seatOpts ? `<select id="pk-table" aria-label="${esc(t('pkSeatAt'))}"><option value="" selected disabled>${esc(t('pkSeatAt'))}</option>${seatOpts}</select>` : ''}
    </div>
    <div class="lvbarrow">
      ${ids.some(id => where(id)) ? `<button type="button" class="btn sm" data-bulk="unseat">${esc(t('toWaiting'))}</button>` : ''}
      <button type="button" class="btn sm danger" data-bulk="remove">${esc(tn('pkRemove', ids.length))}</button>
      <button type="button" class="linkbtn" data-bulk="clear">${esc(t('pkClear'))}</button>
    </div>
    <div class="pkmini"><button type="button" class="btn sm" data-view="list">${esc(t('pkInList'))}</button><button type="button" class="linkbtn" data-bulk="clear">${esc(t('pkClear'))}</button></div>
    ${appState.confirmK === 'bulkdel' ? `<div class="confirm danger" role="alert"><span>${esc(tn('pkRemoveQ', ids.length))}${invHolding(ids).length ? ' ' + esc(t('rmInvNote')) : ''}</span><div class="row"><button type="button" class="btn sm danger" data-bulk="remove-yes">${esc(tn('pkRemove', ids.length))}</button><button type="button" class="btn sm" data-bulk="cancel">${esc(t('pkKeep'))}</button></div></div>` : ''}
  </div>`;
}
function togglePick(id, on) {
  const P = new Set(appState.pick);
  on ? P.add(id) : P.delete(id);
  appState.pick = [...P];
}
function pickSection(key, on) {
  const S = appState.S,
    ids = (key === 'wait' ? S.waiting : (T(key)?.seats || []).filter(Boolean)).filter(id => !isHost(S.guests[id]));
  ids.forEach(id => togglePick(id, on));
}
// one undoable step per change; returns false when nothing changed
function bulk(kind, val) {
  const ids = pickedIds(),
    S = appState.S;
  if (!ids.length) return false;
  const take = id => {
    const w = where(id);
    if (w) w.t.seats[w.i] = null;
    S.waiting = S.waiting.filter(v => v !== id);
  };
  if (kind === 'side') commit(() => ids.forEach(id => (S.guests[id].side = val)));
  else if (kind === 'meal') commit(() => ids.forEach(id => (S.guests[id].meal = val)));
  else if (kind === 'group') commit(() => ids.forEach(id => (S.guests[id].group = val)));
  else if (kind === 'unseat')
    commit(() =>
      ids.forEach(id => {
        if (!where(id)) return;
        take(id);
        S.waiting.push(id);
      })
    );
  else if (kind === 'seat') {
    const x = T(val),
      need = x ? ids.filter(id => !x.seats.includes(id)) : [];
    const free = x ? x.seats.map((v, i) => (v ? -1 : i)).filter(i => i >= 0) : [];
    if (!x || !need.length || free.length < need.length) return false;
    commit(() =>
      need.forEach((id, k) => {
        take(id);
        x.seats[free[k]] = id;
      })
    );
  } else if (kind === 'remove') {
    appState.confirmK = null;
    if (appState.sel.kind === 'seat') appState.sel = { kind: null };
    if (ids.includes(appState.waitSel)) appState.waitSel = null;
    appState.pick = [];
    commit(() => {
      ids.forEach(id => {
        take(id);
        delete S.guests[id];
      });
      S.rules = S.rules.filter(r => !ids.includes(r.a) && !ids.includes(r.b));
    });
    invDropGuests(ids);
    toast(tn('pkRemoved', ids.length));
    return true;
  } else return false;
  toast(tn('pkDone', ids.length));
  return true;
}

export {
  bulk,
  pickRoot,
  pickSection,
  renderList,
  renderPickFloat,
  renderPicks,
  renderViewSwitch,
  setView,
  storedView,
  hasStoredView,
  togglePick
};
