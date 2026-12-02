import { PALETTES, appState, guessKind, guestsOnly, isHost, randLook, rng, smartLook, t, uid } from './core.js';
import { autoArrange, resolveOverlaps } from './layout.js';
import { renderTop } from './panels.js';
import { renderAll } from './actions.js';
import { savePlan } from './files.js';
import { overAfter, paywall } from './access.js';
/* The plan in memory (S), selection, undo history and drafts. Part of the planner (app.html); see js/README.md. */
/* ---------------- state ---------------- */

const CFG = window.SUPRA_CONFIG || {};

let PUB = null,
  hist = [],
  ART = undefined,
  DL = undefined;
function mkGuest(name, look, extra) {
  const id = uid();
  appState.S.guests[id] = Object.assign(
    { id, name, group: '', side: '', kid: false, meal: '', allergies: '', look: look || smartLook(name, extra?.group) },
    extra || {}
  );
  return id;
}
function sample() {
  appState.S = {
    event: { name: 'Sandro & Tamta', type: 'wedding', date: '2026-10-31', palette: 'blush', lang: 'en', shareLink: '' },
    guests: {},
    waiting: [],
    rules: [],
    venue: [],
    tables: []
  };
  const mk = (n, o, ex) => mkGuest(n, Object.assign(randLook(guessKind(n), rng(n)), o || {}), ex);
  const head = [
    mk(
      'გივი გურესაშვილი',
      { hair: 'curly', beard: 'full', outfit: 'suit', outfitColor: '#3D7EA6', glasses: 'none' },
      { side: 'groom' }
    ),
    mk(
      'სანდრო მაისურაძე',
      {
        hair: 'sidepart',
        hairColor: '#1E1916',
        beard: 'short',
        beardColor: '#1E1916',
        outfit: 'tuxedo',
        glasses: 'none'
      },
      { side: 'groom' }
    ),
    mk('თამთა თუნგია', { hair: 'bun', hairColor: '#9C6430', outfit: 'gown', glasses: 'none' }, { side: 'bride' }),
    mk(
      'მარიამ ბერძული',
      { hair: 'curly', hairColor: '#1E1916', outfit: 'dress', outfitColor: '#E2A9BA', glasses: 'none' },
      { side: 'bride' }
    )
  ];
  const t1 =
    'ნოე ჯანელიძე|მარიამ სურმანიძე|ლევან გასვიანი|ქეთი ხაჭაპურიძე|მარიამ გასვიანი|რამაზ აფხაძე|მექი უგულავა|გიორგი ჭეიშვილი|შალვა ამურველაშვილი|ჯემალ თუთბერიძე|თიკო თევზაძე|გიორგი ქაშიბაძე|ეკა სულაშვილი|ხატია მათურელი|დავით ჯიქურაშვილი|მარიამ ლოლუა'
      .split('|')
      .map(n => mk(n));
  const t2 =
    'ირაკლი შალამბერიძე|შალვა ომანაძე|თიკო ომანაძე|დიმიტრი ილურიძე|ნანა კენჭიაშვილი|ალექს კაპატაძე|საბა ლურსმანაშვილი|გოგა ძაძუა|ირაკლი ჟორჟოლიანი|სალომე გაბელია'
      .split('|')
      .map(n => mk(n));
  appState.S.tables = [
    { id: uid(), name: 'Head table', shape: 'head', deco: 'flowers', seats: head },
    { id: uid(), name: 'Table 1', shape: 'rect', deco: 'mixed', seats: t1 },
    { id: uid(), name: 'Table 2', shape: 'rect', deco: 'greenery', seats: t2 }
  ];
  autoArrange();
  const ht = appState.S.tables[0];
  appState.S.venue.push({ id: uid(), type: 'dance', label: '', x: ht.x, y: ht.y + 250, w: 300, h: 180 });
  appState.S.tables.slice(1).forEach(x => (x.y += 260));
  appState.S.venue.push({ id: uid(), type: 'cake', label: '', x: ht.x + 390, y: ht.y, w: 110, h: 110 });
  return appState.S;
}
function normalize(o) {
  o.waiting = o.waiting || [];
  o.rules = o.rules || [];
  o.venue = o.venue || [];
  o.event = Object.assign({ lang: 'en', shareLink: '', palette: 'blush', type: 'wedding' }, o.event || {});
  Object.values(o.guests || {}).forEach(g => {
    g.side = g.side || '';
    g.meal = g.meal || '';
    g.allergies = g.allergies || '';
    g.kid = !!g.kid;
    g.group = g.group || '';
  });
  return o;
}
function saveDraft() {
  try {
    localStorage.setItem(
      appState.DRAFT,
      JSON.stringify({ base: appState.ROW?.version ?? appState.ROW?.updated_at ?? null, data: appState.S })
    );
  } catch (e) {}
}
function clearDraft() {
  try {
    localStorage.removeItem(appState.DRAFT);
  } catch (e) {}
}
function markDirty() {
  if (appState.MODE !== 'edit') return;
  appState.dirty = true;
  if (appState.saveState !== 'saving') appState.saveState = 'idle';
  saveDraft();
  renderTop();
  clearTimeout(appState.saveT);
  appState.saveT = setTimeout(savePlan, 1500);
}
/* One undoable change. Returns false when the step would take a free plan past its guest limit (js/access.js):
   the step is undone and the "get the pass" panel opens. opts.allowOver: never refuse (RSVP answers from guests). */
