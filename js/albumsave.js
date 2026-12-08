import { appState, esc, t, tn } from './core.js';
import { logSafe } from './panels.js';
import { offerFile } from './files.js';
import { makeZip } from './zip.js';
import { albumFilter, albumRender, shownList, whoName } from './album.js';
/* PH3c: download the album as ZIP files (js/zip.js), the photos "Sent by" shows. A big album comes in parts of up to
   PART photos, one file each, so the browser never holds 2,000 photos at once; the couple start each part (browsers
   block several downloads in a row). Each photo comes through a short signed URL, four at a time, three tries each;
   photos that still fail are left out and counted. DL is this module's state. */
const PART = 200,
  BATCH = 100, // signed URLs asked at a time
  AT_ONCE = 4,
  TRIES = 3;
const DL = { run: null, msg: '', err: false, saved: new Set(), key: '' };

const wait = ms => new Promise(r => setTimeout(r, ms));
async function tryHard(fn) {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= TRIES - 1) throw e;
      await wait(1000 * 2 ** i);
    }
  }
}
// Tbilisi time (UTC+4, no summer time) of a photo, for its file name and the time stored in the ZIP
function tbilisi(iso) {
  const d = new Date(Date.parse(iso) + 4 * 3600e3);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    s: d.getUTCSeconds()
  };
}
const two = n => String(n).padStart(2, '0');
const clean = s =>
  String(s || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
/* "2027-06-12 14-32-05 Beridze family.jpg": the time first, so the files sort as they were sent. */
function fileName(p, used) {
  const z = tbilisi(p.created_at),
    ext = /\.webp$/i.test(p.path) ? '.webp' : '.jpg',
    base = `${z.y}-${two(z.mo)}-${two(z.d)} ${two(z.h)}-${two(z.mi)}-${two(z.s)} ${clean(whoName(p))}`.trim();
  let name = base + ext;
  for (let i = 2; used.has(name); i++) name = `${base} (${i})${ext}`;
  used.add(name);
  return name;
}
function zipName(k, m) {
  const name = clean(appState.S.event.name) || 'Supra';
  return clean(m > 1 ? t('dlZipPart', { name, k, m }) : t('dlZip', { name })) + '.zip';
}
// the parts depend on what "Sent by" shows: a new list starts the saved marks again
function listKey(L) {
  return L.length + ':' + (L[0]?.id || '') + ':' + (L[L.length - 1]?.id || '');
}

/* The Download section of the Photos tab (album.js). */
function dlBox() {
  const L = shownList();
  if (!L.length) return '';
  if (listKey(L) !== DL.key) {
    DL.key = listKey(L);
    DL.saved.clear();
  }
  const m = Math.ceil(L.length / PART),
    R = DL.run;
  let h = `<section class="aldl" aria-labelledby="al-dl-h"><h3 id="al-dl-h">${t('dlH')}</h3>`;
  if (R) {
    h += `<p id="al-dl-now" role="status">${esc(dlNow())}</p><progress id="al-dl-bar" max="${R.n}" value="${R.done}" aria-label="${esc(t('dlA11y'))}"></progress>
      <div class="row"><button type="button" class="btn sm" data-dl="stop"${R.stop ? ' disabled' : ''}>${t('dlStop')}</button></div>`;
  } else if (m === 1) {
    h += `<div class="row"><button type="button" class="btn sm" data-dl="1">${esc(tn('dlAll', L.length))}</button></div>`;
  } else {
    h += `<p class="small muted">${esc(t('dlParts', { size: PART }))}</p><div class="row aldlparts">`;
    for (let k = 1; k <= m; k++) {
      const v = { k, from: (k - 1) * PART + 1, to: Math.min(k * PART, L.length) };
      h += `<button type="button" class="btn sm" data-dl="${k}">${esc(t(DL.saved.has(k) ? 'dlPartDone' : 'dlPart', v))}</button>`;
    }
    h += '</div>';
  }
  if (albumFilter()) h += `<p class="small muted">${t('dlFiltered')}</p>`;
  if (DL.msg && !R) h += `<p class="${DL.err ? 'gerr' : 'small'}" role="status">${esc(DL.msg)}</p>`;
  return h + '</section>';
}
function dlNow() {
  const R = DL.run;
  return R.m > 1 ? t('dlNowPart', { k: R.k, m: R.m, done: R.done, n: R.n }) : t('dlNow', { done: R.done, n: R.n });
}
// progress without redrawing the album (the grid and the focus stay as they are)
let paintAt = 0;
function paint(force) {
  if (!force && Date.now() - paintAt < 250) return;
  paintAt = Date.now();
  const s = document.getElementById('al-dl-now'),
    b = document.getElementById('al-dl-bar');
  if (s) s.textContent = dlNow();
  if (b) b.value = DL.run.done;
}

async function dlPart(k) {
  const all = shownList(),
    m = Math.ceil(all.length / PART),
    L = all.slice((k - 1) * PART, k * PART);
  if (!L.length || DL.run) return;
  const R = (DL.run = { k, m, n: L.length, done: 0, stop: false });
  DL.msg = '';
  DL.err = false;
  albumRender('[data-dl="stop"]');
  const files = [],
    used = new Set();
  let failed = 0;
  try {
    for (let i = 0; i < L.length && !R.stop; i += BATCH) {
      const batch = L.slice(i, i + BATCH),
        urls = await tryHard(async () => {
          const { data, error } = await appState.SB.storage.from('photos').createSignedUrls(
            batch.map(p => p.path),
            600
          );
          if (error) throw error;
          return new Map((data || []).map(x => [x.path, x.signedUrl]));
        });
      let next = 0;
      const got = new Array(batch.length);
      const worker = async () => {
        while (next < batch.length && !R.stop) {
          const j = next++,
            u = urls.get(batch[j].path);
          try {
            if (!u) throw new Error('no url');
            got[j] = await tryHard(async () => {
              const r = await fetch(u);
              if (!r.ok) throw new Error('http ' + r.status);
              return new Uint8Array(await r.arrayBuffer());
            });
          } catch (e) {
            logSafe('photo download', e);
            failed++;
          }
          R.done++;
          paint();
        }
      };
      await Promise.all(Array.from({ length: AT_ONCE }, worker));
      // in the album's order, whatever order they arrived in
      batch.forEach((p, j) => {
        if (got[j]) files.push({ name: fileName(p, used), data: got[j], at: tbilisi(p.created_at) });
      });
    }
  } catch (e) {
    logSafe('photo download', e);
    failed = L.length;
  }
  DL.run = null;
  if (R.stop) DL.msg = t('dlStopped');
  else if (!files.length) {
    DL.msg = t('dlFail');
    DL.err = true;
  } else {
    const name = zipName(k, m);
    offerFile(name, makeZip(files));
    DL.saved.add(k);
    DL.msg = tn('dlDone', files.length, { file: name }) + (failed ? ' ' + tn('dlSkipped', failed) : '');
    DL.err = !!failed;
  }
  albumRender(`[data-dl="${k}"]`);
}
function dlClick(b) {
  const k = b.dataset.dl;
  if (!k) return false;
  if (k === 'stop') {
    if (DL.run) DL.run.stop = true;
    b.disabled = true;
  } else dlPart(+k);
  return true;
}

export { dlBox, dlClick };
