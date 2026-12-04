import { $, UL, appState, esc, setDocLang, setLang, t, tn } from './core.js';
import { toast } from './state.js';
import { logSafe } from './panels.js';
import { fmtDate } from './guest.js';
import { fatal } from './boot.js';
import { parseQuickList } from './quicklist.js';
/* G6c the family page (/f/<token>): relatives the couple sent a link to type or paste the guests from their side.
   The server sends only this link's own names (family_get) and checks every list (family_send, migration 017); nothing
   reaches the couple's plan until they add it (G6d). Phone first. Part of the planner (app.html); see js/README.md. */
let FTXT = '',
  FBUSY = false,
  FERR = '';
const STATUS = { waiting: 'fpWaiting', added: 'fpAdded', declined: 'fpDeclined' };

// What the box will send: the quick list's names, groups from "# headings" and households ("Giorgi & Ana", "+ wife").
function famList(text) {
  const batch = Date.now().toString(36);
  return parseQuickList(text).map(r => ({
    name: r.name,
    group: r.group || '',
    hh: r.hh ? `${batch}-${r.hh}` : ''
  }));
}
function famCount(list) {
  if (!list.length) return '';
  const groups = {};
  list.forEach(r => r.group && (groups[r.group] = (groups[r.group] || 0) + 1));
  const g = Object.entries(groups);
  return `<span>${esc(tn('qlN', list.length))}</span>${g.length ? `<span>${g.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</span>` : ''}`;
}
function famPageRender() {
  const F = appState.F,
    ev = F.event || {},
    closed = F.status === 'closed',
    names = F.names || [];
  document.body.classList.add('guestmode');
  setDocLang(UL());
  document.title = [t('fpTitle'), ev.name, 'Supra'].filter(Boolean).join(' · ');
  const who = F.link?.label ? t('fpFor', { label: F.link.label }) : '';
  let h = `<div class="gwrap rwrap fwrap">
    <div class="glang" role="radiogroup" aria-label="${esc(t('language'))}">${[
      ['en', 'English'],
      ['ka', 'ქართული']
    ]
      .map(
        ([k, l]) =>
          `<button type="button" role="radio" data-glang="${k}" aria-checked="${UL() === k}" tabindex="${UL() === k ? 0 : -1}" lang="${k}">${l}</button>`
      )
      .join('')}</div>
    <header class="rhead">${ev.date ? `<p class="gdate">${esc(fmtDate(ev.date))}</p>` : ''}<h1>${esc(ev.name || 'Supra')}</h1>
      <p class="rlead">${esc(t('fpLead'))}</p>${who ? `<p class="fwho">${esc(who)}</p>` : ''}</header>`;
  if (closed) h += `<p class="gnone rclosed" role="status">${t('fpClosed')}</p>`;
  else {
    const list = famList(FTXT);
    h += `<section class="fadd" aria-labelledby="fadd-h"><h2 id="fadd-h">${t('fpAddTitle')}</h2>
      <label class="gfield"><span>${t('fpNames')}</span><textarea id="fnames" class="ginput rin" rows="8" maxlength="12000" placeholder="${esc(t('qlPh')).replace(/\n/g, '&#10;')}" aria-describedby="fhow">${esc(FTXT)}</textarea></label>
      <p class="rnote fhow" id="fhow">${esc(t('fpHow'))}</p>
      <p class="small qlinfo" id="fcount" aria-live="polite">${famCount(list)}</p>
      <p id="ferr" class="gerr" role="alert" tabindex="-1">${esc(FERR)}</p>
      <button type="button" class="btn primary rsend" data-fsend${FBUSY ? ' aria-busy="true" disabled' : ''}>${FBUSY ? t('rsvpSending') : t('fpSend')}</button>
      <p class="rnote">${esc(tn('fpLeft', F.left ?? 150))}</p></section>`;
  }
  if (names.length)
    h += `<section class="fsent" aria-labelledby="fsent-h"><h2 id="fsent-h" tabindex="-1">${esc(tn('fpSentN', names.length))}</h2><ul class="rsum">${names
      .map(
        n => `<li data-fid="${esc(n.id)}"><span class="rn">${esc(n.name)}${n.group ? `<small class="fgroup">${esc(n.group)}</small>` : ''}</span>
          <span class="fright"><span class="fstatus fs-${esc(n.status)}">${t(STATUS[n.status] || 'fpWaiting')}</span>
          ${!closed && n.status === 'waiting' ? `<button type="button" class="linkbtn fback" data-fback="${esc(n.id)}">${t('fpTakeBack')}<span class="sr"> · ${esc(n.name)}</span></button>` : ''}</span></li>`
      )
      .join('')}</ul><p class="rnote">${t('fpSentHint')}</p></section>`;
  h += `<footer class="gpowered"><span>${esc(t('poweredBy'))}</span>${window.SupraLogo({ kind: 'full', width: 100, alt: UL() === 'ka' ? '' : 'Supra', cls: 'gplogo' })}</footer></div>`;
  $('#guest').innerHTML = h;
}
async function famSend() {
  if (FBUSY) return;
  const list = famList(FTXT);
  if (!list.length) {
    FERR = t('fpNeedNames');
    famPageRender();
    $('#fnames')?.focus();
    return;
  }
  FBUSY = true;
  FERR = '';
  famPageRender();
  let r;
  try {
    const { data, error } = await appState.SB.rpc('family_send', { p_token: appState.FTOK, p_names: list });
    if (error) throw error;
    r = data || { status: 'error' };
  } catch (e) {
    logSafe('family', e);
    r = { status: 'error' };
  }
  FBUSY = false;
  if (r.status === 'unavailable') {
    fatal(t('fpGone'));
    return;
  }
  if (r.status === 'ok' || r.status === 'full' || r.status === 'closed') {
    appState.F = r;
    if (r.status === 'ok') {
      FTXT = '';
      toast(r.added ? tn('fpSentToast', r.added) : t('fpNothingNew'));
    } else if (r.status === 'full') FERR = t('fpFull');
    famPageRender();
    (r.status === 'ok' ? $('#fsent-h') || $('#fnames') : $('#ferr'))?.focus();
    return;
  }
  FERR = t(r.status === 'rate_limited' ? 'fpRate' : 'fpErr');
  famPageRender();
  $('#ferr')?.focus();
}
async function famTakeBack(id) {
  try {
    const { data, error } = await appState.SB.rpc('family_withdraw', { p_token: appState.FTOK, p_id: id });
    if (error) throw error;
    if (data?.status === 'unavailable') return fatal(t('fpGone'));
    appState.F = data;
    toast(t('fpTakenBack'));
  } catch (e) {
    logSafe('family', e);
    toast(t('fpErr'));
  }
  famPageRender();
  ($('.fback') || $('#fnames'))?.focus();
}
function famPageClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.glang) {
    setLang(b.dataset.glang);
    famPageRender();
    $(`[data-glang="${b.dataset.glang}"]`)?.focus();
    return;
  }
  if (b.dataset.fsend !== undefined) return famSend();
  if (b.dataset.fback) return famTakeBack(b.dataset.fback);
}
function famPageInput(e) {
  if (e.target.id !== 'fnames') return;
  FTXT = e.target.value;
  const c = $('#fcount');
  if (c) c.innerHTML = famCount(famList(FTXT));
  if (FERR) {
    FERR = '';
    const p = $('#ferr');
    if (p) p.textContent = '';
  }
}

export { famPageClick, famPageInput, famPageRender };
