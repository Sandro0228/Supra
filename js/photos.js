import { $, appState, esc, t, tn } from './core.js';
import { toast } from './state.js';
import { logSafe } from './panels.js';
/* PH2b: guests send photos to the couple's album from their invitation page (migrations 023 and 025). See
   js/README.md. photo_info says whether the camera shows (never a lock or a price: without the photo wall, nothing).
   Each photo is shrunk on the phone (about 2000 px JPEG and a 400 px thumbnail), then sent one at a time: a slot
   (photo_begin), both files into it, photo_done. On a bad signal each step is tried again a few times; then the photo
   waits with "Try again", and goes again by itself when the phone is back online. */
const PH = { tok: '', dev: null, info: null, items: [], busy: false, msg: '', n: 0, render: null, at: '' };
const BIG = 2000,
  SMALL = 400,
  TRIES = 4,
  PHOTO_MAX = 5242880,
  THUMB_MAX = 307200;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function call(fn, args) {
  const a = Object.assign({ p_token: PH.tok }, PH.dev ? { p_device: PH.dev } : {}, args);
  const { data, error } = await appState.SB.rpc(fn, a);
  if (error) throw error;
  return data || {};
}
// where the section sits: at the top while photos can be sent, near the end before and after the day
const placeOf = () =>
  !PH.info ? '' : PH.info.status === 'open' ? 'top' : /^(soon|closed)$/.test(PH.info.status) ? 'end' : '';

/* PH2c: the public guest page has no invitation, so a phone sends photos under a random key kept on it
   (localStorage supra.photoKey; no name). null when the browser keeps nothing: then the page shows no camera. */
function photoKey() {
  const ok = k => /^[A-Za-z0-9_-]{16,64}$/.test(k || '');
  try {
    let k = localStorage.getItem('supra.photoKey');
    if (!ok(k)) {
      const abc = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
      k = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => abc[b & 63]).join('');
      localStorage.setItem('supra.photoKey', k);
    }
    return ok(localStorage.getItem('supra.photoKey')) ? k : null;
  } catch (e) {
    return null;
  }
}
/* Load photo_info for this page's token (a household, a person, or the guest page with its device key). */
async function photosLoad(tok, dev, render) {
  PH.tok = tok;
  PH.dev = dev || null;
  PH.render = render;
  try {
    PH.info = await call('photo_info', {});
  } catch (e) {
    logSafe('photo_info', e);
    PH.info = null;
  }
  if (!/^(soon|open|closed)$/.test(PH.info?.status || '')) PH.info = null;
  // the page stays open into the morning of the day: look again when photos open
  if (PH.info?.status === 'soon') {
    const ms = Date.parse(PH.info.opens) - Date.now();
    if (ms > 0 && ms < 864e5) setTimeout(() => photosLoad(PH.tok, PH.dev, PH.render), ms + 1000);
  }
  photoPaint();
}

