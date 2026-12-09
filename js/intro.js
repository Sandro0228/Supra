import { esc, t } from './core.js';
/* X2 the animated invitation (Pro, docs/ART.md "The animated invitation"): soft clouds part, the painted scene settles
   in layers that move at their own speeds (so it looks deep), the couple's names are written into the sky with the
   date under them, then the page underneath shows. About four seconds; Skip (also Escape or a tap anywhere); under
   reduce motion the finished picture stands still with a button to go on. The pictures are art/intro/<scene>/<layer>
   .webp (made by tools/intro_art.py); when they don't load in time the opening is left out, so it never holds a page
   up. X2b plays it in the planner ("Play the opening"); guests' invitation pages follow in X2c. */

// back to front: the layer, how much larger and how far down (% of the picture) it starts; the clouds come last
const SCENES = {
  dawn: {
    sky: '#F4E7D6',
    layers: [
      ['sky', 1.04, 1],
      ['mountains', 1.08, 2],
      ['hills', 1.12, 3.5],
      ['table', 1.18, 6],
      ['vines', 1.22, -4]
    ]
  }
};
const CLOUDS = ['cloud-left', 'cloud-right'];
const WAIT = 2500; // ms: pictures not there by then, no opening
const SLOW = () => {
  const c = navigator.connection;
  return !!(c && (c.saveData || /(^|-)2g|3g/.test(c.effectiveType || '')));
};
// the smaller files on slow connections and small screens
const smallFiles = () =>
  SLOW() || Math.min(window.screen.width, window.screen.height) * (window.devicePixelRatio || 1) <= 1000;
const src = (scene, layer, small) => `/art/intro/${scene}/${layer}${small ? '-sm' : ''}.webp`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Loads every picture of the scene; resolves true when all are ready, false when one fails or `wait` runs out.
function preload(scene, small, wait) {
  const all = SCENES[scene].layers.map(l => l[0]).concat(CLOUDS);
  const load = k =>
    new Promise((ok, no) => {
      const im = new Image();
      im.onload = () => (im.decode ? im.decode().then(ok, ok) : ok());
      im.onerror = no;
      im.src = src(scene, k, small);
    });
  return Promise.race([
    Promise.all(all.map(load)).then(
      () => true,
      () => false
    ),
    new Promise(ok => setTimeout(() => ok(false), wait))
  ]);
}

let PLAYING = null;
// X2c: once per guest and phone; the browser keeps which invitation links have played it (never the server)
const seenKey = tok => 'supra.intro.' + tok;
function introSeen(tok) {
  try {
    return !!localStorage.getItem(seenKey(tok));
  } catch {
    return false;
  }
}
function introDone(tok) {
  try {
    localStorage.setItem(seenKey(tok), '1');
  } catch {
    /* private mode: it may play again */
  }
}
/* Plays the opening over the page. names: "Nino & Giorgi"; date: as shown; lang: the words' language. Resolves when
   it is over (played, skipped or left out): 'played' | 'skipped' | 'missing'. wait: how long the pictures may take.
   cover: on a guest's page, the sky's colour covers the page at once while the pictures load (so the invitation
   doesn't show and then vanish behind the opening); left out, it fades away. */
