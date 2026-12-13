import { payReturn } from './pay.js';
import { planLook } from './pagelook.js';
import {
  $,
  appState,
  esc,
  imageDefs,
  L10N,
  loadImages,
  lookImages,
  randLook,
  smartLook,
  t,
  uid,
  UL,
  setDocLang
} from './core.js';
import { CFG, makeHosts, normalize, toast } from './state.js';
import { ptourSeen, startPlannerTour } from './ptour.js';
import { applyArrangement, arrangeDefaults, autoArrange, resolveOverlaps } from './layout.js';
import { hintSeen, logSafe, portraitLook, shareInfo } from './panels.js';
import { isPhone, renderAll, renderPlan } from './actions.js';
import { placeCards, savePlan } from './files.js';
import { fmtDate, guestAlbum, guestPhotos, route } from './guest.js';
import { introDone, introSeen, playIntro } from './intro.js';
import { rsvpDraftFrom, rsvpRender } from './rsvp.js';
import { photoKey, photosLoad } from './photos.js';
import { guestAlbumLoad } from './guestalbum.js';
import { invRefresh } from './invites.js';
import { famLoad } from './families.js';
import { showConflict } from './conflict.js';
import { loadAccess } from './access.js';
import { hasStoredView, storedView } from './listview.js';
/* Startup: decides the page (planner, guest page or RSVP) and loads its data. Part of the planner (app.html); see js/README.md. */
/* ---------------- boot ---------------- */
function measure() {
  const d = $('#gdefs');
  if (d) d.innerHTML = imageDefs();
}
function fatal(msg) {
  $('#loading').hidden = true;
  document.title = 'Supra';
  document.body.classList.add('guestmode');
  $('#app').hidden = true;
  $('#guest').hidden = false;
  $('#guest').innerHTML =
    `<div class="gwrap"><h1>Supra</h1><p class="gnone">${esc(msg)}</p><a class="linkbtn" href="/">${t('goHome')}</a></div>`;
}
function emptyPlan(row) {
  const hosts = makeHosts(row.name); // H1: the couple, in the middle of the head table
  return {
    event: {
      name: row.name || '',
      type: row.type || 'wedding',
      date: row.event_date || '',
      palette: 'blush',
      lang: (navigator.language || '').startsWith('ka') ? 'ka' : 'en'
    },
    guests: Object.fromEntries(hosts.map(h => [h.id, h])),
    waiting: [],
    rules: [],
    venue: [{ id: uid(), type: 'dance', label: '', w: 300, h: 180 }],
    tables: [
      { id: uid(), name: 'Head table', shape: 'head', deco: 'flowers', seats: [null, ...hosts.map(h => h.id), null] },
      ...startTables(row)
    ]
  };
}
/* O1: the welcome asked about how many guests (row.data.event.expect): that many tables of ten, long and round in
   turn, arranged on open. Without an answer, the two tables every new plan had before. */