function commit(fn, opts) {
  const before = guestsOnly().length;
  hist.push(JSON.stringify(appState.S));
  if (hist.length > 80) hist.shift();
  fn();
  if (!(opts && opts.allowOver) && overAfter(before)) {
    appState.S = JSON.parse(hist.pop());
    renderAll();
    paywall('limit');
    return false;
  }
  keepHosts(appState.S);
  resolveOverlaps();
  markDirty();
  renderAll();
  return true;
}
/* H1: the couple from the event name ("Nino & Giorgi", "ნინო და გიორგი"), in a gown and a tuxedo, as two host
   entries for S.guests. Used by new plans and "Start over"; their names can be changed in the Event panel. */
function splitCouple(name) {
  const p = String(name || '')
    .split(/\s*(?:&|\+|\s(?:and|და)\s)\s*/i)
    .map(s => s.trim())
    .filter(Boolean);
  return p.length === 2 ? p : ['', ''];
}
function makeHosts(eventName) {
  const [b, g] = splitCouple(eventName),
    mk = (host, name, kind, outfit) => {
      const id = uid(),
        look = Object.assign(randLook(kind, rng(host + name)), { outfit, glasses: 'none' });
      if (kind === 'f') look.hair = 'bun';
      else look.beard = 'none';
      return {
        id,
        name: name || t(host === 'bride' ? 'hostBride' : 'hostGroom'),
        host,
        side: host,
        group: '',
        kid: false,
        meal: '',
        allergies: '',
        look
      };
    };
  return [mk('bride', b, 'f', 'gown'), mk('groom', g, 'm', 'tuxedo')];
}
/* H2b: the wedding party at the head table beside the couple, each on their side's half: maid of honour next to
   the bride, then bridesmaids; best man next to the groom, then groomsmen. Whoever else sat at the head table moves
   to its outer ends, and the table grows when it needs more seats, so the couple stay exactly in the middle.
   Returns how many of the party were seated (0 = nothing to do: no couple, no head table or no roles). */
const PARTY_LEFT = ['maid', 'bridesmaid'],
  PARTY_RIGHT = ['bestman', 'groomsman'];