async function playIntro({ names, date = '', lang = 'en', scene = 'dawn', wait = WAIT, cover = false } = {}) {
  if (PLAYING || !SCENES[scene]) return 'missing';
  const S = SCENES[scene],
    el = document.createElement('div');
  el.id = 'intro';
  el.className = 'intro';
  el.style.setProperty('--introsky', S.sky);
  PLAYING = el;
  if (cover) {
    el.setAttribute('aria-hidden', 'true');
    document.body.appendChild(el);
  }
  const small = smallFiles();
  if (!(await preload(scene, small, wait))) {
    PLAYING = null;
    const gone = () => el.remove();
    if (el.isConnected && !reduced())
      el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250 }).finished.then(gone, gone);
    else gone();
    return 'missing';
  }
  el.removeAttribute('aria-hidden');
  const still = reduced(),
    back = document.activeElement;
  el.className = 'intro' + (still ? ' still' : '');
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', t('introA11y', { names }));
  const img = k => `<img class="il" data-l="${k}" src="${src(scene, k, small)}" alt="" draggable="false">`;
  el.innerHTML = `<img class="iback" src="${src(scene, 'sky', true)}" alt=""><div class="istage">${S.layers.map(l => img(l[0])).join('')}${still ? '' : CLOUDS.map(img).join('')}</div>
    <div class="iwords" lang="${esc(lang)}"><p class="inames">${esc(names)}</p>${date ? `<p class="idate">${esc(date)}</p>` : ''}</div>
    ${
      still
        ? `<div class="igo"><button type="button" class="btn primary" data-intro="go">${t('introOpen')}</button></div>`
        : `<button type="button" class="iskip" data-intro="skip">${t('introSkip')}</button>`
    }`;
  if (!el.isConnected) document.body.appendChild(el);
  const anims = [];
  const run = (node, frames, at, ms, easing = 'cubic-bezier(.2,.7,.2,1)') => {
    const a = node.animate(frames, { delay: at, duration: ms, easing, fill: 'both' });
    anims.push(a);
    return a;
  };
  let finish;
  const done = new Promise(ok => (finish = ok));
  let how = 'played';
  const end = (fast, why) => {
    if (el.dataset.ending) return;
    el.dataset.ending = '1';
    how = why || how;
    anims.forEach(a => a.finish());
    const close = () => {
      el.remove();
      PLAYING = null;
      window.removeEventListener('keydown', key, true);
      if (back && back.isConnected && back.focus) back.focus();
      finish(how);
    };
    if (still) return close();
    el.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(1.03)' }], {
      duration: fast ? 300 : 600,
      easing: 'ease-in',
      fill: 'both'
    }).finished.then(close, close);
  };
  const key = e => {
    if (e.key === 'Tab') {
      // one button: focus stays on it while the opening covers the page
      e.preventDefault();
      el.querySelector('[data-intro]').focus();
      return;
    }
    if (e.key === 'Escape') {
      // the opening covers the page: its keys don't reach the planner (which would close a panel)
      e.preventDefault();
      e.stopImmediatePropagation();
      end(true, still ? 'played' : 'skipped');
    }
  };
  window.addEventListener('keydown', key, true);
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-intro]');
    if (b) return end(true, b.dataset.intro === 'skip' ? 'skipped' : 'played');
    if (!still) end(true, 'skipped');
  });
  el.querySelector('[data-intro]').focus({ preventScroll: true });
  if (still) return done;
  // the scene settles, the clouds part, the names are written in, the date comes, then it all lifts away
  const q = k => el.querySelector(`[data-l="${k}"]`);
  S.layers.forEach(([k, s, dy]) =>
    run(q(k), [{ transform: `translateY(${dy}%) scale(${s})` }, { transform: 'none' }], 150, 1700 + s * 300)
  );
  run(
    q('cloud-left'),
    [
      { transform: 'none', opacity: 1 },
      { transform: 'translateX(-70%) scale(1.1)', opacity: 0 }
    ],
    300,
    1500
  );
  run(
    q('cloud-right'),
    [
      { transform: 'none', opacity: 1 },
      { transform: 'translateX(70%) scale(1.1)', opacity: 0 }
    ],
    300,
    1500
  );
  run(
    el.querySelector('.inames'),
    [
      { clipPath: 'inset(-20% 100% -20% 0)', opacity: 0.4 },
      { clipPath: 'inset(-20% 0 -20% 0)', opacity: 1 }
    ],
    1600,
    1400,
    'cubic-bezier(.4,.1,.3,1)'
  );
  const dt = el.querySelector('.idate');
  if (dt)
    run(
      dt,
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'none' }
      ],
      2600,
      600
    );
  Promise.all(anims.map(a => a.finished)).then(
    () => setTimeout(() => end(false), 900),
    () => {}
  );
  return done;
}

export { SCENES, introDone, introSeen, playIntro };
