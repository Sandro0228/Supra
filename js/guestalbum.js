import { $, appState, esc, t, tn } from './core.js';
import { logSafe } from './panels.js';
import { fmtDate } from './guest.js';
/* PH4c: "The couple's album" on the invitation page and the find-my-seat page, once the couple share it (migration
   026). album_info says whether to show it (never a lock: without sharing, nothing); the photos come a page at a time
   from the Edge Function album-photos with signed URLs for an hour. Guests see no names and save photos one at a
   time (open full size, then save). GA is this module's state. */
const GA = {
  tok: '',
  info: null,
  list: [],
  next: null,
  more: false,
  busy: false,
  err: '',
  view: null,
  render: null,
  at: 0
};
const URL_LIFE = 50 * 60e3; // signed URLs last an hour: fetch again after 50 minutes

/* Load album_info for this page's token, then the first page; never holds up the page. */
async function guestAlbumLoad(tok, render) {
  GA.tok = tok;
  GA.render = render;
  try {
    const { data, error } = await appState.SB.rpc('album_info', { p_token: tok });
    if (error) throw error;
    GA.info = data && data.status === 'ok' && data.count > 0 ? data : null;
  } catch (e) {
    logSafe('album_info', e);
    GA.info = null;
  }
  if (GA.info) await gaPage(true);
  else gaPaint();
}
async function gaPage(first) {
  if (GA.busy) return;
  GA.busy = true;
  GA.err = '';
  if (first) {
    GA.list = [];
    GA.next = null;
  }
  gaPaint();
  try {
    const body = GA.next ? { token: GA.tok, before: GA.next } : { token: GA.tok };
    const { data, error } = await appState.SB.functions.invoke('album-photos', { body });
    if (error) throw error;
    if (data?.status === 'ok') {
      GA.list.push(...(data.photos || []));
      GA.next = data.next || null;
      GA.more = !!data.more;
      GA.at = Date.now();
    } else if (data?.status === 'none' || data?.status === 'unavailable') {
      // turned off meanwhile, or past the keeping date
      GA.info = null;
    } else throw new Error(data?.status || 'no answer');
  } catch (e) {
    logSafe('album-photos', e);
    GA.err = t('gaErr');
  }
  GA.busy = false;
  gaPaint();
}
const gaIdx = () => GA.list.findIndex(p => p.id === GA.view);

function gaViewer(p) {
  const i = gaIdx(),
    total = Math.max(GA.info.count, GA.list.length),
    label = t('gaPhotoNofM', { n: i + 1, m: total });
  return `<div class="gaview" role="group" aria-label="${esc(label)}">
    <button type="button" class="linkbtn" data-ga="back">${t('gaBack')}</button>
    <div class="gabig"><img src="${esc(p.url)}" alt="${esc(label)}"></div>
    <div class="racts ganav"><button type="button" class="btn" data-ga="prev"${i <= 0 ? ' disabled' : ''}>${t('gaPrev')}</button><span class="gaof">${esc(label)}</span><button type="button" class="btn" data-ga="next"${i >= GA.list.length - 1 && !GA.more ? ' disabled' : ''}${GA.busy ? ' aria-busy="true"' : ''}>${t('gaNext')}</button></div>
    <p class="rnote">${t('gaSave')}</p>
    <div class="racts"><a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${t('gaOpen')}</a></div>
  </div>`;
}
/* The section ('' when the couple haven't shared the album). */
function guestAlbumSection() {
  const I = GA.info;
  if (!I) return '';
  const p = GA.view && GA.list.find(x => x.id === GA.view);
  let h = `<section class="ralbum" id="ralbum" aria-labelledby="ralbum-h"><h2 id="ralbum-h" tabindex="-1">${t('gaH')}</h2>
    <p class="rnote">${esc(tn('gaLead', I.count, { date: fmtDate(I.until) }))}</p>`;
  if (p) return h + gaViewer(p) + `<p class="gerr" role="alert">${esc(GA.err)}</p></section>`;
  h += `<ul class="gagrid">${GA.list
    .map(
      (x, i) =>
        `<li><button type="button" class="gath" data-gaview="${esc(x.id)}" aria-label="${esc(t('gaPhotoN', { n: i + 1 }))}"><img src="${esc(x.thumb)}" alt="" loading="lazy"></button></li>`
    )
    .join('')}</ul>`;
  if (GA.busy) h += `<p class="rnote" role="status">${t('gaLoading')}</p>`;
  if (GA.err)
    h += `<p class="gerr" role="alert">${esc(GA.err)}</p><div class="racts"><button type="button" class="btn" data-ga="retry">${t('gaRetry')}</button></div>`;
  else if (GA.more && !GA.busy)
    h += `<div class="racts"><button type="button" class="btn" data-ga="more">${t('gaMore')}</button></div>`;
  return h + '</section>';
}

