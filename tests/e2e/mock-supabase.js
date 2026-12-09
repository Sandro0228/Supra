// Test double for supabase-js used by the browser tests. Behaviour is driven by localStorage:
//   mockcfg  = {sessionDelay, session:'valid'|'none'|'expired'|'reject'|'hang', signinDelay, signin:'ok'|'bad'|'net'}
//   mocksess = '1' when a stored session exists;  mockdb = {events:[...]}
(() => {
  const cfg = () => JSON.parse(localStorage.getItem('mockcfg') || '{}');
  const db = () => JSON.parse(localStorage.getItem('mockdb') || '{"events":[]}');
  const put = d => localStorage.setItem('mockdb', JSON.stringify(d));
  const sleep = ms => new Promise(r => setTimeout(r, ms || 0));
  const user = { id: 'u1', email: 'sandro@example.com' };
  const mkSession = expired => ({
    user,
    access_token: 't',
    expires_at: Math.floor(Date.now() / 1000) + (expired ? -3600 : 3600)
  });
  const listeners = new Set();
  const emit = (ev, s) => listeners.forEach(fn => fn(ev, s));
  window.__mockEmit = (ev, valid) => emit(ev, valid ? mkSession(false) : null);
  window.__mockCalls = [];
  function storedSession() {
    const c = cfg();
    if (!localStorage.getItem('mocksess')) return null;
    return c.session === 'expired' ? mkSession(true) : mkSession(false);
  }
  function get(o, path) {
    if (path.includes('->')) {
      const [a, b] = path.split('->');
      return (o[a] || {})[b];
    }
    return o[path];
  }
  function q(table) {
    let op = 'select',
      payload = null,
      filters = [],
      cols = '*',
      single = false,
      maybe = false,
      span = null;
    const api = {
      select(c) {
        cols = c || '*';
        return api;
      },
      insert(p) {
        op = 'insert';
        payload = p;
        return api;
      },
      update(p) {
        op = 'update';
        payload = p;
        return api;
      },
      delete() {
        op = 'delete';
        return api;
      },
      eq(k, v) {
        filters.push([k, v]);
        return api;
      },
      in(k, vs) {
        filters.push([k, vs, 'in']);
        return api;
      },
      order() {
        return api;
      },
      limit() {
        return api;
      },
      range(a, b) {
        span = [a, b];
        return api;
      },
      single() {
        single = true;
        return api;
      },
      maybeSingle() {
        maybe = true;
        return api;
      },
      then(res, rej) {
        return sleep(cfg().dbDelay || 0)
          .then(run)
          .then(res, rej);
      }
    };
    function run() {
      const d = db();
      const rs = d[table] || [];
      const m = r =>
        filters.every(([k, v, how]) =>
          how === 'in' ? v.includes(r[k]) : r[k] === v || (r[k] != null && String(r[k]) === String(v))
        );
      if (!localStorage.getItem('mocksess'))
        return { data: op === 'select' ? [] : null, error: op === 'select' ? null : { message: 'not signed in' } };
      // the real server takes the filters in the address: a list of more than 100 ids makes it too long (414)
      if (filters.some(([, v, how]) => how === 'in' && v.length > 100))
        return { data: null, error: { message: 'URI Too Long', status: 414 } };
      // mirrors migration 017: family links get a server-made token and start on
      if (op === 'insert' && table === 'family_links') {
        if (cfg().famFail) return { data: null, error: { message: 'network' } };
        const fev = (d.events || []).find(e => e.id === (Array.isArray(payload) ? payload[0] : payload).event_id);
        if (fev && !has(fev, 'families')) return { data: null, error: { message: 'standard required', code: 'P0001' } };
        const out = (Array.isArray(payload) ? payload : [payload]).map(p =>
          Object.assign({ label: '', side: '', group_name: '' }, JSON.parse(JSON.stringify(p)), {
            id: 'fl' + Math.random().toString(36).slice(2, 8),
            token: newToken(),
            open: true,
            created_at: new Date().toISOString()
          })
        );
        out.forEach(r => (r.label = String(r.label).replace(/\s+/g, ' ').trim()));
        d.family_links = (d.family_links || []).concat(out);
        put(d);
        window.__mockCalls.push(['insert:family_links', payload]);
        return { data: single || maybe ? out[0] : out, error: null };
      }
      // mirrors migration 006: the server picks the token and new events start as private drafts (Balanced)
      if (op === 'insert' && table === 'invites') {
        if (cfg().invFail) return { data: null, error: { message: 'network' } };
        const ie = (d.events || []).find(e => e.id === (Array.isArray(payload) ? payload[0] : payload).event_id);
        if (ie && overFree(ie)) return { data: null, error: { message: 'event pass required', code: 'P0001' } };
        // mirrors migration 008: server-made token, pending state, cleaned members
        const out = (Array.isArray(payload) ? payload : [payload]).map(p =>
          invDerive(
            Object.assign(
              {
                id: 'inv' + Math.random().toString(36).slice(2, 8),
                members: [],
                extra_allowed: 0,
                lang: 'ka',
                sent: [],
                answer: null,
                revoked: false,
                phone: null,
                email: null,
                created_at: new Date().toISOString()
              },
              JSON.parse(JSON.stringify(p)),
              { token: newToken() }
            )
          )
        );
        d.invites = (d.invites || []).concat(out);
        put(d);
        window.__mockCalls.push(['insert:invites', payload]);
        return { data: single || maybe ? out[0] : out, error: null };
      }
      // migration 018: one free wedding per account (the sample wedding and the trash don't count)
      if (op === 'insert' && table === 'events') {
        const sample = o => !!(o.data && o.data.event && o.data.event.sample);
        if (!sample(payload) && rs.some(o => !o.deleted_at && !sample(o) && planOf(o) === 'free'))
          return { data: null, error: { message: 'free event used', code: 'P0001' } };
      }
      if (op === 'insert') {
        const r = Object.assign(
          {
            id: Math.random().toString(36).slice(2),
            owner: 'u1',
            data: {},
            public_data: {},
            updated_at: new Date().toISOString()
          },
          payload,
          {
            slug: newToken(),
            share_status: 'draft',
            guest_page: false,
            share_expires_at: null,
            lookup_mode: 'exact',
            lookup_pin_hash: null,
            show_tablemates: false,
            show_layout: false,
            plan: 'free' // migration 011: new events are free (seeded events count as launch passes)
          }
        );
        rs.push(r);
        d[table] = rs;
        put(d);
        return { data: r, error: null };
      }
      if (op === 'update') {
        if (table === 'invites' && cfg().invFail) return { data: null, error: { message: 'network' } };
        if (table === 'family_names' && cfg().famFail) return { data: null, error: { message: 'network' } };
        if (table === 'photos' && cfg().photoEditFail) return { data: null, error: { message: 'network' } };
        let out = null;
        const p = JSON.parse(JSON.stringify(payload));
        [
          'slug',
          'lookup_pin_hash',
          'share_status',
          'share_expires_at',
          'guest_page',
          'token',
          'deleted_at',
          'trash_share_status',
          'version'
        ].forEach(k => delete p[k]);
        rs.forEach(r => {
          if (m(r)) {
            // mirrors migration 010: version counts plan changes (only for rows that have the column)
            if (r.version !== undefined && 'data' in p && JSON.stringify(p.data) !== JSON.stringify(r.data))
              r.version++;
            // mirrors migration 022: the owner only marks a guest's colours as applied
            if (table === 'guest_looks') r.applied_at = p.applied_at;
            // mirrors migration 023: the couple only hide or show a photo
            else if (table === 'photos') {
              if ('hidden' in p) r.hidden = !!p.hidden;
            } else Object.assign(r, p, { updated_at: new Date().toISOString() });
            if (table === 'invites') invDerive(r);
            // mirrors migration 017: the owner changes only the status, and the server notes when
            if (table === 'family_names') r.decided_at = new Date().toISOString();
            out = r;
          }
        });
        put(d);
        window.__mockCalls.push([
          table === 'invites' || table === 'family_names' || table === 'guest_looks' ? 'update:' + table : 'update',
          payload
        ]);
        return { data: out, error: null };
      }
      if (op === 'delete') {
        // mirrors migration 009: events are deleted for good only from the trash
        d[table] = rs.filter(r => !m(r) || (table === 'events' && !r.deleted_at));
        window.__mockCalls.push(['delete:' + table, filters]);
        put(d);
        return { error: null };
      }
      // migration 011: the owner's plans; seeded events without a plan field count as launch passes
      if (table === 'entitlements' && op === 'select')
        return {
          data: (d.events || [])
            .filter(e => planOf(e) !== 'free')
            .map(e => ({
              kind: { pass: 'event_pass', standard: 'standard', pro: 'pro_event', business: 'pro' }[e.plan || 'pass'],
              event_id: e.id,
              status: 'active',
              starts_at: '2026-01-01',
              ends_at: null
            }))
            .concat(d.entitlements || []),
          error: null
        };
      let out = rs.filter(m);
      if (cols !== '*') {
        out = out.map(r => {
          const o = {};
          cols.split(',').forEach(c => {
            const [al, src] = c.includes(':') ? c.split(':') : [c, c];
            o[al] = get(r, src);
          });
          return o;
        });
      }
      if (single || maybe) return { data: out[0] || null, error: null };
      if (span) out = out.slice(span[0], span[1] + 1);
      return { data: out, error: null };
    }
    return api;
  }
  // Mirrors supabase/002_guest_lookup.sql closely enough for UI tests (privacy itself is tested in SQL).
  const newToken = () =>
    Array.from(
      crypto.getRandomValues(new Uint8Array(22)),
      b => 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]
    )
      .join('')
      .slice(0, 22);
  const statusOf = ev => {
    const st = ev.share_status || (ev.guest_page === false ? 'draft' : 'published');
    return st === 'published' && ev.share_expires_at && new Date(ev.share_expires_at) <= new Date() ? 'expired' : st;
  };
  // migrations 011 and 018: plans. ev.plan is free | pass (011, = standard) | standard | pro | business; seeded events
  // without one count as passes. ev.addons: {photos, photosMore, photosExtend, packs: [...]}.
  const PLANS = { free: 'free', pass: 'standard', standard: 'standard', pro: 'pro', business: 'business' };
  const planOf = ev => PLANS[ev.plan || 'pass'] || 'standard';
  // mirrors supra_event_features (018)
  const featuresOf = ev => {
    const pl = planOf(ev),
      paid = pl !== 'free',
      top = pl === 'pro' || pl === 'business',
      a = ev.addons || {},
      d = ev.event_date || ev.data?.event?.date;
    return strip({
      plan: pl,
      replies: paid,
      families: paid,
      personLinks: paid,
      looks: paid,
      designs: top ? 'all' : paid ? 'standard' : 'basic',
      packs: top ? 'all' : a.packs || [],
      animated: top,
      mark: top ? 'none' : paid ? 'small' : 'full',
      photos: !!a.photos,
      photoCap: a.photos ? 2000 + (a.photosMore || 0) : null,
      photosUntil:
        a.photos && d
          ? new Date(new Date(d + 'T00:00:00Z').getTime() + (30 + 90 * (a.photosExtend || 0)) * 864e5)
              .toISOString()
              .slice(0, 10)
          : null
    });
  };
  const has = (ev, k) => !!featuresOf(ev)[k];
  // migration 014: the couple (host bride / groom) are not guests
  const notHost = g => !g || (g.host !== 'bride' && g.host !== 'groom');
  const countGuests = data => Object.values((data && data.guests) || {}).filter(notHost).length;
  const guestsOf = ev => countGuests(ev.data);
  const overFree = ev => planOf(ev) === 'free' && guestsOf(ev) > 40;
  const live = ev => statusOf(ev) === 'published' && !ev.deleted_at;
  const layoutOn = ev => (ev.show_layout === undefined ? true : !!ev.show_layout);
  const shareState = ev => ({
    status: statusOf(ev),
    slug: ev.slug,
    expires: ev.share_expires_at || null,
    mode: ev.lookup_mode || 'exact',
    pin: !!ev.lookup_pin_hash,
    mates: !!ev.show_tablemates,
    layout: layoutOn(ev)
  });
  const norm = s =>
    String(s || '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  // mirrors supra_skel (migration 007): Georgian and Latin spellings of a name reduce to one form
  const GEO = 'აბგდევზთიკლმნოპჟრსტუფქღყშჩცძწჭხჯჰ',
    LAT = 'abgdevztiklmnopjrstupkgkscczccxjh';
  function skel(x) {
    let r = [...norm(x)]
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
  function publicPlan(ev) {
    const p = publicPlanAll(ev);
    if (!layoutOn(ev)) {
      delete p.tables;
      delete p.venue;
    }
    p.lookup.layout = layoutOn(ev);
    return p;
  }
  function publicPlanAll(ev) {
    const d = ev.data || {};
    return {
      event: {
        name: d.event?.name,
        date: d.event?.date,
        palette: d.event?.palette,
        lang: d.event?.lang,
        type: d.event?.type
      },
      tables: (d.tables || []).map(t => ({
        people:
          d.event?.seatMode === 'table'
            ? (t.seats || [])
                .map(s => typeof s === 'string' && d.guests[s])
                .filter(Boolean)
                .sort((a, b) => (a.name < b.name ? -1 : 1))
                .map(g => ({ look: g.look, kid: !!g.kid }))
            : null,
        name: t.name,
        shape: t.shape,
        deco: t.deco,
        x: t.x,
        y: t.y,
        rot: t.rot,
        seats: (t.seats || []).map(s => {
          const g = typeof s === 'string' && d.guests[s];
          if (!g) return false;
          if (d.event?.seatMode === 'table') return true;
          const L = g.look || {},
            k = ['kind', 'skin', 'hair', 'hairColor', 'beard', 'beardColor', 'eye', 'outfit', 'outfitColor', 'glasses'];
          return { look: Object.fromEntries(k.filter(x => x in L).map(x => [x, L[x]])), kid: !!g.kid };
        })
      })),
      venue: (d.venue || []).map(v => ({ type: v.type, label: v.label, x: v.x, y: v.y, w: v.w, h: v.h, rot: v.rot })),
      lookup: {
        mode: ev.lookup_mode || 'prefix',
        pin: !!ev.lookup_pin_hash,
        seatMode: d.event?.seatMode === 'table' ? 'table' : 'seat'
      }
    };
  }
  function findSeat(ev, query, pin) {
    const qn = norm(query);
    if (qn.replace(/ /g, '').length < 3) return { status: 'short', matches: [] };
    window.__mockCalls.push(['find_seat', query]);
    if (ev.lookup_pin_hash && String(pin || '').trim() !== ev.lookup_pin_hash) return { status: 'pin', matches: [] };
    const d = ev.data,
      rows = [];
    (d.tables || []).forEach((t, ti) =>
      (t.seats || []).forEach((s, si) => {
        const g = typeof s === 'string' && d.guests[s];
        if (g) rows.push({ g, ti, si, t, nn: norm(g.name), sk: skel(g.name) });
      })
    );
    const sw = qn.replace(/^(\S+) (.+)$/, '$2 $1'),
      k = skel(qn),
      ks = k.replace(/^(\S+) (.+)$/, '$2 $1'),
      useK = k.replace(/ /g, '').length >= 3;
    const hit = r =>
      ev.lookup_mode === 'exact'
        ? r.nn === qn || r.nn === sw || (useK && (r.sk === k || r.sk === ks))
        : r.nn.startsWith(qn) ||
          (' ' + r.nn).includes(' ' + qn) ||
          (useK && (r.sk.startsWith(k) || (' ' + r.sk).includes(' ' + k)));
    const ms = rows.filter(r => notHost(r.g) && hit(r)); // migration 014: the couple are not searchable
    if (!ms.length) return { status: 'none', matches: [] };
    if (ms.length > 5) return { status: 'many', matches: [] };
    return {
      status: 'ok',
      matches: ms.map(r => ({
        name: r.g.name,
        look: r.g.look,
        kid: !!r.g.kid,
        table: r.ti,
        tableName: r.t.name,
        seat: d.event?.seatMode === 'table' ? null : r.si + 1,
        mates: ev.show_tablemates ? rows.filter(o => o.ti === r.ti && o.si !== r.si).map(o => o.g.name) : null
      }))
    };
  }
  function invDerive(i) {
    const ids = [...new Set((i.members || []).filter(Boolean))];
    i.members = ids;
    if (i.answer) {
      const m = {};
      ids.forEach(id => {
        const v = i.answer.members && i.answer.members[id];
        if (v && typeof v.coming === 'boolean') m[id] = v;
      });
      i.answer = Object.assign({}, i.answer, {
        members: m,
        extras: (i.answer.extras || []).slice(0, i.extra_allowed || 0)
      });
    }
    i.coming_count = i.answer
      ? Object.values(i.answer.members).filter(v => v.coming).length + (i.answer.extras || []).length
      : 0;
    // migration 021: a household with members still unanswered (a person answered first) stays pending
    i.state = !i.answer
      ? 'pending'
      : i.coming_count > 0
        ? 'coming'
        : ids.some(id => !(id in i.answer.members))
          ? 'pending'
          : 'declined';
    return i;
  }
  // RSVP (migration 008): one household per token; strict answers; deadline 24 h before starts_at unless set or switched off.
  const RMEALS = ['', 'meat', 'fish', 'veg', 'vegan', 'kids'],
    LOOK = ['kind', 'skin', 'hair', 'hairColor', 'beard', 'beardColor', 'eye', 'outfit', 'outfitColor', 'glasses'];
  const strip = o => JSON.parse(JSON.stringify(o, (k, v) => (v === null ? undefined : v)));
  function rsvpDeadline(ev) {
    if (ev.rsvp_no_deadline) return null;
    if (ev.rsvp_deadline) return ev.rsvp_deadline;
    return ev.starts_at ? new Date(new Date(ev.starts_at).getTime() - 864e5).toISOString() : null;
  }
  // migration 015: what guests may see of the day timetable (supra_parts), only their own parts when the couple decide
  function rsvpParts(d, invited) {
    const txt = (v, n) =>
      String(v || '')
        .trim()
        .slice(0, n) || null;
    // the plan's first six parts with an id and a name or place
    return (Array.isArray(d.event?.parts) ? d.event.parts : [])
      .filter(
        p =>
          p &&
          typeof p === 'object' &&
          !Array.isArray(p) &&
          p.id &&
          (String(p.name || '').trim() || String(p.place || '').trim())
      )
      .slice(0, 6)
      .filter(p => !invited || invited.includes(p.id))
      .map(p => ({
        id: String(p.id).slice(0, 40),
        name: txt(p.name, 60),
        time: /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(p.time || '') ? p.time : null,
        place: txt(p.place, 200),
        map: /^https:\/\/\S+$/.test(p.map || '') && p.map.length <= 500 ? p.map : null
      }));
  }
  // migration 020 (GP1): where the household sits (members, then plus-ones already in the plan), once seating is ready
  function householdSeats(inv, ev, only) {
    const d = ev.data || {},
      ex = d.rsvpExtra && typeof d.rsvpExtra === 'object' && !Array.isArray(d.rsvpExtra) ? d.rsvpExtra : {},
      ids = only || [
        ...(inv.members || []),
        ...Object.keys(ex)
          .filter(k => ex[k] && ex[k].inv === inv.id)
          .sort()
      ],
      rows = [];
    (Array.isArray(d.tables) ? d.tables : []).forEach((t, ti) =>
      (t && Array.isArray(t.seats) ? t.seats : []).forEach((s, si) => {
        const g = typeof s === 'string' && d.guests && d.guests[s];
        if (g && typeof g === 'object') rows.push({ gid: s, g, ti, si, t });
      })
    );
    return rows
      .filter(r => ids.includes(r.gid))
      .sort((a, b) => ids.indexOf(a.gid) - ids.indexOf(b.gid) || a.ti - b.ti || a.si - b.si)
      .map(r => ({
        id: r.gid,
        name: r.g.name,
        table: r.ti,
        tableName: r.t.name,
        seat: d.event?.seatMode === 'table' ? null : r.si + 1,
        mates: ev.show_tablemates
          ? rows.filter(o => o.ti === r.ti && o.si !== r.si && !ids.includes(o.gid)).map(o => o.g.name)
          : null
      }));
  }
  // migration 021 (GP2a): who a person link is for today (supra_person), or null once they left the household
  function personOf(inv, ev, l) {
    const d = ev.data || {},
      gs = d.guests || {};
    if (l.gid)
      return (inv.members || []).includes(l.gid) && gs[l.gid]
        ? { kind: 'member', id: l.gid, name: gs[l.gid].name }
        : null;
    const k = skel(l.extra_name),
      ex = ((inv.answer && inv.answer.extras) || []).find(x => skel(x.name) === k) || null,
      re = d.rsvpExtra && typeof d.rsvpExtra === 'object' ? d.rsvpExtra : {},
      g =
        Object.keys(re)
          .sort()
          .find(id => re[id] && re[id].inv === inv.id && skel(re[id].name) === k && gs[id]) || null;
    if (!ex && !g) return null;
    return { kind: 'extra', id: g, name: (g && gs[g].name) || (ex && ex.name) || l.extra_name, extra: ex };
  }
  function rsvpPayload(inv, ev, status, per) {
    const d = ev.data || {},
      dl = rsvpDeadline(ev);
    const a = inv.answer || null,
      ans = !per
        ? a
        : !a
          ? null
          : per.kind === 'member'
            ? per.id in (a.members || {})
              ? { members: { [per.id]: a.members[per.id] }, extras: [] }
              : null
            : per.extra
              ? { members: {}, extras: [per.extra] }
              : null;
    return strip({
      status: status || 'ok',
      replies: has(ev, 'replies'), // migration 018: replies need Standard
      event: {
        name: d.event?.name,
        date: d.event?.date,
        type: d.event?.type,
        palette: d.event?.palette,
        lang: d.event?.lang,
        startsAt: ev.starts_at || null,
        venue: ev.venue_name || null,
        mapUrl: ev.venue_map_url || null,
        parts: rsvpParts(d, d.event?.partsWho === 'couple' ? inv.parts || null : null),
        partsWho: d.event?.partsWho === 'couple' ? 'couple' : 'guests'
      },
      invite: {
        name: inv.name || '',
        lang: inv.lang || 'ka',
        extraAllowed: per ? 0 : inv.extra_allowed || 0,
        members: (inv.members || [])
          .filter(id => d.guests && d.guests[id] && (!per || (per.kind === 'member' && id === per.id)))
          .map(id => {
            const g = d.guests[id],
              L = g.look || {};
            // migration 022: colours the guest chose that the planner hasn't applied yet
            const mine = (db().guest_looks || []).find(o => o.event_id === ev.id && o.gid === id && !o.applied_at);
            return {
              id,
              name: g.name,
              look: Object.assign(
                Object.fromEntries(LOOK.filter(x => x in L).map(x => [x, L[x]])),
                mine ? mine.look : {}
              ),
              kid: !!g.kid
            };
          }),
        answer: ans,
        answeredAt: ans ? inv.answered_at || null : null
      },
      person: per ? { kind: per.kind, name: per.name, colors: !!per.id && colorsOpen(ev, per.id) } : null,
      seats:
        ev.data?.event?.seatsReady === true ? householdSeats(inv, ev, per ? (per.id ? [per.id] : []) : null) : null,
      deadline: dl,
      closed: ev.rsvp_open === false || (dl !== null && Date.now() >= new Date(dl).getTime())
    });
  }
  // migration 016: parts in an answer are distinct ids of 1–40 characters, at most six (supra_clean_parts)
  function cleanParts(v, strict, bad) {
    if (v == null) return null;
    if (!Array.isArray(v) || v.some(x => typeof x !== 'string')) {
      if (strict) bad('parts must be a list of part ids');
      return null;
    }
    return [...new Set(v.filter(x => x.length >= 1 && x.length <= 40))].slice(0, 6);
  }
  function rsvpClean(inv, a, ids) {
    const bad = m => {
      throw { message: m, code: '22023' };
    };
    // supra_answer_parts: only this household's parts, at least one when coming
    if (ids && a && typeof a === 'object')
      [...Object.values(a.members || {}), ...(Array.isArray(a.extras) ? a.extras : [])].forEach(v => {
        if (!v || !Array.isArray(v.parts) || ('coming' in v && v.coming !== true)) return;
        if (v.parts.some(p => !ids.includes(p))) bad('unknown part of the day');
        if (!v.parts.length) bad('choose at least one part of the day');
      });
    if (!a || typeof a !== 'object' || Array.isArray(a)) bad('answer must be an object');
    const members = {};
    for (const id of inv.members || []) {
      const v = (a.members || {})[id];
      if (!v || typeof v.coming !== 'boolean') bad('every member needs coming yes or no');
      const meal = v.meal || '';
      if (!RMEALS.includes(meal)) bad('unknown meal');
      members[id] = { coming: v.coming, meal: v.coming ? meal : '' };
      const ps = v.coming ? cleanParts(v.parts, true, bad) : null;
      if (ps) members[id].parts = ps;
    }
    const ex = a.extras || [];
    if (!Array.isArray(ex)) bad('extras must be a list');
    if (ex.length > (inv.extra_allowed || 0)) bad('too many extra guests');
    const extras = ex.map(x => {
      const n = String(x.name || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!n || n.length > 80) bad('extra guest needs a name');
      const meal = x.meal || '';
      if (!RMEALS.includes(meal)) bad('unknown meal');
      const ps = cleanParts(x.parts, true, bad);
      return ps ? { name: n, meal, parts: ps } : { name: n, meal };
    });
    const al = String(a.allergies || '').trim(),
      msg = String(a.message || '').trim();
    if (al.length > 500) bad('allergies too long');
    if (msg.length > 1000) bad('message too long');
    return { members, extras, allergies: al, message: msg };
  }
  function familyRpc(fn, args) {
    const d = db(),
      l = (d.family_links || []).find(x => x.token === args.p_token),
      ev = l && (d.events || []).find(e => e.id === l.event_id);
    window.__mockCalls.push([fn, args]);
    if (!l || !ev || ev.deleted_at) return { data: { status: 'unavailable' }, error: null };
    if (cfg().fam === 'net') return { data: null, error: { message: 'network' } };
    d.family_names = d.family_names || [];
    const mine = () => d.family_names.filter(n => n.link_id === l.id),
      get = () =>
        strip({
          status: l.open && has(ev, 'families') ? 'ok' : 'closed', // 018: family links need Standard
          event: {
            name: ev.data?.event?.name,
            date: ev.data?.event?.date,
            lang: ev.data?.event?.lang,
            palette: ev.data?.event?.palette
          },
          link: { label: l.label || null, side: l.side || null },
          names: mine().map(n => ({
            id: n.id,
            name: n.name,
            group: n.group_name || null,
            hh: n.hh || null,
            status: n.status
          })),
          left: Math.max(0, 150 - mine().length)
        });
    if (fn === 'family_get') return { data: get(), error: null };
    if (fn === 'family_withdraw') {
      if (l.open)
        d.family_names = d.family_names.filter(
          n => !(n.id === args.p_id && n.link_id === l.id && n.status === 'waiting')
        );
      put(d);
      return { data: get(), error: null };
    }
    if (!l.open || !has(ev, 'families')) return { data: Object.assign(get(), { status: 'closed' }), error: null };
    if (cfg().fam === 'rate') return { data: { status: 'rate_limited', retry_after: 3600 }, error: null };
    const list = args.p_names;
    if (!Array.isArray(list) || list.length > 150)
      return { data: null, error: { message: 'names must be a list', code: '22023' } };
    let added = 0;
    for (const x of list) {
      const nm = String(x?.name || '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!nm) continue;
      if (nm.length > 80) return { data: null, error: { message: 'a name is up to 80 letters', code: '22023' } };
      if (mine().some(n => n.name.toLowerCase() === nm.toLowerCase())) continue;
      if (mine().length >= 150) {
        put(d);
        return { data: Object.assign(get(), { status: 'full', added }), error: null };
      }
      d.family_names.push({
        id: 'fn' + Math.random().toString(36).slice(2, 8),
        link_id: l.id,
        event_id: l.event_id,
        name: nm,
        group_name: String(x.group || '')
          .trim()
          .slice(0, 60),
        hh: String(x.hh || '')
          .trim()
          .slice(0, 40),
        status: 'waiting'
      });
      added++;
    }
    put(d);
    return { data: Object.assign(get(), { added }), error: null };
  }
  function rsvpRpc(fn, args) {
    const d = db(),
      link = (d.guest_links || []).find(l => l.token === args.p_token && !l.revoked),
      inv = (d.invites || []).find(i => (link ? i.id === link.invite_id : i.token === args.p_token) && !i.revoked);
    window.__mockCalls.push([fn, args]);
    const ev = inv && d.events.find(e => e.id === inv.event_id),
      per = link && inv && ev ? personOf(inv, ev, link) : null;
    if (!inv || !ev || ev.deleted_at || (link && !per)) return { data: { status: 'unavailable' }, error: null };
    if (fn === 'rsvp_get') return { data: rsvpPayload(inv, ev, null, per), error: null };
    const p = rsvpPayload(inv, ev, null, per);
    if (!p.replies) return { data: p, error: null }; // 018: nothing is saved without Standard
    if (p.closed) return { data: Object.assign(p, { status: 'closed' }), error: null };
    if (per && per.kind !== 'member') return { data: Object.assign(p, { status: 'readonly' }), error: null }; // 021
    if (cfg().rsvp === 'rate') return { data: { status: 'rate_limited', retry_after: 3600 }, error: null };
    if (cfg().rsvp === 'net') return { data: null, error: { message: 'network' } };
    try {
      const ids = (p.event.parts || []).map(x => x.id);
      if (!per) inv.answer = rsvpClean(inv, args.p_answer, ids);
      else {
        // 021: a member's link answers only for that member; the rest of the household's answer stays
        const v = args.p_answer && args.p_answer.members && args.p_answer.members[per.id];
        if (!v || typeof v.coming !== 'boolean') throw { message: 'say coming yes or no', code: '22023' };
        const one = rsvpClean({ members: [per.id], extra_allowed: 0 }, { members: { [per.id]: v } }, ids);
        const a = inv.answer || { members: {}, extras: [], allergies: '', message: '' };
        inv.answer = Object.assign({}, a, { members: Object.assign({}, a.members, one.members) });
      }
    } catch (e) {
      return { data: null, error: e };
    }
    inv.answered_at = new Date().toISOString();
    const before = inv.state;
    invDerive(inv);
    (d.invite_log = d.invite_log || []).unshift({
      id: Date.now(),
      invite_id: inv.id,
      event_id: inv.event_id,
      at: inv.answered_at,
      by: 'guest',
      state_before: before,
      state_after: inv.state,
      coming_after: inv.coming_count
    });
    put(d);
    return { data: rsvpPayload(inv, ev, null, per), error: null };
  }
  // migration 022 (GP3a): guests choose hair, beard and clothes colours from the planner's palettes
  const PAL = {
    hairColor: ['#1E1916', '#3A2618', '#6A4226', '#9C6430', '#D2AE6B', '#B4472C', '#9B9792', '#ECE6DA'],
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
    ]
  };
  PAL.beardColor = PAL.hairColor;
  function colorsOpen(ev, gid) {
    const g = (ev.data.guests || {})[gid];
    return has(ev, 'looks') && ev.data.event?.looksOff !== true && !!g && !['bride', 'groom'].includes(g.host);
  }
  function lookSet(args) {
    const d = db(),
      res = x => ({ data: x, error: null }),
      bad = m => ({ data: null, error: { message: m, code: '22023' } }),
      l = (d.guest_links || []).find(o => o.token === args.p_token && !o.revoked),
      inv = l && (d.invites || []).find(i => i.id === l.invite_id && !i.revoked),
      ev = inv && d.events.find(e => e.id === inv.event_id),
      per = ev && !ev.deleted_at ? personOf(inv, ev, l) : null;
    window.__mockCalls.push(['look_set', args]);
    if (!per) return res({ status: 'unavailable' });
    if (!per.id) return res({ status: 'later' });
    if (!has(ev, 'looks')) return res({ status: 'locked' });
    if (!colorsOpen(ev, per.id)) return res({ status: 'off' });
    const a = args.p_look;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return bad('look must be an object');
    const clean = {};
    for (const [k, v] of Object.entries(a)) {
      if (!PAL[k]) return bad('only hair, beard and clothes colours');
      const hit = PAL[k].find(c => c.toUpperCase() === String(v || '').toUpperCase());
      if (!hit) return bad('not a palette colour');
      clean[k] = hit;
    }
    // a gown or tuxedo is drawn without a clothes colour
    if (['gown', 'tuxedo'].includes((ev.data.guests[per.id].look || {}).outfit)) delete clean.outfitColor;
    const ls = (d.guest_looks = d.guest_looks || []),
      k = ls.findIndex(o => o.event_id === ev.id && o.gid === per.id);
    if (!Object.keys(clean).length) {
      if (k >= 0) ls.splice(k, 1);
    } else {
      const row = {
        id: 'lk-' + per.id,
        event_id: ev.id,
        gid: per.id,
        look: clean,
        updated_at: new Date().toISOString(),
        applied_at: null
      };
      if (k >= 0) ls[k] = row;
      else ls.push(row);
    }
    put(d);
    return res({ status: 'ok', look: clean });
  }
  // migrations 023 and 025 (PH1a, PH2a): the photo wall for guest links. Rows in mockdb.photos, file sizes in
  // mockdb.photo_files (the files themselves in window.__mockFiles). mockcfg.photoNet: every photo call fails;
  // mockcfg.uploadFail = n: the first n uploads fail (as on a bad signal).
  const PHOTO_LIVE = 2 * 3600e3,
    PHOTO_MAX = 5242880,
    THUMB_MAX = 307200;
  function photoWho(tk, dev) {
    const d = db(),
      evOf = id => d.events.find(e => e.id === id && !e.deleted_at),
      l = (d.guest_links || []).find(o => o.token === tk && !o.revoked);
    if (l) {
      const inv = (d.invites || []).find(i => i.id === l.invite_id && !i.revoked),
        ev = inv && evOf(inv.event_id),
        per = ev ? personOf(inv, ev, l) : null;
      return per ? { ev, kind: 'person', name: per.name, key: 'l:' + l.id, invite: inv.id, link: l.id } : null;
    }
    const inv = (d.invites || []).find(i => i.token === tk && !i.revoked),
      iev = inv && evOf(inv.event_id);
    if (iev) return { ev: iev, kind: 'household', name: inv.name, key: 'i:' + inv.id, invite: inv.id };
    const ev = d.events.find(e => e.slug === tk && live(e));
    return ev && /^[A-Za-z0-9_-]{16,64}$/.test(dev || '') ? { ev, kind: 'guest', key: 'd:' + dev } : null;
  }
  function photoWindow(ev) {
    const day = ev.event_date || ev.data?.event?.date;
    if (!day) return null;
    const opens = Date.parse(day + 'T08:00:00+04:00');
    return { opens, closes: opens + 19 * 3600e3 };
  }
  const photoPer = ev => {
    const v = String(ev.data?.event?.photoPer ?? '');
    return /^\d{1,4}$/.test(v) ? Math.max(1, Math.min(2000, +v)) : 200;
  };
  const photoLive = (p, now) =>
    p.state === 'ready' || (p.state === 'pending' && now - Date.parse(p.created_at) < PHOTO_LIVE);
  function photoRpc(fn, args) {
    window.__mockCalls.push([fn, args]);
    if (cfg().photoNet) return { data: null, error: { message: 'Failed to fetch' } };
    const d = db(),
      res = x => ({ data: x, error: null }),
      bad = m => ({ data: null, error: { message: m, code: '22023' } }),
      w = photoWho(args.p_token, args.p_device),
      now = Date.now();
    if (!w) return res({ status: 'unavailable' });
    const ev = w.ev,
      f = featuresOf(ev),
      win = photoWindow(ev),
      iso = t => new Date(t).toISOString(),
      all = (d.photos = d.photos || []).filter(p => p.event_id === ev.id),
      mine = all.filter(p => p.who_key === w.key);
    if (fn === 'photo_info') {
      if (!f.photos || !win) return res({ status: 'none' });
      const span = { opens: iso(win.opens), closes: iso(win.closes) };
      if (now < win.opens) return res({ status: 'soon', ...span });
      if (now >= win.closes) return res({ status: 'closed', ...span });
      const per = photoPer(ev);
      return res({
        status: 'open',
        ...span,
        sent: mine.filter(p => p.state === 'ready').length,
        limit: per,
        left: Math.max(0, per - mine.filter(p => photoLive(p, now)).length),
        full: all.filter(p => photoLive(p, now)).length >= (f.photoCap || 0)
      });
    }
    if (fn === 'photo_begin') {
      if (!f.photos) return res({ status: 'locked' });
      if (!win) return res({ status: 'closed' });
      if (now < win.opens || now >= win.closes)
        return res({ status: 'closed', opens: iso(win.opens), closes: iso(win.closes) });
      if (!['image/jpeg', 'image/webp'].includes(args.p_type)) return bad('photos are JPEG or WebP');
      if (!(args.p_bytes >= 1 && args.p_bytes <= PHOTO_MAX)) return bad('photo too large');
      if (!(args.p_thumb_bytes >= 1 && args.p_thumb_bytes <= THUMB_MAX)) return bad('thumbnail too large');
      if (all.filter(p => photoLive(p, now)).length >= (f.photoCap || 0)) return res({ status: 'full' });
      const per = photoPer(ev);
      if (mine.filter(p => photoLive(p, now)).length >= per) return res({ status: 'limit', limit: per });
      if (mine.filter(p => now - Date.parse(p.created_at) < 3600e3).length >= 60)
        return res({ status: 'rate_limited', retry_after: 3600 });
      const id = crypto.randomUUID(),
        ext = args.p_type === 'image/webp' ? 'webp' : 'jpg',
        base = ev.id + '/' + id;
      d.photos.push({
        id,
        event_id: ev.id,
        path: base + '.' + ext,
        thumb: base + '-t.' + ext,
        kind: w.kind,
        who_key: w.key,
        invite_id: w.invite || null,
        link_id: w.link || null,
        by_name: w.name || null,
        bytes: args.p_bytes,
        thumb_bytes: args.p_thumb_bytes,
        state: 'pending',
        hidden: false,
        created_at: iso(now)
      });
      put(d);
      return res({ status: 'ok', id, bucket: 'photos', path: base + '.' + ext, thumb: base + '-t.' + ext });
    }
    const p = mine.find(x => x.id === args.p_id);
    if (fn === 'photo_done') {
      if (!p) return res({ status: 'unavailable' });
      if (p.state === 'ready') return res({ status: 'ok' });
      if (p.state !== 'pending') return res({ status: 'unavailable' });
      const files = d.photo_files || {},
        a = files[p.path],
        b = files[p.thumb];
      if (a === undefined || b === undefined) return res({ status: 'missing' });
      if (a > PHOTO_MAX || b > THUMB_MAX) {
        Object.assign(p, { state: 'deleted', deleted_at: iso(now) });
        put(d);
        return res({ status: 'too_large' });
      }
      Object.assign(p, { state: 'ready', ready_at: iso(now), bytes: Math.max(a, 1), thumb_bytes: Math.max(b, 1) });
      put(d);
      return res({ status: 'ok' });
    }
    if (fn === 'photo_mine')
      return res({
        status: 'ok',
        photos: mine
          .filter(x => x.state === 'ready')
          .sort((x, y) => (x.created_at < y.created_at ? 1 : -1))
          .map(x => ({ id: x.id, at: x.created_at }))
      });
    if (fn === 'photo_delete') {
      if (!p || p.state === 'deleted') return res({ status: 'unavailable' });
      Object.assign(p, { state: 'deleted', deleted_at: iso(now) });
      put(d);
      return res({ status: 'ok' });
    }
    return { data: null, error: { message: 'unknown rpc' } };
  }
  // a signed URL in the mock: the uploaded file, or a drawing that names the file
  function signedFor(name, files) {
    if (files && files[name]) return URL.createObjectURL(files[name]);
    return (
      'data:image/svg+xml,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#b9a38a"/><text x="10" y="150" font-size="14">${name.replace(/[<&]/g, '')}</text></svg>`
      )
    );
  }
  // migration 026 (PH4a): the couple's shared album for guests (album_info) and the Edge Function album-photos
  // (functions.invoke). mockcfg.albumNet: the function call fails.
  const ALBUM_VIEW = 'mock-album-viewer-key'; // the find-my-seat page needs no device key to look
  function albumOpen(ev) {
    const f = featuresOf(ev),
      d = ev.event_date || ev.data?.event?.date;
    if (!f.photos || ev.data?.event?.albumShared !== true || !d) return null;
    const today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10);
    return today > f.photosUntil ? null : f.photosUntil;
  }
  const albumSeen = ev =>
    (db().photos || [])
      .filter(p => p.event_id === ev.id && p.state === 'ready' && !p.hidden)
      .sort((a, b) =>
        a.created_at !== b.created_at ? (a.created_at < b.created_at ? 1 : -1) : a.id < b.id ? 1 : a.id > b.id ? -1 : 0
      );
  // migration 027 (X1c): the card's design on the guests' pages, when the wedding owns its pack
  const PACK_OF = { vine: 'kartuli', ornament: 'kartuli', pomegranate: 'kartuli' };
  ['vineyard', 'rtveli', 'balcony'].forEach(k => (PACK_OF[k] = 'saperavi'));
  function pageLook(args) {
    window.__mockCalls.push(['page_look', args]);
    if (cfg().lookFail) return { data: null, error: { message: 'network' } };
    const w = photoWho(args.p_token, ALBUM_VIEW),
      e = w && w.ev.data?.event,
      design = e?.card?.design,
      pack = PACK_OF[design];
    if (!w || e.pageLook !== true || !pack) return { data: null, error: null };
    const packs = featuresOf(w.ev).packs;
    return { data: packs === 'all' || (packs || []).includes(pack) ? design : null, error: null };
  }
  // migration 028 (X2c): the animated invitation on invitation links (not the find-my-seat page) on Pro
  function pageIntro(args) {
    window.__mockCalls.push(['page_intro', args]);
    if (cfg().introFail) return { data: null, error: { message: 'network' } };
    const w = photoWho(args.p_token); // no device key: household and person links only
    if (!w || w.ev.data?.event?.introOff === true || !featuresOf(w.ev).animated) return { data: null, error: null };
    return { data: 'dawn', error: null };
  }
  function albumInfo(args) {
    window.__mockCalls.push(['album_info', args]);
    const w = photoWho(args.p_token, ALBUM_VIEW);
    if (!w) return { data: { status: 'unavailable' }, error: null };
    const until = albumOpen(w.ev);
    if (!until) return { data: { status: 'none' }, error: null };
    return { data: { status: 'ok', count: albumSeen(w.ev).length, until }, error: null };
  }
  function albumFn(body) {
    window.__mockCalls.push(['album-photos', body]);
    const ok = x => ({ data: x, error: null });
    if (cfg().albumNet) return { data: null, error: { message: 'Failed to send a request to the Edge Function' } };
    const tk = body && body.token,
      b = body && body.before;
    if (typeof tk !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(tk))
      return { data: null, error: { message: 'Edge Function returned a non-2xx status code' } };
    const w = photoWho(tk, ALBUM_VIEW);
    if (!w) return ok({ status: 'unavailable' });
    if (!albumOpen(w.ev)) return ok({ status: 'none' });
    const L = albumSeen(w.ev).filter(p => !b || p.created_at < b.at || (p.created_at === b.at && p.id < b.id)),
      page = L.slice(0, 60),
      files = window.__mockFiles || {};
    if (!page.length) return ok({ status: 'ok', photos: [], more: false });
    const last = page[page.length - 1],
      more = L.length > 60;
    return ok({
      status: 'ok',
      photos: page.map(p => ({
        id: p.id,
        at: p.created_at,
        thumb: signedFor(p.thumb, files),
        url: signedFor(p.path, files)
      })),
      next: more ? { at: last.created_at, id: last.id } : null,
      more
    });
  }
  // Supabase Storage: uploads only into a slot photo_begin made in the last two hours (023's policy), never twice
  const storage = {
    from(bucket) {
      return {
        async upload(name, file, opts) {
          await sleep(cfg().uploadDelay || 0);
          window.__mockCalls.push(['upload', bucket, name, (opts && opts.contentType) || null]);
          const c = cfg();
          window.__mockUploadsFailed = window.__mockUploadsFailed || 0;
          if (c.uploadFail && window.__mockUploadsFailed < c.uploadFail) {
            window.__mockUploadsFailed++;
            return { data: null, error: { message: 'Failed to fetch' } };
          }
          const d = db(),
            now = Date.now(),
            slot =
              bucket === 'photos' &&
              (d.photos || []).some(
                p =>
                  (p.path === name || p.thumb === name) &&
                  p.state === 'pending' &&
                  now - Date.parse(p.created_at) < PHOTO_LIVE
              );
          if (!slot)
            return { data: null, error: { message: 'new row violates row-level security policy', statusCode: '403' } };
          d.photo_files = d.photo_files || {};
          if (name in d.photo_files)
            return { data: null, error: { message: 'The resource already exists', statusCode: '409' } };
          d.photo_files[name] = file && file.size !== undefined ? file.size : 0;
          (window.__mockFiles = window.__mockFiles || {})[name] = file;
          put(d);
          return { data: { path: name, fullPath: bucket + '/' + name }, error: null };
        },
        // 023's read policy: the couple's own photos (not deleted). A file uploaded in this page comes back as
        // itself; seeded photos get a small picture naming the file. mockcfg.signFail: the call fails.
        async createSignedUrls(names, expires) {
          window.__mockCalls.push(['createSignedUrls', bucket, names.length, expires]);
          if (cfg().signFail) return { data: null, error: { message: 'Failed to fetch' } };
          const d = db(),
            files = window.__mockFiles || {};
          return {
            data: names.map(name => {
              const p = (d.photos || []).find(x => (x.path === name || x.thumb === name) && x.state !== 'deleted');
              if (!p || (cfg().signMissing || []).includes(name))
                return { path: name, signedUrl: null, error: 'Object not found' };
              return { path: name, signedUrl: signedFor(name, files), error: null };
            }),
            error: null
          };
        }
      };
    }
  };
  // migration 021 (GP2a): the household asks for a person's link (Standard; the same link again if one exists)
  function personLink(args) {
    const d = db(),
      inv = (d.invites || []).find(i => i.token === args.p_token && !i.revoked),
      ev = inv && d.events.find(e => e.id === inv.event_id),
      res = x => ({ data: x, error: null });
    window.__mockCalls.push(['person_link', args]);
    if (!inv || !ev || ev.deleted_at) return res({ status: 'unavailable' });
    if (!has(ev, 'personLinks')) return res({ status: 'locked' });
    const m = args.p_member || null,
      x = args.p_extra || null;
    if (!m === !x) return { data: null, error: { message: 'one person: a member or a plus-one', code: '22023' } };
    const ls = (d.guest_links = d.guest_links || []);
    let l, nm;
    if (m) {
      if (!(inv.members || []).includes(m) || !(ev.data.guests || {})[m]) return res({ status: 'unknown' });
      l = ls.find(o => o.invite_id === inv.id && o.gid === m);
    } else {
      const e = ((inv.answer && inv.answer.extras) || []).find(o => skel(o.name) === skel(x));
      if (!e || !skel(e.name)) return res({ status: 'unknown' });
      nm = e.name;
      l = ls.find(o => o.invite_id === inv.id && o.extra_name && skel(o.extra_name) === skel(nm));
    }
    if (l) return res(l.revoked ? { status: 'off' } : { status: 'ok', token: l.token });
    if (ls.filter(o => o.invite_id === inv.id).length >= 40) return res({ status: 'full' });
    l = {
      id: 'gl' + Date.now() + ls.length,
      event_id: inv.event_id,
      invite_id: inv.id,
      token: newToken(),
      gid: m,
      extra_name: nm || null,
      revoked: false,
      created_at: new Date().toISOString()
    };
    ls.push(l);
    put(d);
    return res({ status: 'ok', token: l.token });
  }
  // E1b's Edge Function checkout (supabase/functions/_shared/pay.js) with 030's prices and checks. The bank is left
  // out: the "bank's page" is the planner's own ?pay= address, and the order's fate is mockcfg.pay: 'paid' (default),
  // 'failed', or a number of checks it stays 'created' first (mockcfg.payLate). mockcfg.payStart: a status to answer
  // instead of starting (e.g. 'bank', 'off'); mockcfg.payNet: the call fails. db.payment_orders keeps the orders;
  // paying grants by changing the event's plan or addons.
  const PRICE = { standard: 79, pro_event: 99, photos: 69, photos_extend: 19, design_pack: 19 };
  function checkoutFn(b) {
    window.__mockCalls.push(['checkout', b]);
    const res = x => ({ data: x, error: null });
    const c = cfg();
    if (c.payNet) return { data: null, error: { message: 'Failed to send a request to the Edge Function' } };
    const d = db();
    d.payment_orders = d.payment_orders || [];
    if (b && b.check) {
      const o = d.payment_orders.find(x => x.id === b.check);
      if (!o) return res({ status: 'not_found' });
      if (o.status === 'created') {
        o.checks = (o.checks || 0) + 1;
        if (o.checks > (c.payLate || 0)) {
          if (c.pay === 'failed') o.status = 'failed';
          else {
            o.status = 'paid';
            const ev = d.events.find(e => e.id === o.event_id);
            const a = (ev.addons = ev.addons || {});
            if (o.kind === 'standard') ev.plan = 'standard';
            else if (o.kind === 'pro_event') ev.plan = 'pro';
            else if (o.kind === 'photos') a.photos = true;
            else if (o.kind === 'photos_more') a.photosMore = (a.photosMore || 0) + o.qty;
            else if (o.kind === 'photos_extend') a.photosExtend = (a.photosExtend || 0) + 1;
            else if (o.kind === 'design_pack') a.packs = (a.packs || []).concat(o.item);
          }
        }
        put(d);
      }
      return res({ status: o.status });
    }
    if (c.payStart) return res({ status: c.payStart });
    const ev = (d.events || []).find(e => e.id === (b && b.event));
    if (!ev) return res({ status: 'not_found' });
    const f = featuresOf(ev);
    let amount = b.kind === 'photos_more' ? { 2000: 29, 4000: 49 }[b.qty] : PRICE[b.kind];
    if (!amount) return res({ status: 'unknown' });
    if (b.kind === 'standard' && f.plan !== 'free') return res({ status: 'already' });
    if (b.kind === 'pro_event') {
      if (f.plan === 'pro' || f.plan === 'business') return res({ status: 'already' });
      if (f.plan === 'standard') amount = 20;
    }
    if (b.kind === 'photos' && f.photos) return res({ status: 'already' });
    if (b.kind === 'design_pack' && f.plan === 'free') return res({ status: 'needs_standard' });
    const o = {
      id: crypto.randomUUID(),
      event_id: ev.id,
      kind: b.kind,
      qty: b.qty || null,
      item: b.item || null,
      amount,
      lang: b.lang,
      status: 'created'
    };
    d.payment_orders.push(o);
    put(d);
    return res({ status: 'ok', order: o.id, redirect: '/edit/' + ev.id + '?pay=' + o.id });
  }
  window.supabase = {
    createClient() {
      return {
        from: q,
        storage,
        functions: {
          async invoke(name, opts) {
            await sleep(cfg().rpcDelay || 0);
            if (name === 'album-photos') return albumFn(opts && opts.body);
            if (name === 'checkout') return checkoutFn(opts && opts.body);
            return { data: null, error: { message: 'Function not found' } };
          }
        },
        async rpc(fn, args) {
          await sleep(cfg().rpcDelay || 0);
          const evs = db().events;
          if (fn === 'rsvp_get' || fn === 'rsvp_answer') return rsvpRpc(fn, args);
          if (['photo_info', 'photo_begin', 'photo_done', 'photo_mine', 'photo_delete'].includes(fn))
            return photoRpc(fn, args);
          // migration 023: the couple delete photos (marked at once; the purge removes the files)
          if (fn === 'photos_remove') {
            window.__mockCalls.push([fn, args]);
            if (cfg().photoEditFail) return { data: null, error: { message: 'network' } };
            const d = db(),
              mine = new Set((d.events || []).map(e => e.id));
            let n = 0;
            for (const x of d.photos || [])
              if (args.p_ids.includes(x.id) && mine.has(x.event_id) && x.state !== 'deleted') {
                Object.assign(x, { state: 'deleted', deleted_at: new Date().toISOString() });
                n++;
              }
            put(d);
            return { data: n, error: null };
          }
          if (fn === 'album_info') return albumInfo(args);
          if (fn === 'page_look') return pageLook(args);
          if (fn === 'page_intro') return pageIntro(args);
          if (fn === 'person_link') return personLink(args);
          if (fn === 'look_set') return lookSet(args);
          // migration 021: a new link for the same person
          if (fn === 'rotate_person_link') {
            const d = db(),
              l = (d.guest_links || []).find(x => x.id === args.p_link);
            if (!l) return { data: null, error: { message: 'not found', code: '42501' } };
            l.token = newToken();
            put(d);
            window.__mockCalls.push([fn, args]);
            return { data: l.token, error: null };
          }
          // migration 017: the family page (only this link's names; 150 per link; duplicates skipped)
          if (fn === 'family_get' || fn === 'family_send' || fn === 'family_withdraw') return familyRpc(fn, args);
          // migration 019: "Made with Supra" by plan for any guest link (guest page, invitation, family link)
          if (fn === 'page_mark') {
            const d = db(),
              tk = args.p_token,
              live = id => evs.find(e => e.id === id && !e.deleted_at),
              inv = (d.invites || []).find(i => i.token === tk && !i.revoked),
              fam = (d.family_links || []).find(l => l.token === tk),
              gl = (d.guest_links || []).find(l => l.token === tk && !l.revoked),
              gi = gl && (d.invites || []).find(i => i.id === gl.invite_id && !i.revoked),
              ev =
                evs.find(e => e.slug === tk && !e.deleted_at) ||
                (inv && live(inv.event_id)) ||
                (fam && live(fam.event_id)) ||
                (gi && live(gi.event_id));
            if (cfg().markFail) return { data: null, error: { message: 'network' } };
            return { data: ev ? featuresOf(ev).mark : null, error: null };
          }
          // migration 017: a new link for the same family
          if (fn === 'rotate_family_link') {
            const d = db(),
              l = (d.family_links || []).find(x => x.id === args.p_link);
            if (!l) return { data: null, error: { message: 'not found', code: '42501' } };
            l.token = newToken();
            put(d);
            window.__mockCalls.push([fn, args]);
            return { data: l.token, error: null };
          }
          // migration 013: a restore point (the planner's copy or the saved plan)
          if (fn === 'add_restore_point') {
            const d = db(),
              ev = (d.events || []).find(e => e.id === args.p_event),
              data = args.p_data || (ev && ev.data);
            if (!ev) return { data: null, error: { message: 'not found', code: '42501' } };
            const v = {
              id: (d.event_versions || []).reduce((a, x) => Math.max(a, x.id), 0) + 1,
              event_id: ev.id,
              saved_at: new Date().toISOString(),
              reason: args.p_reason,
              guests: countGuests(data),
              tables: (data.tables || []).length,
              data
            };
            d.event_versions = [v].concat(d.event_versions || []);
            put(d);
            window.__mockCalls.push([fn, args.p_reason]);
            return { data: v.id, error: null };
          }
          // migration 012: the user's events (and their invitations) go, then the account
          if (fn === 'delete_my_account') {
            const d = db(),
              mine = new Set((d.events || []).filter(e => e.owner === user.id).map(e => e.id));
            d.events = (d.events || []).filter(e => !mine.has(e.id));
            d.invites = (d.invites || []).filter(i => !mine.has(i.event_id));
            put(d);
            window.__mockCalls.push([fn]);
            return { data: null, error: null };
          }
          if (fn === 'rotate_invite_link') {
            const d = db(),
              i = (d.invites || []).find(x => x.id === args.p_invite);
            if (!i) return { data: null, error: { message: 'not found', code: '42501' } };
            i.token = newToken();
            put(d);
            window.__mockCalls.push([fn, args]);
            return { data: i.token, error: null };
          }
          if (fn === 'clear_rsvp_contacts') {
            const d = db();
            let n = 0;
            (d.invites || []).forEach(i => {
              if (i.event_id === args.p_event && (i.phone || i.email)) {
                i.phone = null;
                i.email = null;
                n++;
              }
            });
            put(d);
            window.__mockCalls.push([fn, args]);
            return { data: n, error: null };
          }
          if (fn === 'public_plan') {
            const ev = evs.find(e => e.slug === args.p_slug && live(e));
            return { data: ev ? publicPlan(ev) : null, error: null };
          }
          if (fn === 'find_seat') {
            if (norm(args.p_query).replace(/ /g, '').length < 3)
              return { data: { status: 'short', matches: [] }, error: null };
            const ev = evs.find(e => e.slug === args.p_slug && live(e));
            if (!ev) return { data: { status: 'unavailable', matches: [] }, error: null };
            if (cfg().rateLimited)
              return { data: { status: 'rate_limited', matches: [], retry_after: cfg().rateLimited }, error: null };
            return { data: findSeat(ev, args.p_query, args.p_pin), error: null };
          }
          // owner functions (authorization itself is tested in SQL)
          const d = db(),
            ev = d.events.find(e => e.id === args.p_event),
            ok = () => {
              put(d);
              window.__mockCalls.push([fn, args]);
              return { data: shareState(ev), error: null };
            };
          // migration 009: trash and restore (owner only; share functions refuse trashed events)
          if (fn === 'trash_event' || fn === 'restore_event') {
            if (!ev || !!ev.deleted_at !== (fn === 'restore_event'))
              return { data: null, error: { message: 'not found', code: '42501' } };
            if (fn === 'trash_event')
              Object.assign(ev, {
                deleted_at: new Date().toISOString(),
                trash_share_status: ev.share_status,
                share_status: ev.share_status === 'published' ? 'draft' : ev.share_status,
                guest_page: false
              });
            else {
              // migration 029: a free wedding comes back only while no other free one (not a sample) is in use
              const sample = o => !!o.data?.event?.sample;
              if (
                planOf(ev) === 'free' &&
                !sample(ev) &&
                d.events.some(
                  o => o !== ev && o.owner === ev.owner && !o.deleted_at && !sample(o) && planOf(o) === 'free'
                )
              )
                return { data: null, error: { message: 'free event used', code: 'P0001' } };
              if (ev.share_status === 'draft' && ev.trash_share_status === 'published')
                Object.assign(ev, { share_status: 'published', guest_page: true });
              Object.assign(ev, { deleted_at: null, trash_share_status: null });
            }
            put(d);
            window.__mockCalls.push([fn, args]);
            return { data: ev.deleted_at, error: null };
          }
          if (
            [
              'publish_guest_page',
              'unpublish_guest_page',
              'revoke_guest_link',
              'rotate_guest_link',
              'apply_privacy_preset',
              'set_guest_privacy',
              'preview_public_plan',
              'preview_find_seat',
              'supra_share_state'
            ].includes(fn) &&
            !ev
          )
            return { data: null, error: { message: 'not found', code: '42501' } };
          if (fn === 'event_access') {
            if (!ev) return { data: null, error: { message: 'not found', code: '42501' } };
            const pl = planOf(ev);
            return {
              data: Object.assign(
                { plan: pl, guests: guestsOf(ev), features: featuresOf(ev) },
                pl === 'free' ? { limit: 40 } : {}
              ),
              error: null
            };
          }
          if (fn === 'publish_guest_page') {
            if (statusOf(ev) === 'revoked') return { data: null, error: { message: 'revoked: make a new link first' } };
            if (overFree(ev)) return { data: null, error: { message: 'event pass required', code: 'P0001' } };
            Object.assign(ev, {
              share_status: 'published',
              guest_page: true,
              share_expires_at: args.p_expires || null
            });
            return ok();
          }
          if (fn === 'unpublish_guest_page') {
            if (ev.share_status !== 'revoked') Object.assign(ev, { share_status: 'draft', guest_page: false });
            return ok();
          }
          if (fn === 'revoke_guest_link') {
            Object.assign(ev, { share_status: 'revoked', guest_page: false, share_expires_at: null });
            return ok();
          }
          if (fn === 'rotate_guest_link') {
            ev.slug = newToken();
            if (ev.share_status === 'revoked') Object.assign(ev, { share_status: 'draft', guest_page: false });
            return ok();
          }
          if (fn === 'apply_privacy_preset') {
            const k = args.p_preset;
            if (k === 'strict') {
              if (!ev.lookup_pin_hash && !(args.p_pin && args.p_pin.trim().length >= 4))
                return { data: null, error: { message: 'strict needs an invitation code' } };
              Object.assign(ev, { lookup_mode: 'exact', show_tablemates: false, show_layout: false });
              if (args.p_pin) ev.lookup_pin_hash = args.p_pin.trim();
            } else if (k === 'balanced')
              Object.assign(ev, { lookup_mode: 'exact', show_tablemates: false, show_layout: false });
            else if (k === 'open')
              Object.assign(ev, { lookup_mode: 'prefix', show_tablemates: true, show_layout: true });
            return ok();
          }
          if (fn === 'set_guest_privacy') {
            Object.assign(ev, {
              lookup_mode: args.p_mode,
              show_tablemates: args.p_mates ?? ev.show_tablemates,
              show_layout: args.p_layout ?? ev.show_layout
            });
            return ok();
          }
          if (fn === 'supra_share_state') return { data: shareState(ev), error: null };
          if (fn === 'preview_public_plan') return { data: publicPlan(ev), error: null };
          if (fn === 'preview_find_seat') {
            if (norm(args.p_query).replace(/ /g, '').length < 3)
              return { data: { status: 'short', matches: [] }, error: null };
            const r = findSeat(Object.assign({}, ev, { lookup_pin_hash: null }), args.p_query);
            return { data: r, error: null };
          }
          if (fn === 'set_guest_lookup') {
            const d = db();
            const ev = d.events.find(e => e.id === args.p_event);
            Object.assign(ev, { lookup_mode: args.p_mode, show_tablemates: args.p_mates ?? ev.show_tablemates });
            if (args.p_pin !== null && args.p_pin !== undefined)
              ev.lookup_pin_hash = args.p_pin === '' ? null : args.p_pin.trim();
            put(d);
            return {
              data: { mode: ev.lookup_mode, pin: !!ev.lookup_pin_hash, mates: ev.show_tablemates },
              error: null
            };
          }
          return { data: null, error: { message: 'unknown rpc' } };
        },
        auth: {
          async getSession() {
            const c = cfg();
            if (c.session === 'hang') return new Promise(() => {});
            await sleep(c.sessionDelay || 0);
            if (c.session === 'reject') throw new Error('network down');
            const s = storedSession();
            if (s && c.session === 'expired')
              return { data: { session: null }, error: { message: 'Refresh token expired' } };
            return { data: { session: s }, error: null };
          },
          onAuthStateChange(fn) {
            listeners.add(fn);
            const c = cfg();
            setTimeout(
              () => {
                if (c.session === 'hang' || c.session === 'reject') return;
                const s = storedSession();
                fn('INITIAL_SESSION', s && c.session !== 'expired' ? s : null);
              },
              (c.sessionDelay || 0) + (c.initialEventDelay || 0)
            );
            return {
              data: {
                subscription: {
                  unsubscribe() {
                    listeners.delete(fn);
                  }
                }
              }
            };
          },
          async signInWithPassword({ email, password }) {
            const c = cfg();
            await sleep(c.signinDelay || 0);
            if (c.signin === 'net') throw new Error('Failed to fetch');
            if (c.signin === 'bad' || password !== 'secret1')
              return { data: { session: null }, error: { message: 'Invalid login credentials' } };
            localStorage.setItem('mocksess', '1');
            const s = mkSession(false);
            setTimeout(() => emit('SIGNED_IN', s), 0);
            return { data: { session: s }, error: null };
          },
          async signUp() {
            return { data: { session: null }, error: null };
          },
          async resetPasswordForEmail() {
            return { error: { message: 'email rate limit exceeded' } };
          },
          async updateUser(u) {
            window.__mockCalls.push(['updateUser', Object.keys(u || {})]);
            return { error: null };
          },
          async signInWithOtp() {
            return { error: null };
          },
          async signOut(o) {
            window.__mockCalls.push(['signOut', (o && o.scope) || 'local']);
            localStorage.setItem('mocklastsignout', (o && o.scope) || 'local'); // survives the reload after signing out
            localStorage.removeItem('mocksess');
            emit('SIGNED_OUT', null);
            return {};
          }
        }
      };
    }
  };
})();
