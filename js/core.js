/* Shared helpers, text (t/tn), name matching, choices and the character drawing. Part of the planner (app.html); see js/README.md. */
const $ = s => document.querySelector(s);
const esc = s =>
  String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 9);
/* Name matching across scripts (same as supra_skel in migration 007): "Khatia", "Xatia" and "ხატია" all become "xatia". */
const GEO = 'აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ',
  LAT = 'abgdevztiklmnopjrstupkgkscczccxjh';
function skel(x) {
  let r = [
    ...String(x || '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim()
  ]
    .map(c => {
      const i = GEO.indexOf(c);
      return i < 0 ? c : LAT[i];
    })
    .join('')
    .replace(/['`’ʼ]/g, '')
    .replace(/[qwy]/g, c => ({ q: 'k', w: 'v', y: 'i' })[c]);
  for (const [a, b] of [
    ['kh', 'x'],
    ['gh', 'g'],
    ['sh', 's'],
    ['ch', 'c'],
    ['zh', 'j'],
    ['tz', 'c'],
    ['ts', 'c'],
    ['dz', 'z'],
    ['ph', 'p'],
    ['th', 't']
  ])
    r = r.split(a).join(b);
  return r.replace(/h/g, '').replace(/(.)\1+/g, '$1');
}
// Drawings: key -> data: URL. Filled by loadImages() from img/*.webp, kept as embedded data so PNG/PDF exports
// (an SVG drawn into a canvas can't fetch files) work as before.
const IMG = {};
const IMG_FILES = window.SUPRA_IMG_FILES || {};
const IMG_WAIT = {};
let imgFailed = false;
/* Loads the drawings a page needs (all of them by default) and adds each to the shared SVG defs as it arrives.
   Never rejects: a drawing that can't load is left out, like a missing file was before. */
function loadImages(keys = Object.keys(IMG_FILES)) {
  return Promise.all(
    [...new Set(keys)]
      .filter(k => IMG_FILES[k] && !IMG[k])
      .map(
        k =>
          IMG_WAIT[k] ||
          (IMG_WAIT[k] = fetch(IMG_FILES[k])
            .then(r => {
              if (!r.ok) throw new Error('image ' + k + ': ' + r.status);
              return r.blob();
            })
            .then(
              b =>
                new Promise((ok, no) => {
                  const fr = new FileReader();
                  fr.onload = () => ok(fr.result);
                  fr.onerror = no;
                  fr.readAsDataURL(b);
                })
            )
            .then(u => {
              IMG[k] = u;
              const d = document.getElementById('gdefs');
              if (d && !d.querySelector('#I_' + k)) d.insertAdjacentHTML('beforeend', imageDef(k));
            })
            .catch(e => {
              delete IMG_WAIT[k];
              if (!imgFailed) console.warn('Supra: some drawings did not load', e && e.message);
              imgFailed = true;
            }))
      )
  );
}
const L10N = window.SUPRA_I18N;
/* Interface language: the visitor's own choice (shared by dashboard, planner and guest page), else the event's, else the browser's. */
const storedLang = () => {
  try {
    const l = localStorage.getItem('supra.lang');
    return l === 'ka' || l === 'en' ? l : null;
  } catch (e) {
    return null;
  }
};

const UL = () =>
  appState.LANG || appState.S?.event?.lang || ((navigator.language || '').startsWith('ka') ? 'ka' : 'en');
function setLang(l) {
  appState.LANG = l;
  try {
    localStorage.setItem('supra.lang', l);
  } catch (e) {}
}
/* Setting <html lang>, even to the value it already has, makes the browser restyle the whole page (~80 ms with a
   1000-guest plan on screen), so it is set only when it changes. */
function setDocLang(l) {
  if (document.documentElement.lang !== l) document.documentElement.lang = l;
}
function t(k, v) {
  let s = (L10N[UL()] || L10N.en)[k] ?? L10N.en[k] ?? k;
  if (v) for (const x in v) s = s.split('{' + x + '}').join(v[x]);
  return s;
}
/* Counted phrases: uses key_one etc. when the language has that form ("1 guest"); Georgian keeps the noun singular. */
function tn(k, n, v) {
  const f = new Intl.PluralRules(UL() === 'ka' ? 'ka' : 'en').select(n),
    L = L10N[UL()] || L10N.en;
  return t(L[k + '_' + f] !== undefined ? k + '_' + f : k, Object.assign({ count: n }, v));
}
function rng(seed) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  return () => {
    h = Math.imul(h ^ (h >>> 16), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
const pick = (a, r = Math.random) => a[Math.floor(r() * a.length)];
function shade(hex, p) {
  let n = parseInt(hex.slice(1), 16),
    r = n >> 16,
    g = (n >> 8) & 255,
    b = n & 255;
  const f = v => Math.max(0, Math.min(255, Math.round(v + ((p < 0 ? v : 255 - v) * p) / 100)));
  return '#' + [f(r), f(g), f(b)].map(v => v.toString(16).padStart(2, '0')).join('');
}

/* State that several files change (one object, because modules can't reassign each other's variables). */
const appState = {
  ACCESS: null, // the event's plan from event_access (js/access.js); null = unknown, no limit
  cardOpen: false, // F2a: the Invitations tab shows the card designer (js/cards.js)
  ARR: null,
  DRAFT: 'supra.draft',
  FINDQ: '',
  pick: [], // guest ids picked for a bulk change (C6, list view checkboxes)
  view: 'plan', // 'plan' (the drawing) or 'list' (js/listview.js); remembered per device
  FINDF: { unseated: false, side: '', group: '', allergy: false }, // Guests panel filters (combine with FINDQ)
  GL: { mode: 'prefix', pin: false },
  LANG: storedLang(),
  MODE: 'edit',
  PREVIEW: null,
  PREVIEW_ID: null,
  PLOOK: null, // X1c: the pack design the guests' page wears (page_look, migration 027), or null
  R: null,
  RD: null,
  ROW: null,
  RTOK: '',
  S: null,
  SB: null,
  SLUG: '',
  confirmK: null,
  groupHint: null,
  layoutOpen: false, // B3b: the phone's layout tools shown (js/panels.js renderTop) // G4: groups suggested after an import or paste (js/groups.js)
  conflict: null, // the newer row from the server while the organiser chooses a version (js/conflict.js)
  dirty: false,
  drawerOpener: null,
  fitMode: null,
  guestMode: false,
  hintOpen: false, // boot() sets it from hintSeen()
  panel: null,
  readOnly: false,
  saveState: 'idle',
  saveT: 0,
  scale: null,
  seatFocus: {}, // table id -> the seat index that is in the Tab order (roving tabindex, js/draw.js)
  sel: { kind: null },
  swapFrom: null,
  waitSel: null
};

/* ---------------- options ---------------- */
/* hairColor and outfitColor are also the palettes guests choose from (supra_look_palette, migration 022, and the
   mock's PAL): change them together. */
const OPT = {
  skin: window.SUPRA_SKINS || ['#FDCB9F', '#FDC693', '#F8A362', '#EE975E', '#C56F40', '#AD5B31'],
  hairColor: ['#1E1916', '#3A2618', '#6A4226', '#9C6430', '#D2AE6B', '#B4472C', '#9B9792', '#ECE6DA'],
  eye: ['#3A281E', '#5E3B22', '#2F5E8C', '#4A7A4C', '#788A98'],
  outfitColor: [
    '#1E2A3D',
    '#2A2A2C',
    '#4A5568',
    '#6B4E3D',
    '#6F8F72',
    '#B4506F',
    '#E2A9BA',
    '#8E7CC3',
    '#3D7EA6',
    '#E3C066',
    '#F4F0E6',
    '#9C3F3A'
  ],
  hair: ['short', 'sidepart', 'buzz', 'curly', 'bald', 'long', 'straight', 'bob', 'bun', 'ponytail'],
  beard: ['none', 'stubble', 'mustache', 'goatee', 'short', 'full'],
  outfit: ['suit', 'tuxedo', 'shirt', 'sweater', 'dress', 'gown'],
  glasses: ['none', 'round', 'square', 'sun']
};
const BEARD_LBL = {
  none: 'beardNone',
  stubble: 'stubble',
  mustache: 'mustache',
  goatee: 'goatee',
  short: 'shortB',
  full: 'full'
};
const GL_LBL = { none: 'glassesNone', round: 'roundG', square: 'squareG', sun: 'sun' };
const SHAPES = ['rect', 'round', 'square', 'head'];
const DECOS = ['flowers', 'candles', 'greenery', 'mixed', 'none'];
const DECO_LBL = { none: 'plain' };
const MEALS = ['', 'meat', 'fish', 'veg', 'vegan', 'kids'];
const MEAL_LBL = { '': 'noMeal', kids: 'kidsMenu' };
const SIDES = ['bride', 'groom', 'both', ''];
// H2: wedding-party roles (guest.role); the couple are hosts (H1), not a role
const ROLES = ['', 'bestman', 'maid', 'bridesmaid', 'groomsman'];
const roleLabel = g =>
  g && g.host ? t(g.host === 'bride' ? 'hostBride' : 'hostGroom') : g && g.role ? t('role_' + g.role) : '';
const SIDE_COL = { bride: '#C4567E', groom: '#3E6E8E', both: '#9A7B3C' };
const VENUE = {
  dance: { w: 300, h: 200 },
  stage: { w: 340, h: 150 },
  bar: { w: 260, h: 90 },
  entrance: { w: 150, h: 40 },
  cake: { w: 110, h: 110 },
  dj: { w: 140, h: 90 },
  photo: { w: 160, h: 120 }
};
const PALETTES = {
  blush: {
    name: 'Blush & ivory',
    floor: '#F7F2EC',
    cloth: '#FFFDF9',
    edge: '#E3D7C8',
    runner: '#EEDFD0',
    ink: '#3B3330',
    accent: '#C46A88',
    chair: '#DCC6AB',
    leaf: '#8DAE89',
    fl: ['#F2B6C5', '#FFFFFF', '#E28AA5', '#F7D9C4']
  },
  sage: {
    name: 'Sage garden',
    floor: '#F0F2EA',
    cloth: '#FDFDF8',
    edge: '#D2D9C5',
    runner: '#CBD8BE',
    ink: '#2E3A2E',
    accent: '#5E7E5A',
    chair: '#D2BE9C',
    leaf: '#6F9A6A',
    fl: ['#FFFFFF', '#F3E6C2', '#E9C1AE', '#F7F1E3']
  },
  navy: {
    name: 'Navy & gold',
    floor: '#EDF0F4',
    cloth: '#FFFFFF',
    edge: '#C8CFDB',
    runner: '#24345A',
    ink: '#1F2D4A',
    accent: '#B8954F',
    chair: '#CDAE6E',
    leaf: '#7F9C8A',
    fl: ['#FFFFFF', '#EADBB6', '#BBC8E2', '#F5EFE1']
  },
  wine: {
    name: 'Autumn wine',
    floor: '#F6EFEC',
    cloth: '#FFFCFA',
    edge: '#E1CFCA',
    runner: '#7B2F3D',
    ink: '#3E2428',
    accent: '#7B2F3D',
    chair: '#D7BE9F',
    leaf: '#7F8F5A',
    fl: ['#B23A52', '#F2C1C8', '#FFFFFF', '#E8A15C']
  }
};
const EVENT_TYPES = [
  ['wedding', true],
  ['birthday', false],
  ['corporate', false],
  ['baby', false],
  ['anniv', false]
];
/* Women's and men's first names: see names.js. null = not sure (the drawing then picks either). */

function randLook(kind, r = Math.random) {
  kind = kind || (r() < 0.5 ? 'm' : 'f');
  const m = kind === 'm';
  const hairColor = pick(OPT.hairColor.slice(0, 7), r);
  return {
    kind,
    skin: pick(OPT.skin, r),
    hair: pick(
      m
        ? ['short', 'short', 'sidepart', 'buzz', 'curly', 'bald']
        : ['long', 'straight', 'bob', 'bun', 'ponytail', 'curly'],
      r
    ),
    hairColor,
    beard: m ? pick(['none', 'none', 'none', 'stubble', 'mustache', 'goatee', 'short', 'full'], r) : 'none',
    beardColor: hairColor,
    eye: pick(OPT.eye, r),
    outfit: pick(
      m ? ['suit', 'suit', 'shirt', 'sweater', 'tuxedo'] : ['dress', 'dress', 'dress', 'shirt', 'sweater'],
      r
    ),
    outfitColor: pick(OPT.outfitColor, r),
    glasses: r() < 0.16 ? pick(['round', 'square', 'sun'], r) : 'none'
  };
}
/* ---------------- first guesses for a new guest's drawing ----------------
   Random looks felt wrong at a real wedding, so a new guest's drawing starts from what is likely:
   - man or woman from the first name (names.js);
   - the couple's "typical guests" setting (S.event.crowd: skin and hair-colour indexes into OPT) or, if unset,
     a light-to-medium, mostly dark-haired mix for names in Georgian letters and an even mix otherwise;
   - relatives (same surname, compared as a Latin skeleton) share a skin tone and mostly a hair colour, taken from a
     relative already in the plan (one drawn by hand first) or from a seed per family;
   - grandparents (by title or group name) get grey or white hair; children's groups no beard or glasses.
   Looks the organiser changed by hand carry look.hand and are never restyled. */
const CROWD_KA = { skin: [3, 3, 2, 1, 0.35, 0.25], hair: [3, 3, 2, 1, 0.4, 0.3, 0, 0] },
  CROWD_ANY = { skin: [1, 1, 1, 1, 1, 1], hair: [1, 1, 1, 1, 1, 1, 0, 0] },
  ELDER_GROUP = /ბებია|ბებო|ბაბუა|grand|elder|бабуш|дедуш|მოხუც/i,
  KID_GROUP = /ბავშვ|პატარ|kid|child|дет/i;
function weighted(ws, r) {
  const sum = ws.reduce((a, b) => a + b, 0);
  let x = r() * sum;
  for (let i = 0; i < ws.length; i++) if ((x -= ws[i]) < 0) return i;
  return ws.length - 1;
}
function crowdWeights(name) {
  const c = appState.S?.event?.crowd;
  if (c && (c.skin?.length || c.hair?.length)) {
    const only = (list, n, auto) =>
      list?.length ? Array.from({ length: n }, (_, i) => (list.includes(i) ? 1 : 0)) : auto;
    return {
      skin: only(c.skin, OPT.skin.length, CROWD_ANY.skin),
      hair: only(c.hair, OPT.hairColor.length, CROWD_ANY.hair)
    };
  }
  return /[Ⴀ-ჿ]/.test(name || '') ? CROWD_KA : CROWD_ANY;
}
const familyOf = name => {
  const f = window.SupraNames?.family?.(name);
  return f ? skel(f) : null;
};
function relative(fam, skip) {
  if (!fam) return null;
  let any = null;
  for (const g of Object.values(appState.S?.guests || {})) {
    if (g === skip || !g.look || familyOf(g.name) !== fam) continue;
    if (g.look.hand) return g;
    any = any || g;
  }
  return any;
}
/* opts.seed: a word that makes a fresh family resemblance (a "restyle everyone" run); opts.self: the guest being
   restyled, so they don't copy themselves. */
function smartLook(name, group = '', opts = {}) {
  const r = opts.r || Math.random,
    L = randLook(opts.kind || guessKind(name), r),
    w = crowdWeights(name),
    fam = familyOf(name),
    rel = opts.seed == null ? relative(fam, opts.self) : null,
    fr = fam ? rng(fam + '|' + (opts.seed ?? appState.ROW?.id ?? '')) : r;
  if (rel) {
    L.skin = rel.look.skin;
    L.hairColor = r() < 0.7 ? rel.look.hairColor : OPT.hairColor[weighted(w.hair, r)];
  } else {
    L.skin = OPT.skin[weighted(w.skin, fr)];
    const famHair = OPT.hairColor[weighted(w.hair, fr)];
    L.hairColor = !fam || r() < 0.7 ? famHair : OPT.hairColor[weighted(w.hair, r)];
  }
  if (window.SupraNames?.elder?.(name) || ELDER_GROUP.test(group || '')) {
    L.hairColor = pick(OPT.hairColor.slice(6), r);
    if (L.kind === 'f') L.hair = pick(['bob', 'bun', 'short', 'curly'], r);
    else if (L.hair === 'curly') L.hair = 'short';
    if (L.outfit === 'dress' && r() < 0.5) L.outfit = 'sweater';
    if (L.glasses === 'none' && r() < 0.35) L.glasses = pick(['round', 'square'], r);
  } else if (KID_GROUP.test(group || '')) {
    L.beard = 'none';
    L.glasses = 'none';
  }
  L.beardColor = L.hairColor;
  return L;
}
/* 'seat': guests are told their table and seat; 'table': only their table, they pick a chair themselves. */
const seatMode = () => (appState.S?.event?.seatMode === 'table' ? 'table' : 'seat');
const guessKind = n => window.SupraNames?.guess(n) || null;
/* Redraw someone as a woman or a man, keeping skin, eyes, hair colour and glasses so they still look like themselves. */
function relook(L, kind, r) {
  const n = randLook(kind, r);
  return Object.assign(n, {
    skin: L.skin,
    eye: L.eye,
    hairColor: L.hairColor,
    beardColor: L.hairColor,
    glasses: L.glasses,
    outfitColor: L.outfitColor
  });
}
/* Guests whose drawing doesn't match their name (and that nobody switched by hand). */
const lookMismatch = G => {
  if (!G || G.look?.kindSet || G.look?.outfit === 'gown') return null;
  const k = guessKind(G.name);
  return k && k !== G.look?.kind ? k : null;
};

/* ---------------- character drawing ---------------- */
// Characters are stacked illustration layers placed in the base artwork's own pixel space (1254 px canvas, head centre ~627,505).
// PERSON_T maps that space onto a seat: origin = seat centre, the figure faces +y toward its table.
const FIT = window.SUPRA_FIT || {},
  NAT = window.SUPRA_NAT || {};
const PK = 0.047,
  PERSON_T = `translate(0 22) scale(${PK}) translate(-627 -1215)`;
const BROWN_EYES = new Set(['#3A281E', '#5E3B22']);
let TINTS = new Set();
function tintFilter(id) {
  const n = parseInt(id.slice(2), 16),
    k = 1 / 0.74,
    c = [((n >> 16) / 255) * k, (((n >> 8) & 255) / 255) * k, ((n & 255) / 255) * k];
  return `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${c.map(v => `${(v * 0.3).toFixed(3)} ${(v * 0.59).toFixed(3)} ${(v * 0.11).toFixed(3)} 0 0`).join(' ')} 0 0 0 1 0"/></filter>`;
}
function tint(hex) {
  const id = 'tn' + hex.slice(1).toUpperCase();
  if (!TINTS.has(id)) {
    TINTS.add(id);
    $('#gdefs')?.insertAdjacentHTML('beforeend', tintFilter(id));
  }
  return `url(#${id})`;
}
function imageDef(k) {
  const f = FIT[k],
    n = NAT[k];
  const box = f || (n && [0, 0, n[0], n[1]]);
  return box && IMG[k]
    ? `<image id="I_${k}" href="${IMG[k]}" x="${box[0]}" y="${box[1]}" width="${box[2]}" height="${box[3]}" preserveAspectRatio="none"/>`
    : '';
}
function imageDefs() {
  let s = '';
  for (const k in IMG) s += imageDef(k);
  return (
    s +
    `<clipPath id="cHead" clipPathUnits="userSpaceOnUse"><rect x="0" y="0" width="1254" height="828"/></clipPath><clipPath id="cBody" clipPathUnits="userSpaceOnUse"><rect x="-300" y="-400" width="1854" height="1615"/></clipPath>` +
    // fades out the bottom of the body so a seated guest doesn't end in a hard straight line above the chair legs
    `<linearGradient id="gBodyFade" gradientUnits="userSpaceOnUse" x1="0" y1="1140" x2="0" y2="1215"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#000000"/></linearGradient><mask id="mBody" maskUnits="userSpaceOnUse" x="-300" y="-400" width="1854" height="1615"><rect x="-300" y="-400" width="1854" height="1615" fill="url(#gBodyFade)"/></mask>`
  );
}
function allDefs() {
  let s = imageDefs();
  TINTS.forEach(id => (s += tintFilter(id)));
  return `<defs>${s}</defs>`;
}
const use = (k, extra = '') => `<use href="#I_${k}" ${extra}/>`;
function hexRGB(h) {
  const n = parseInt(h.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}
function skinIdx(hex) {
  const a = hexRGB(hex || OPT.skin[1]);
  let bi = 0,
    bd = 1e9;
  OPT.skin.forEach((s, i) => {
    const b = hexRGB(s),
      d = (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    if (d < bd) {
      bd = d;
      bi = i;
    }
  });
  return bi;
}
const OUTFIT_IMG = {
  suit: 'out_suit',
  tuxedo: 'out_tuxedo',
  shirt: 'out_shirt',
  sweater: 'out_sweater',
  dress: 'out_dress',
  gown: 'out_gown'
};
/* The drawings one character needs (so a page can load just those). */
function lookImages(L) {
  const k = ['base' + skinIdx(L.skin), 'chair'];
  if (OUTFIT_IMG[L.outfit]) k.push(OUTFIT_IMG[L.outfit]);
  if (L.outfit === 'suit') k.push('out_suit_fixed');
  if (L.hair && L.hair !== 'bald') k.push('hair_' + L.hair);
  if (L.beard && L.beard !== 'none') k.push('beard_' + L.beard);
  if (L.glasses && L.glasses !== 'none' && !GLASSES[L.glasses]) k.push('gl_' + L.glasses);
  return k;
}
function fig(L) {
  const base = 'base' + skinIdx(L.skin),
    h = L.hairColor,
    bc = L.beardColor || h;
  let g = use(base);
  const ok = OUTFIT_IMG[L.outfit];
  if (ok) {
    if (L.outfit === 'tuxedo' || L.outfit === 'gown') g += use(ok);
    else {
      g += use(ok, `filter="${tint(L.outfitColor)}"`);
      if (L.outfit === 'suit') g += use('out_suit_fixed');
    }
  }
  g += use(base, 'clip-path="url(#cHead)"');
  if (L.eye && !BROWN_EYES.has(L.eye))
    g += [
      [486, 596],
      [767, 581]
    ]
      .map(
        ([x, y]) =>
          `<ellipse cx="${x}" cy="${y}" rx="25" ry="35" fill="${L.eye}" stroke="#2A1A12" stroke-width="3"/><ellipse cx="${x}" cy="${y + 5}" rx="12" ry="17" fill="#1A1210"/><circle cx="${x + 8}" cy="${y - 13}" r="8" fill="#FFFFFF"/>`
      )
      .join('');
  if (L.hair !== 'bald' && IMG['hair_' + L.hair]) g += use('hair_' + L.hair, `filter="${tint(h)}"`);
  if (L.beard !== 'none' && IMG['beard_' + L.beard]) g += use('beard_' + L.beard, `filter="${tint(bc)}"`);
  if (L.glasses !== 'none') g += GLASSES[L.glasses] || use('gl_' + L.glasses);
  return `<g transform="${PERSON_T}" clip-path="url(#cBody)" mask="url(#mBody)">${g}</g>`;
}
/* Round and square glasses are drawn as shapes, not pictures: dark frames thick enough to read at seat size,
   lenses centred on the eyes (see the eye positions in fig), and no arms: only the frame and the bridge. */
const EYES = [
  [486, 590],
  [767, 586]
];
function glassesSVG({ col, w, lens }) {
  const [[lx, ly], [rx, ry]] = EYES,
    hw = lens.w / 2,
    ty = (ly + ry) / 2 - lens.h * 0.22;
  const one = (x, y) =>
    lens.round
      ? `<circle cx="${x}" cy="${y}" r="${hw}"/>`
      : `<rect x="${x - hw}" y="${y - lens.h / 2}" width="${lens.w}" height="${lens.h}" rx="${lens.rx}"/>`;
  const glint = (x, y) =>
    `<path d="M${x - hw * 0.55},${y - lens.h * 0.12} q${hw * 0.18},${-lens.h * 0.28} ${hw * 0.5},${-lens.h * 0.32}" stroke="#FFFFFF" stroke-width="${w * 0.6}" opacity=".55" fill="none"/>`;
  return (
    `<g fill="#FFFFFF" fill-opacity=".06" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${one(lx, ly)}${one(rx, ry)}</g>` +
    `<g fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"><path d="M${lx + hw - w * 0.3},${ty + 4} Q${(lx + rx) / 2},${ty - 26} ${rx - hw + w * 0.3},${ty + 4}"/></g>` +
    glint(lx, ly) +
    glint(rx, ry)
  );
}
const GLASSES = {
  round: glassesSVG({ col: '#2E211A', w: 14, lens: { round: true, w: 226, h: 226 } }),
  square: glassesSVG({ col: '#3E2619', w: 18, lens: { w: 222, h: 160, rx: 40 } })
};
function chairM() {
  const n = NAT.chair;
  return `<g transform="translate(-25 -47) scale(${(50 / n[0]).toFixed(4)})">${use('chair')}</g>`;
}
function person(G, P, withChair = true) {
  return `${withChair ? chairM() : ''}<g transform="translate(0 ${G.kid ? 3 : 0}) scale(${G.kid ? 0.8 : 1})">${fig(G.look)}</g>`;
}

/* H1: the bride and groom are hosts, not guests: two entries in S.guests with host 'bride' / 'groom'. They sit in the
   middle of the head table, are drawn like everyone (so the guest page shows them), eat (meals, place cards), but
   don't count as guests (totals, side counts, the free limit) and get no invitation. */
const isHost = g => !!g && (g.host === 'bride' || g.host === 'groom');
const guestsOnly = S =>
  Object.values(((S || appState.S) && (S || appState.S).guests) || {}).filter(g => g && !isHost(g));
export {
  familyOf,
  guestsOnly,
  isHost,
  setDocLang,
  IMG,
  smartLook,
  $,
  loadImages,
  lookImages,
  BEARD_LBL,
  DECOS,
  DECO_LBL,
  EVENT_TYPES,
  GL_LBL,
  L10N,
  MEALS,
  ROLES,
  roleLabel,
  MEAL_LBL,
  NAT,
  OPT,
  PALETTES,
  SHAPES,
  SIDES,
  SIDE_COL,
  UL,
  VENUE,
  allDefs,
  appState,
  chairM,
  esc,
  guessKind,
  imageDefs,
  lookMismatch,
  person,
  randLook,
  relook,
  rng,
  seatMode,
  setLang,
  shade,
  skel,
  t,
  tn,
  uid,
  use
};