/* Redraw only the album (keeping focus), or the whole page when it appears or goes. */
function gaPaint(focus) {
  const el = $('#ralbum'),
    html = guestAlbumSection();
  if (!el !== !html) {
    GA.render?.();
    if (focus) $(focus)?.focus();
    return;
  }
  if (!el) return;
  const a = document.activeElement,
    k = a && el.contains(a) ? ['data-ga', 'data-gaview'].find(x => a.hasAttribute(x)) : null,
    sel = focus || (k ? `[${k}="${CSS.escape(a.getAttribute(k))}"]` : null);
  el.outerHTML = html;
  if (sel) ($('#ralbum ' + sel) || $('#ralbum-h'))?.focus();
}

function guestAlbumClick(b) {
  // the signed URLs have run out: start again from the newest photos
  const stale = Date.now() - GA.at > URL_LIFE;
  if (b.dataset.gaview) {
    const id = b.dataset.gaview;
    if (stale) {
      // fresh links first; a photo no longer on the first page leaves the album as it is
      gaPage(true).then(() => {
        if (GA.list.some(p => p.id === id)) {
          GA.view = id;
          gaPaint('[data-ga="back"]');
        } else gaPaint('#ralbum-h');
      });
      return true;
    }
    GA.view = id;
    gaPaint('[data-ga="back"]');
    return true;
  }
  const k = b.dataset.ga;
  if (!k) return false;
  if (k === 'back') {
    const id = GA.view;
    GA.view = null;
    gaPaint(id ? `[data-gaview="${CSS.escape(id)}"]` : null);
    if (stale) gaPage(true);
  } else if (k === 'more' || k === 'retry') {
    if (stale || !GA.list.length) gaPage(true);
    else gaPage(false);
  } else if ((k === 'prev' || k === 'next') && stale) {
    // fresh links, then the same step from the same photo (back to the album if it is no longer on the first page)
    const id = GA.view;
    gaPage(true).then(() => {
      const i = GA.list.findIndex(p => p.id === id),
        p = i < 0 ? null : GA.list[i + (k === 'next' ? 1 : -1)] || GA.list[i];
      GA.view = p ? p.id : null;
      gaPaint(p ? `[data-ga="${k}"]:not([disabled])` : '#ralbum-h');
      if (p && !document.activeElement?.dataset?.ga) $('#ralbum .ganav .btn:not([disabled])')?.focus();
    });
  } else if (k === 'prev' || k === 'next') {
    const i = gaIdx(),
      j = i + (k === 'next' ? 1 : -1);
    if (GA.list[j]) {
      GA.view = GA.list[j].id;
      gaPaint(`[data-ga="${k}"]:not([disabled])`);
    } else if (k === 'next' && GA.more) {
      // the next photo is on the next page
      gaPage(false).then(() => {
        if (GA.list[j]) GA.view = GA.list[j].id;
        gaPaint('[data-ga="next"]');
      });
    }
    if (!document.activeElement?.dataset?.ga) $('#ralbum .ganav .btn:not([disabled])')?.focus();
  }
  return true;
}

export { guestAlbumClick, guestAlbumLoad, guestAlbumSection };