function startTables(row) {
  const expect = Math.min(300, Math.max(0, +(row.data && row.data.event && row.data.event.expect) || 0));
  if (!expect)
    return [
      { id: uid(), name: 'Table 1', shape: 'rect', deco: 'mixed', seats: Array(10).fill(null) },
      { id: uid(), name: 'Table 2', shape: 'round', deco: 'flowers', seats: Array(8).fill(null) }
    ];
  return Array.from({ length: Math.ceil(expect / 10) }, (_, i) => ({
    id: uid(),
    name: 'Table ' + (i + 1),
    shape: i % 2 ? 'round' : 'rect',
    deco: ['mixed', 'flowers', 'greenery'][i % 3],
    seats: Array(10).fill(null)
  }));
}
/* Turns the sanitized public layout into a drawable plan. Taken seats show the guest's drawing, never their name. */
function fromPublic(d) {
  const o = {
    event: Object.assign({}, d.event || {}),
    guests: {},
    waiting: [],
    rules: [],
    venue: (d.venue || []).map((v, i) => Object.assign({ id: 'pv' + i }, v)),
    tables: []
  };
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const table = d.lookup?.seatMode === 'table';
  o.tables = (d.tables || []).map((x, ti) => {
    // "guests choose their seat": the server sends the table's drawings in name order, not seat order;
    // they fill the taken chairs one after another, so the picture looks seated without telling anyone's seat
    const people = table && Array.isArray(x.people) ? x.people.filter(q => q && q.look && q.look.kind) : [];
    let k = 0;
    return {
      id: 'pt' + ti,
      name: x.name || '',
      shape: x.shape || 'rect',
      deco: x.deco || 'none',
      x: x.x,
      y: x.y,
      rot: x.rot || 0,
      seats: (x.seats || []).map((on, si) => {
        if (!on) return null;
        const id = 'po' + ti + '_' + si;
        if (table) {
          const q = people[k++];
          o.guests[id] = q
            ? { id, name: '', anon: true, look: Object.assign(randLook(q.look.kind, rnd), q.look), kid: !!q.kid }
            : { id, name: '', anon: true, ghost: true, look: randLook('m', rnd), kid: false };
          return id;
        }
        // the organiser's drawing for this seat (no name); a plain stand-in only if the server sends just "taken"
        const real = on && typeof on === 'object' && on.look && on.look.kind;
        o.guests[id] = {
          id,
          name: '',
          anon: true,
          look: real ? Object.assign(randLook(on.look.kind, rnd), on.look) : randLook(null, rnd),
          kid: real ? !!on.kid : false
        };
        return id;
      })
    };
  });
  appState.GL = { mode: d.lookup?.mode === 'exact' ? 'exact' : 'prefix', pin: !!d.lookup?.pin };
  o.event.seatMode = d.lookup?.seatMode === 'table' ? 'table' : 'seat';
  return normalize(o);
}
async function boot() {
  measure();
  {
    const l = UL();
    setDocLang(l);
    $('#loadingtxt').textContent =
      (L10N[l] || L10N.en)[
        location.pathname.startsWith('/r/')
          ? 'rsvpLoading'
          : location.pathname.startsWith('/f/')
            ? 'fpLoading'
            : 'loadingPlan'
      ] || 'Loading…';
  }
  appState.S = { event: { lang: (navigator.language || '').startsWith('ka') ? 'ka' : 'en' }, tables: [], guests: {} };
  const path = location.pathname,
    qs = new URLSearchParams(location.search);
  const gm = path.match(/^\/e\/([\w-]+)/),
    em = path.match(/^\/edit\/([\w-]+)/);
  const slug = gm?.[1] || qs.get('e'),
    id = em?.[1] || qs.get('id');
  if (!CFG.supabaseUrl || CFG.supabaseUrl.startsWith('YOUR_')) {
    fatal('Supra is not connected to its database yet. Fill in config.js.');
    return;
  }
  appState.SB = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
  // 019: how a guest page shows "Made with Supra" (full on Free, small on Standard, none on Pro), asked alongside the
  // page's own data; unknown (older database, network) = full
  const markOf = tok =>
    appState.SB.rpc('page_mark', { p_token: tok }).then(
      r => (r.error ? null : r.data),
      () => null
    );
  // X1c: the card's design on the guest's page (migration 027); unknown (older database, network) = none
  const lookOf = tok =>
    appState.SB.rpc('page_look', { p_token: tok }).then(
      r => (r.error ? null : r.data),
      () => null
    );
  // X2c: the animated invitation on an invitation link (migration 028, Pro); unknown (older database, network) = none
  const introOf = tok =>
    appState.SB.rpc('page_intro', { p_token: tok }).then(
      r => (r.error ? null : r.data),
      () => null
    );
  // G6c: the family page (/f/<token>): only this link's names, no drawings
  const fm = path.match(/^\/f\/([\w-]+)/);
  if (fm) {
    appState.MODE = 'family';
    appState.FTOK = fm[1];
    appState.readOnly = true;
    const mark = markOf(appState.FTOK);
    let r;
    try {
      const { data, error } = await appState.SB.rpc('family_get', { p_token: appState.FTOK });
      if (error) throw error;
      r = data;
    } catch (e) {
      logSafe('family', e);
      fatal(t('fpLoadErr'));
      return;
    }
    if (!r || (r.status !== 'ok' && r.status !== 'closed')) {
      fatal(t('fpGone'));
      return;
    }
    appState.F = r;
    appState.MARK = await mark;
    appState.S = {
      event: {
        name: r.event?.name || '',
        date: r.event?.date || '',
        palette: r.event?.palette || 'blush',
        lang: r.event?.lang || 'ka'
      },
      tables: [],
      guests: {},
      waiting: [],
      rules: [],
      venue: []
    };
    route();
    return;
  }
  const rm = path.match(/^\/r\/([\w-]+)/);
  if (rm) {
    appState.MODE = 'rsvp';
    appState.RTOK = rm[1];
    appState.readOnly = true;
    const mark = markOf(appState.RTOK),
      look = lookOf(appState.RTOK),
      intro = introOf(appState.RTOK);
    let r;
    try {
      const { data, error } = await appState.SB.rpc('rsvp_get', { p_token: appState.RTOK });
      if (error) throw error;
      r = data;
    } catch (e) {
      logSafe('rsvp', e);
      fatal(t('rsvpLoadErr'));
      return;
    }
    if (!r || r.status !== 'ok') {
      fatal(t('rsvpUnavailable'));
      return;
    }
    appState.R = r;
    appState.MARK = await mark;
    appState.PLOOK = await look;
    appState.RD = rsvpDraftFrom(appState.R.invite.answer);
    // only this household's drawings
    await loadImages(r.invite.members.flatMap(m => lookImages(portraitLook(m))));
    appState.S = {
      event: {
        name: r.event.name || '',
        date: r.event.date || '',
        type: r.event.type || 'wedding',
        palette: r.event.palette || 'blush',
        lang: r.invite.lang || r.event.lang || 'ka'
      },
      tables: [],
      guests: {},
      waiting: [],
      rules: [],
      venue: []
    };
    const scene = await intro;
    route();
    window.__supraState = () => ({ R: appState.R, RD: appState.RD });
    // X2c: the opening plays over the page once per guest and phone (the page is drawn underneath, under a cover)
    if (scene && !introSeen(appState.RTOK)) {
      const tok = appState.RTOK;
      playIntro({
        names: r.event.name || '',
        date: r.event.date ? fmtDate(r.event.date) : '',
        lang: UL(),
        scene,
        cover: true
      }).then(how => {
        if (how !== 'missing') introDone(tok);
      });
    }
    // PH2b: the photo wall, if the couple have it (never holds up the page)
    photosLoad(appState.RTOK, null, rsvpRender);
    // PH4c: the couple's album, if they share it
    guestAlbumLoad(appState.RTOK, rsvpRender);
    return;
  }
  // The planner and the guest page draw everything; start loading now, alongside the data.
  const allImages = loadImages();
  if (slug) {
    appState.MODE = 'guest';
    appState.SLUG = slug;
    const mark = markOf(slug),
      look = lookOf(slug);
    const { data, error } = await appState.SB.rpc('public_plan', { p_slug: slug });
    if (error || !data || !data.event) {
      fatal(t('fgUnavailable'));
      return;
    }
    appState.MARK = await mark;
    appState.PLOOK = await look;
    appState.S = fromPublic(data);
    appState.readOnly = true;
  } else {
    const {
      data: { session }
    } = await appState.SB.auth.getSession();
    if (!session) {
      location.replace('/?next=' + encodeURIComponent(path + location.search));
      return;
    }
    if (!id) {
      location.replace('/');
      return;
    }
    const { data, error } = await appState.SB.from('events').select('*').eq('id', id).maybeSingle();
    if (error || !data) {
      fatal(t('notFound'));
      return;
    }
    if (data.deleted_at) {
      fatal(t('inTrash'));
      return;
    }
    appState.ROW = data;
    appState.DRAFT = 'supra.draft.' + appState.ROW.id;
    const fromRow = data.data && data.data.tables ? normalize(data.data) : normalize(emptyPlan(data));
    let draft = null;
    try {
      draft = JSON.parse(localStorage.getItem(appState.DRAFT) || 'null');
    } catch (e) {}
    if (draft && draft.data && (draft.base === appState.ROW.version || draft.base === appState.ROW.updated_at)) {
      appState.S = normalize(draft.data);
      appState.dirty = true;
    } else if (draft && draft.data && JSON.stringify(normalize(draft.data)) !== JSON.stringify(fromRow)) {
      // Unsaved changes on this device, but the plan was saved elsewhere since: let the organiser choose (R8).
      appState.S = normalize(draft.data);
      appState.dirty = true;
      appState.conflict = data;
    } else appState.S = fromRow;
    if (!appState.S.event.name) appState.S.event.name = appState.ROW.name;
    // Guests that arrive without a drawing (the sample wedding from "Your events") get one now, and it is saved.
    if (!appState.readOnly) {
      const bare = Object.values(appState.S.guests).filter(g => !g.look);
      bare.forEach(g => {
        g.look = g.host
          ? Object.assign(smartLook(g.name, '', { kind: g.host === 'bride' ? 'f' : 'm' }), {
              outfit: g.host === 'bride' ? 'gown' : 'tuxedo',
              glasses: 'none'
            })
          : smartLook(g.name, g.group);
      });
      if (bare.length) appState.dirty = true;
    }
    // Organiser preview: exactly what an anonymous guest would get, whether or not the page is published.
    if (qs.get('preview')) {
      const pv = await appState.SB.rpc('preview_public_plan', { p_event: appState.ROW.id });
      if (pv.error || !pv.data) {
        logSafe('preview', pv.error);
        fatal(t('pvErr'));
        return;
      }
      // X1c: the look from the plan, as page_look would answer once published
      await loadAccess();
      appState.PLOOK = planLook(appState.S.event);
      appState.PREVIEW = shareInfo().status;
      appState.PREVIEW_ID = appState.ROW.id;
      appState.SLUG = appState.ROW.slug;
      appState.MODE = 'guest';
      appState.readOnly = true;
      appState.S = fromPublic(pv.data);
      document.title = t('pvTitle') + ' · ' + (appState.S.event.name || 'Supra');
    }
  }
  if (appState.MODE === 'edit' && !appState.readOnly) await loadAccess();
  appState.hintOpen = !hintSeen();
  // The guest page shows its search box at once; results wait for the drawings (guestSearch). The planner waits here.
  if (appState.MODE === 'edit') await allImages;
  // O1: a new hall of many tables (the welcome's guest count) gets the Arrange grid, the dance floor beside it
  if (appState.S.tables.some(x => x.x === undefined))
    appState.S.tables.length > 3 ? applyArrangement(arrangeDefaults()) : autoArrange();
  resolveOverlaps();
  // /edit/<id>?panel=guests opens the planner on that panel (used by the next-step buttons on "Your events")
  if (appState.MODE === 'edit') appState.view = storedView();
  const startPanel = qs.get('panel');
  if (
    appState.MODE === 'edit' &&
    !appState.readOnly &&
    ['event', 'guests', 'invites', 'share', 'photos'].includes(startPanel)
  )
    appState.panel = startPanel;
  route();
  // PH2c: the photo wall on the public guest page, sent under this phone's key (never in the organiser's preview)
  if (appState.MODE === 'guest' && !appState.PREVIEW) {
    const key = photoKey();
    if (key) photosLoad(appState.SLUG, key, guestPhotos);
    guestAlbumLoad(appState.SLUG, guestAlbum);
  }
  // B3d: on a phone, a plan whose seats would be too small to tap opens as the list (unless a view was chosen by hand
  // on this device; the switch made here isn't saved as a choice)
  if (appState.MODE === 'edit' && appState.view === 'plan' && isPhone() && !hasStoredView()) {
    const s = document.querySelector('#plan .seat');
    if (s && s.getBoundingClientRect().width < 24) {
      appState.view = 'list';
      renderAll();
      toast(t('lvAuto'));
    }
  }
  document.fonts?.ready.then(() => {
    if (!appState.guestMode) renderPlan();
  });
  if (appState.MODE === 'edit' && (appState.dirty || !(appState.ROW.data && appState.ROW.data.tables))) {
    appState.dirty = true;
    savePlan();
  }
  if (appState.MODE === 'edit' && appState.conflict) showConflict(appState.conflict);
  // O3: the guided tour, the first time the planner opens on this device (not over a save conflict or the cards)
  // O4: /edit/<id>?tour=1 (Help on "Your events") starts it again; the parameter is dropped
  else if (
    appState.MODE === 'edit' &&
    !appState.readOnly &&
    (!ptourSeen() || qs.get('tour') === '1') &&
    qs.get('do') !== 'cards'
  )
    requestAnimationFrame(() => startPlannerTour());
  if (qs.has('tour')) {
    qs.delete('tour');
    history.replaceState(history.state, '', location.pathname + (qs.size ? '?' + qs : ''));
  }
  // /edit/<id>?do=cards opens the place cards at once (the quick action on "Your events"), unless a save conflict
  // needs an answer first. The parameter is dropped so a reload doesn't open them again.
  if (appState.MODE === 'edit' && qs.get('do') === 'cards') {
    qs.delete('do');
    history.replaceState(history.state, '', location.pathname + (qs.size ? '?' + qs : ''));
    if (!appState.readOnly && !appState.conflict) placeCards();
  }
  if (appState.MODE === 'edit' && !appState.readOnly) {
    // E1c: back from the bank's page
    if (qs.get('pay') && !appState.conflict) payReturn(qs);
    invRefresh();
    // G6d: names families sent show as "n new" in the Guests tab
    famLoad();
  }
  window.__supraState = () => appState.S;
}

export { boot, fatal };