function stateLabel(it) {
  return t(
    {
      wait: 'phWait',
      shrink: 'phShrink',
      up: it.retrying ? 'phRetrying' : 'phUp',
      done: 'phDone',
      err: 'phErr',
      bad: 'phErr',
      refused: 'phErr'
    }[it.state]
  );
}
function photoItem(it, i) {
  const n = i + 1;
  return `<li class="rph is-${it.state}">${
    it.url
      ? `<img src="${esc(it.url)}" alt="${esc(t('phPhotoN', { n }))}">`
      : `<span class="rphnone">${esc(t('phPhotoN', { n }))}</span>`
  }<span class="rphst">${esc(stateLabel(it))}</span>${
    it.state === 'err'
      ? `<button type="button" class="btn" data-phretry="${it.k}" aria-label="${esc(t('phRetryA11y', { n }))}">${t('phRetry')}</button>`
      : ''
  }${
    it.state === 'done'
      ? `<button type="button" class="btn" data-phdel="${it.k}"${it.busy ? ' aria-busy="true" disabled' : ''} aria-label="${esc(t('phRemoveA11y', { n }))}">${t('phRemove')}</button>`
      : ''
  }${it.state === 'bad' ? `<span class="rphwhy">${t('phBad')}</span>` : ''}</li>`;
}
/* The section for the page (where: 'top' | 'end'): '' when there is nothing to show there. */
function photoSection(where) {
  const I = PH.info;
  if (!I || placeOf() !== where) return '';
  // before and after the day, a quiet note; on the day, a card with the camera
  const head = `<section class="rphotos${I.status === 'open' ? '' : ' rphquiet'}" id="rphotos" aria-labelledby="rphotos-h"><h2 id="rphotos-h" tabindex="-1">${t('phH')}</h2>`;
  if (I.status === 'soon') return head + `<p class="rnote">${t('phSoon')}</p></section>`;
  if (I.status === 'closed')
    return head + `<p class="rnote">${t('phClosed')}</p>${PH.items.length ? photoGrid() : ''}</section>`;
  const going = PH.items.filter(x => x.state === 'wait' || x.state === 'shrink' || x.state === 'up').length,
    can = !I.full && I.left > 0;
  return `${head}<p class="rnote">${t('phLead')}</p>
    <p class="rphcount">${esc(tn('phSent', I.sent || 0))}${can ? ` · ${esc(tn('phLeft', I.left))}` : ''}</p>
    ${!can ? `<p class="rnote">${esc(I.full ? t('phFull') : tn('phLimit', I.limit || 0))}</p>` : ''}
    ${can ? `<div class="racts"><button type="button" class="btn${appState.MODE === 'rsvp' ? ' primary' : ''}" data-ph="add">${t('phAdd')}</button></div><input type="file" id="phfile" accept="image/*" multiple hidden>` : ''}
    <p class="rphprog" role="status">${going ? esc(t('phGoing', { count: going })) : ''}</p>
    <p class="gerr" role="alert">${esc(PH.msg)}</p>
    ${PH.items.length ? photoGrid() : ''}</section>`;
}
const photoGrid = () => `<ul class="rphgrid">${PH.items.map(photoItem).join('')}</ul>`;

/* Redraw only the photo section (keeping focus on the same control), or the whole page when it moves or appears. */
function photoPaint() {
  const el = $('#rphotos'),
    where = placeOf(),
    html = where ? photoSection(where) : '';
  if (PH.at !== where || !el !== !html) {
    PH.at = where;
    PH.render?.();
    return;
  }
  if (!el) return;
  const a = document.activeElement,
    k = a && el.contains(a) ? ['data-ph', 'data-phretry', 'data-phdel'].find(x => a.hasAttribute(x)) : null,
    sel = k ? `[${k}="${a.getAttribute(k)}"]` : null;
  el.outerHTML = html;
  if (k) ($('#rphotos ' + sel) || $('#rphotos-h'))?.focus();
}

/* Shrinking on the phone: browsers turn the picture by its EXIF orientation when decoding (createImageBitmap). */
async function jpeg(bmp, max, q, cap) {
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height)),
    w = Math.max(1, Math.round(bmp.width * k)),
    h = Math.max(1, Math.round(bmp.height * k)),
    c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  for (let qq = q; ; qq -= 0.15) {
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', qq));
    if (!b) throw new Error('encode');
    if (b.size <= cap || qq < 0.3) return b;
  }
}
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  try {
    return { big: await jpeg(bmp, BIG, 0.85, PHOTO_MAX), small: await jpeg(bmp, SMALL, 0.75, THUMB_MAX) };
  } finally {
    if (bmp.close) bmp.close();
  }
}