function seatParty(S) {
  const G = S.guests || {},
    head = (S.tables || []).find(x => x.shape === 'head'),
    bride = Object.values(G).find(g => g.host === 'bride'),
    groom = Object.values(G).find(g => g.host === 'groom');
  if (!head || !bride || !groom) return 0;
  const of = roles =>
    roles.flatMap(r =>
      Object.values(G)
        .filter(g => !isHost(g) && g.role === r)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(g => g.id)
    );
  const L = of(PARTY_LEFT),
    R = of(PARTY_RIGHT);
  if (!L.length && !R.length) return 0;
  const party = new Set([...L, ...R]);
  // everyone else at the head table keeps a seat there, at the outer ends
  const others = head.seats.filter(id => id && G[id] && !isHost(G[id]) && !party.has(id)),
    half = Math.ceil(others.length / 2);
  // the party leave wherever they were
  S.tables.forEach(x => (x.seats = x.seats.map(id => (id && party.has(id) ? null : id))));
  S.waiting = S.waiting.filter(id => !party.has(id));
  let left = [...others.slice(0, half), ...[...L].reverse()],
    right = [...R, ...others.slice(half)];
  const old = head.seats.length;
  while (left.length < right.length) left.unshift(null);
  while (right.length < left.length) right.push(null);
  while (left.length * 2 + 2 < old) {
    left.unshift(null);
    right.push(null);
  }
  head.seats = [...left, bride.id, groom.id, ...right];
  return party.size;
}
/* H1: after every change the hosts sit side by side in the middle of the head table. Whoever was in those seats
   swaps to the host's old place (or the unseated list), so moving or seating guests can never push the couple off. */
function keepHosts(S) {
  const hosts = Object.values(S.guests || {})
    .filter(isHost)
    .sort((a, b) => (a.host === 'bride' ? -1 : 1));
  const head = (S.tables || []).find(x => x.shape === 'head');
  if (!hosts.length || !head) return;
  while (head.seats.length < hosts.length) head.seats.push(null);
  const start = Math.floor((head.seats.length - hosts.length) / 2);
  hosts.forEach((h, k) => {
    const target = start + k;
    if (head.seats[target] === h.id) return;
    let from = null;
    S.tables.forEach(x => x.seats.forEach((v, i) => v === h.id && (from = { x, i })));
    const inWait = S.waiting.indexOf(h.id);
    if (inWait >= 0) S.waiting.splice(inWait, 1);
    const other = head.seats[target];
    head.seats[target] = h.id;
    if (from) from.x.seats[from.i] = other || null;
    else if (other) S.waiting.push(other);
  });
}
function undo() {
  if (!hist.length) return;
  appState.S = JSON.parse(hist.pop());
  markDirty();
  appState.sel = { kind: null };
  renderAll();
  toast(t('undone'));
}
function toast(m) {
  const d = document.createElement('div');
  d.className = 'toast';
  d.setAttribute('role', 'status');
  d.textContent = m;
  (document.fullscreenElement || document.body).appendChild(d);
  setTimeout(() => d.remove(), 2200);
}
const P = () => PALETTES[appState.S.event.palette] || PALETTES.blush;
const T = id => appState.S.tables.find(x => x.id === id);
const V = id => appState.S.venue.find(x => x.id === id);
function where(gid) {
  for (const x of appState.S.tables) {
    const i = x.seats.indexOf(gid);
    if (i >= 0) return { t: x, i };
  }
  return null;
}
const headName = () => t(appState.S.event.type === 'wedding' || !appState.S.event.type ? 'headTable' : 'headTableMain');
const tName = x =>
  x.shape === 'head' && x.name === 'Head table'
    ? headName()
    : x.name.replace(/^Table (\d+)$/, (m, n) => t('table') + ' ' + n);

export {
  CFG,
  P,
  T,
  V,
  clearDraft,
  commit,
  headName,
  hist,
  keepHosts,
  makeHosts,
  seatParty,
  markDirty,
  mkGuest,
  normalize,
  tName,
  toast,
  undo,
  where
};