// A step tried again on a bad signal (1 s, 2 s, 4 s); errors marked final are not (a closed slot).
async function retry(fn, it) {
  for (let i = 0; ; i++) {
    try {
      const r = await fn();
      it.retrying = false;
      return r;
    } catch (e) {
      if (e.final || i >= TRIES - 1) throw e;
      it.retrying = true;
      photoPaint();
      await sleep(1000 * 2 ** i);
    }
  }
}
async function upload(name, blob) {
  const { error } = await appState.SB.storage
    .from('photos')
    .upload(name, blob, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  if (!error || String(error.statusCode) === '409') return; // 409: it arrived on an earlier try
  const e = new Error(error.message || 'upload');
  e.final = String(error.statusCode) === '403'; // the slot is closed (over two hours): ask for a new one
  throw e;
}
// The server said no: this photo and the ones still waiting stop (or wait, for the hourly limit).
function refused(it, s) {
  const st = s.status,
    rest = PH.items.filter(x => x === it || x.state === 'wait');
  if (st === 'rate_limited') {
    PH.msg = t('phRate');
    rest.forEach(x => (x.state = 'err'));
    return;
  }
  if (st === 'full') PH.info.full = true;
  if (st === 'limit') PH.info.left = 0;
  if (st === 'closed' || st === 'locked' || st === 'unavailable') PH.info.status = 'closed';
  PH.msg = st === 'full' ? t('phFull') : st === 'limit' ? tn('phLimit', s.limit || PH.info.limit || 0) : t('phErrNow');
  rest.forEach(x => (x.state = 'refused'));
}
async function sendOne(it) {
  if (!it.big) {
    it.state = 'shrink';
    photoPaint();
    try {
      Object.assign(it, await shrink(it.file));
      it.url = URL.createObjectURL(it.small);
      it.file = null;
    } catch (e) {
      logSafe('photo shrink', e);
      it.state = 'bad';
      return;
    }
  }
  it.state = 'up';
  photoPaint();
  try {
    if (!it.slot) {
      const s = await retry(
        () => call('photo_begin', { p_bytes: it.big.size, p_thumb_bytes: it.small.size, p_type: 'image/jpeg' }),
        it
      );
      if (s.status !== 'ok') return refused(it, s);
      it.slot = s;
      it.up = [];
      PH.info.left = Math.max(0, PH.info.left - 1);
    }
    for (const [blob, name] of [
      [it.big, it.slot.path],
      [it.small, it.slot.thumb]
    ]) {
      if (it.up.includes(name)) continue;
      await retry(() => upload(name, blob), it);
      it.up.push(name);
    }
    const d = await retry(() => call('photo_done', { p_id: it.slot.id }), it);
    if (d.status === 'ok') {
      it.state = 'done';
      PH.info.sent = (PH.info.sent || 0) + 1;
    } else if (d.status === 'missing') {
      it.up = [];
      it.state = 'err';
    } else refused(it, d);
  } catch (e) {
    logSafe('photo upload', e);
    if (e.final) {
      it.slot = null; // a new slot next time
      PH.info.left += 1;
    }
    it.state = 'err';
  }
}
async function pump() {
  if (PH.busy) return;
  PH.busy = true;
  try {
    for (let it; (it = PH.items.find(x => x.state === 'wait')); ) {
      await sendOne(it);
      photoPaint();
    }
  } finally {
    PH.busy = false;
    photoPaint();
  }
}
/* Photos picked (or taken) on the phone: as many as this guest may still send, the first ones first. */
function photoPick(input) {
  const files = [...(input.files || [])].filter(f => !f.type || f.type.startsWith('image/'));
  input.value = '';
  if (!files.length || !PH.info) return;
  const queued = PH.items.filter(x => x.state === 'wait' || (x.state === 'shrink' && !x.slot)).length,
    room = Math.max(0, PH.info.left - queued),
    take = files.slice(0, room);
  PH.msg = files.length > room ? tn('phTooMany', room) : '';
  for (const f of take) PH.items.push({ k: ++PH.n, file: f, state: 'wait' });
  photoPaint();
  pump();
}
async function photoDelete(it) {
  it.busy = true;
  photoPaint();
  let r;
  try {
    r = await call('photo_delete', { p_id: it.slot.id });
  } catch (e) {
    logSafe('photo_delete', e);
    r = {};
  }
  it.busy = false;
  if (r.status === 'ok') {
    PH.items.splice(PH.items.indexOf(it), 1);
    if (it.url) URL.revokeObjectURL(it.url);
    PH.info.sent = Math.max(0, (PH.info.sent || 0) - 1);
    PH.info.left += 1;
    PH.msg = '';
    toast(t('phRemoved'));
    photoPaint();
    ($('#rphotos [data-ph="add"]') || $('#rphotos-h'))?.focus();
    return;
  }
  PH.msg = t('phErrNow');
  photoPaint();
}
/* Clicks on the page: true when it was one of ours. */
function photoClick(b) {
  if (b.dataset.ph === 'add') {
    $('#phfile')?.click();
    return true;
  }
  const k = +(b.dataset.phretry || b.dataset.phdel || 0),
    it = k && PH.items.find(x => x.k === k);
  if (!it) return false;
  if (b.dataset.phretry) {
    it.state = 'wait';
    PH.msg = '';
    photoPaint();
    pump();
  } else if (!it.busy) photoDelete(it);
  return true;
}
window.addEventListener('online', () => {
  if (!PH.info || PH.info.status !== 'open') return;
  const back = PH.items.filter(x => x.state === 'err');
  if (!back.length) return;
  back.forEach(x => (x.state = 'wait'));
  pump();
});

export { photoClick, photoKey, photoPick, photoSection, photosLoad };
