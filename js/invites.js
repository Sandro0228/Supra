import { $, L10N, appState, esc, guestsOnly, isHost, skel, t, tn } from './core.js';
import { commit, mkGuest, toast } from './state.js';
import { det, dhead, focusKeyOf, logSafe, radios, renderLeft, renderRight } from './panels.js';
import { renderPlan } from './actions.js';
import { fmtDate } from './guest.js';
import { fmtWhen } from './rsvp.js';
import { feat, lockBox, needsPass, paywall } from './access.js';
import { cardClick, cardInput, cardOf, cardPanel, cardWords } from './cards.js';
import { playIntro } from './intro.js';
import { coupleDecidesFor, formParts, partCounts, partsTable } from './timetable.js';
/* Invitations tab (RSVP M3): households, contacts, sending links, answers, recent changes and RSVP settings.
   Invitations live in their own table (public.invites, migration 008), not in the plan, so they are saved
   right away and are not part of undo. Part of the planner (app.html); see js/README.md. */
let INV = {
  list: null,
  log: [],
  busy: false,
  err: '',
  q: '',
  filter: 'all',
  form: null,
  formErr: '',
  picker: '',
  confirm: null,
  plan: null
};
const INV_GROUP_MAX = 12; // a guest group bigger than this is not a household: one invitation per person

/* ---------- event columns saved with the plan (starts_at, venue, RSVP settings) ---------- */
// Tbilisi is UTC+4 all year (no daylight saving), so local wedding times convert without a time-zone library.
const tbIso = (date, time) => (date && time ? new Date(`${date}T${time}:00+04:00`).toISOString() : null);
const okMapUrl = u => !u || (/^https:\/\/\S+$/.test(u) && u.length <= 500);
function rsvpOf(e) {
  const r = e.rsvp || {};
  return {
    open: r.open !== false,
    deadline: ['custom', 'none'].includes(r.deadline) ? r.deadline : 'auto',
    deadlineAt: r.deadlineAt || '',
    msg: r.msg || {}
  };
}
function eventCols() {
  const e = appState.S.event,
    r = rsvpOf(e);
  return {
    starts_at: tbIso(e.date, e.time),
    venue_name: (e.venue || '').trim().slice(0, 200) || null,
    venue_map_url: okMapUrl(e.mapUrl) && e.mapUrl ? e.mapUrl : null,
    rsvp_open: r.open,
    rsvp_deadline: r.deadline === 'custom' && r.deadlineAt ? new Date(r.deadlineAt + ':00+04:00').toISOString() : null,
    rsvp_no_deadline: r.deadline === 'none'
  };
}
function invDeadline() {
  const c = eventCols();
  if (c.rsvp_no_deadline) return null;
  return c.rsvp_deadline || (c.starts_at ? new Date(new Date(c.starts_at).getTime() - 864e5).toISOString() : null);
}

/* ---------- loading and saving ---------- */
async function invLoad() {
  if (!appState.SB || !appState.ROW || INV.busy) return;
  INV.busy = true;
  INV.err = '';
  try {
    const [a, b] = await Promise.all([
      appState.SB.from('invites').select('*').eq('event_id', appState.ROW.id).order('created_at'),
      appState.SB.from('invite_log')
        .select('*')
        .eq('event_id', appState.ROW.id)
        .order('at', { ascending: false })
        .limit(30)
    ]);
    if (a.error) throw a.error;
    if (b.error) throw b.error;
    INV.list = a.data || [];
    INV.log = b.data || [];
    await plLoad();
    await lkLoad();
  } catch (e) {
    logSafe('invites', e);
    INV.err = t('invLoadErr');
  }
  INV.busy = false;
  INV_AT = Date.now();
  invRender();
}
function invRender(focus) {
  if (appState.panel !== 'invites' || appState.sel.kind) return;
  const fk = focus || focusKeyOf(document.activeElement);
  renderLeft();
  const el = fk && document.querySelector(fk);
  if (el && el !== document.activeElement) el.focus({ preventScroll: true });
}
const invById = id => (INV.list || []).find(i => i.id === id);
/* GP2c: person links (migration 021) of this wedding, for the invitation form and the guest card. */
async function plLoad() {
  const { data, error } = await appState.SB.from('guest_links').select('*').eq('event_id', appState.ROW.id);
  if (error) logSafe('guest_links', error);
  INV.links = error ? [] : data || [];
}
/* GP3c: colours guests chose on their own page (guest_looks, migration 022) that the plan doesn't have yet. */
async function lkLoad() {
  const { data, error } = await appState.SB.from('guest_looks').select('*').eq('event_id', appState.ROW.id);
  if (error) logSafe('guest_looks', error);
  INV.looks = error ? [] : (data || []).filter(x => !x.applied_at);
}
const LOOK_KEYS = ['hairColor', 'beardColor', 'outfitColor'];
// One undoable step for every new choice; the drawing is then the guest's (look.guest) and never restyled (look.hand)
function lookApply() {
  if (appState.MODE !== 'edit' || appState.readOnly) return;
  const fresh = (INV.looks || []).filter(x => {
    const g = appState.S.guests[x.gid];
    return g && !isHost(g) && x.look && LOOK_KEYS.some(k => x.look[k]);
  });
  INV.looks = [];
  if (!fresh.length) return;
  commit(
    () =>
      fresh.forEach(x => {
        const g = appState.S.guests[x.gid],
          L = Object.fromEntries(LOOK_KEYS.filter(k => x.look[k]).map(k => [k, x.look[k]]));
        if (['gown', 'tuxedo'].includes(g.look.outfit)) delete L.outfitColor;
        if (g.look.beard === 'none' && L.hairColor) L.beardColor = L.hairColor;
        Object.assign(g.look, L, { hand: true, guest: true });
      }),
    { allowOver: true }
  );
  toast(tn('lookApplied', fresh.length));
  const at = new Date().toISOString();
  fresh.forEach(async x => {
    // a guest who changed their colours again meanwhile keeps the newer choice for next time
    const { error } = await appState.SB.from('guest_looks')
      .update({ applied_at: at })
      .eq('id', x.id)
      .eq('updated_at', x.updated_at);
    if (error) logSafe('lookapply', error);
  });
}
const plOf = (inv, p) =>
  (INV.links || []).find(
    l => l.invite_id === inv.id && (p.gid ? l.gid === p.gid : l.extra_name && skel(l.extra_name) === skel(p.name))
  );
// The people of one invitation who can have their own link: its members, then the plus-ones it named
function plPeople(inv) {
  return [
    ...(inv.members || [])
      .filter(id => appState.S.guests[id])
      .map(id => ({ key: 'm:' + id, gid: id, name: appState.S.guests[id].name })),
    ...(inv.answer?.extras || []).map((x, i) => ({ key: 'x:' + i, name: x.name }))
  ];
}
// A guest's own link (a member's, or a plus-one's the planner added: rsvpExtra), when it is on
function plOfGuest(gid) {
  const x = appState.S.rsvpExtra && appState.S.rsvpExtra[gid];
  return (INV.links || []).find(
    l =>
      !l.revoked && (x ? l.invite_id === x.inv && l.extra_name && skel(l.extra_name) === skel(x.name) : l.gid === gid)
  );
}
function plSection(inv) {
  if (!feat('personLinks')) return lockBox('people');
  const ps = plPeople(inv);
  if (!ps.length) return '';
  const b = (k, id, label, cls = '') =>
    `<button type="button" class="btn sm ${cls}" data-inv="${k}" data-id="${esc(id)}">${label}</button>`;
  return `<section class="invown" aria-labelledby="ipl-h"><h4 id="ipl-h">${t('plinksH')}</h4><p class="small muted">${t('plinksHint')}</p>
    <ul>${ps
      .map(p => {
        const l = plOf(inv, p);
        return `<li><span class="plname">${esc(p.name)}${l ? ` <span class="pill${l.revoked ? ' invno' : ' invok'}">${t(l.revoked ? 'plinkOff' : 'plinkOn')}</span>` : ''}</span><div class="row">${
          !l
            ? b('pl-make', p.key, t('plinkMake'))
            : `${l.revoked ? '' : b('pl-copy', l.id, t('plinkCopy'))}${b(l.revoked ? 'pl-on' : 'pl-off', l.id, t(l.revoked ? 'plinkTurnOn' : 'plinkTurnOff'))}${l.revoked ? '' : b('pl-rot', l.id, t('plinkNew'))}`
        }</div>${
          l && INV.confirm === 'pl-rot' && INV.plId === l.id
            ? `<div class="confirm" role="group" aria-label="${esc(t('plinkNewQ', { name: p.name }))}"><span>${esc(t('plinkNewQ', { name: p.name }))}</span><div class="row">${b('pl-rot-yes', l.id, t('invRotateYes'), 'primary')}${b('nope', '', t('keepIt'))}</div></div>`
            : ''
        }</li>`;
      })
      .join('')}</ul></section>`;
}
function invPut(row) {
  const L = INV.list || (INV.list = []),
    k = L.findIndex(i => i.id === row.id);
  if (k < 0) L.push(row);
  else L[k] = row;
}

/* Removing guests from the plan also takes them out of their invitations. An invitation left with nobody that
   hasn't been answered is deleted (its link then says "unavailable"); an answered one keeps its other members, and
   the server cleans the answer for the new member list (lenient mode, as when the couple edits a household).
   Undo brings the guests back to the plan but not onto the invitation: "Make invitations" can invite them again. */
const invHolding = ids => {
  const set = new Set(ids);
  return (INV.list || []).filter(i => (i.members || []).some(m => set.has(m)));
};
async function invDropGuests(ids) {
  const set = new Set(ids),
    hit = invHolding(ids);
  if (!hit.length || !appState.SB) return;
  for (const i of hit) {
    const members = (i.members || []).filter(m => !set.has(m));
    const res =
      !members.length && !i.answer
        ? await appState.SB.from('invites').delete().eq('id', i.id)
        : await appState.SB.from('invites').update({ members }).eq('id', i.id).select().single();
    if (res.error) {
      logSafe('invdrop', res.error);
      toast(t('invSaveErr'));
      continue;
    }
    if (members.length || i.answer) invPut(res.data);
    else INV.list = INV.list.filter(x => x.id !== i.id);
  }
  if (appState.panel === 'invites') invRender();
}

/* ---------- message and send links ---------- */
const invLink = i => `${location.origin}/r/${i.token}`;
function invMessage(i) {
  const e = appState.S.event,
    lang = i.lang === 'en' ? 'en' : 'ka',
    own = (rsvpOf(e).msg[lang] || '').trim();
  const tpl = own || (L10N[lang] || L10N.en).invMsgDefault,
    when = e.date ? (e.time ? fmtWhenIn(tbIso(e.date, e.time), lang) : fmtDateIn(e.date, lang)) : '';
  return tpl
    .split('{name}')
    .join(i.name || '')
    .split('{event}')
    .join(e.name || '')
    .split('{date}')
    .join(when)
    .split('{link}')
    .join(invLink(i));
}
// Dates in the invitation's own language, whatever language the couple is using.
function withLang(lang, fn) {
  const keep = appState.LANG;
  appState.LANG = lang;
  try {
    return fn();
  } finally {
    appState.LANG = keep;
  }
}
const fmtDateIn = (d, lang) => withLang(lang, () => fmtDate(d)),
  fmtWhenIn = (iso, lang) => withLang(lang, () => fmtWhen(iso));
// Georgian mobile numbers are 9 digits starting with 5; links need the country code.
function phoneDigits(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (d.startsWith('00')) d = '+' + d.slice(2);
  if (d.startsWith('+')) return d.slice(1).replace(/\D/g, '');
  if (/^5\d{8}$/.test(d)) return '995' + d;
  return d.replace(/\D/g, '');
}
function sendHref(i, via) {
  const m = encodeURIComponent(invMessage(i)),
    ph = phoneDigits(i.phone);
  if (via === 'wa') return `https://wa.me/${ph}?text=${m}`;
  if (via === 'viber') return `viber://forward?text=${m}`;
  if (via === 'sms') return `sms:${ph ? '+' + ph : ''}?&body=${m}`;
  return `mailto:${encodeURIComponent(i.email || '')}?subject=${encodeURIComponent((L10N[i.lang === 'en' ? 'en' : 'ka'] || L10N.en).invMailSubject.split('{event}').join(appState.S.event.name || ''))}&body=${m}`;
}
async function invMarkSent(id, via) {
  const i = invById(id);
  if (!i) return;
  const sent = [...(i.sent || []), { via, at: new Date().toISOString() }].slice(-10);
  i.sent = sent;
  invRender();
  const { data, error } = await appState.SB.from('invites').update({ sent }).eq('id', id).select().single();
  if (error) {
    logSafe('invsent', error);
    return;
  }
  invPut(data);
}

/* ---------- invitations from guest groups ---------- */
function invUncovered() {
  const has = new Set((INV.list || []).filter(i => !i.revoked).flatMap(i => i.members || []));
  return guestsOnly().filter(g => !g.anon && g.name && !has.has(g.id)); // the couple needs no invitation (H1)
}
/* G5: guests the quick list linked as one household (same `hh`: a couple, or a guest and their partner) share one
   invitation, named after them. A group that has households in it was typed household by household, so its other
   guests get one invitation each; groups without households work as before (one invitation per group). */
const surname = n => (n.split(/\s+/).length > 1 ? n.split(/\s+/).slice(1).join(' ') : '');
function hhName(gs) {
  const [a, b] = gs.map(g => g.name.trim());
  if (gs.length > 2 || b.startsWith(a + ' —')) return t('invHhPlus', { name: a, n: gs.length - 1 });
  const sa = surname(a);
  // "Giorgi Kapanadze" + "Ana Kapanadze" → "Giorgi & Ana Kapanadze"
  return sa && sa === surname(b)
    ? t('invHhTwo', { a: a.slice(0, a.length - sa.length).trim(), b })
    : t('invHhTwo', { a, b });
}
function invGroupPlan() {
  const by = new Map(),
    homes = new Map(),
    out = [];
  const left = invUncovered();
  left.forEach(g => g.hh && (homes.get(g.hh) || homes.set(g.hh, []).get(g.hh)).push(g));
  homes.forEach((gs, k) => gs.length < 2 && homes.delete(k)); // a partner already invited: the other on their own
  const withHomes = new Set(
    [...homes.values()]
      .flat()
      .map(g => (g.group || '').trim())
      .filter(Boolean)
  );
  homes.forEach(gs => out.push({ name: hhName(gs), members: gs.map(g => g.id) }));
  left.forEach(g => {
    if (g.hh && homes.has(g.hh)) return;
    const k = (g.group || '').trim();
    if (withHomes.has(k)) {
      out.push({ name: g.name, members: [g.id] });
      return;
    }
    if (!k) {
      out.push({ name: g.name, members: [g.id] });
      return;
    }
    (by.get(k) || by.set(k, []).get(k)).push(g);
  });
  by.forEach((gs, k) => {
    if (gs.length <= INV_GROUP_MAX) out.push({ name: k, members: gs.map(g => g.id) });
    else gs.forEach(g => out.push({ name: g.name, members: [g.id] }));
  });
  return out.sort((a, b) => b.members.length - a.members.length || a.name.localeCompare(b.name));
}
async function invCreate(rows) {
  const lang = appState.S.event.lang === 'en' ? 'en' : 'ka';
  const { data, error } = await appState.SB.from('invites')
    .insert(rows.map(r => ({ event_id: appState.ROW.id, lang, ...r })))
    .select();
  if (error) {
    logSafe('invcreate', error);
    if (needsPass(error)) paywall('invite');
    else toast(t('invSaveErr'));
    return false;
  }
  (data || []).forEach(invPut);
  return true;
}

/* ---------- the panel ---------- */
const invMembers = i => (i.members || []).map(id => appState.S.guests[id]?.name).filter(Boolean);
function invTotals() {
  const L = (INV.list || []).filter(i => !i.revoked);
  return {
    coming: L.filter(i => i.state === 'coming').length,
    declined: L.filter(i => i.state === 'declined').length,
    pending: L.filter(i => i.state === 'pending').length,
    people: L.reduce((a, i) => a + (i.coming_count || 0), 0),
    invited: L.length
  };
}
// "2 hours ago", spelled out here because some browsers ship without Georgian relative-time data.
function invAgo(at) {
  const s = Math.max(0, (Date.now() - new Date(at).getTime()) / 1000);
  return s < 60
    ? t('agoNow')
    : s < 3600
      ? tn('agoMin', Math.round(s / 60))
      : s < 86400
        ? tn('agoHour', Math.round(s / 3600))
        : tn('agoDay', Math.round(s / 86400));
}
function invStatus(i) {
  if (i.revoked) return `<span class="pill">${t('invLinkOffShort')}</span>`;
  return i.state === 'coming'
    ? `<span class="pill invok">${esc(tn('invComingN', i.coming_count || 0))}</span>`
    : i.state === 'declined'
      ? `<span class="pill invno">${t('invSt_declined')}</span>`
      : `<span class="pill">${t('invSt_pending')}</span>`;
}
function invRow(i) {
  const names = invMembers(i),
    a = i.answer || {},
    last = (i.sent || []).slice(-1)[0],
    ex = (a.extras || []).map(x => x.name);
  const send = (via, label) =>
    `<a class="btn sm" href="${esc(sendHref(i, via))}" target="_blank" rel="noopener noreferrer" data-send="${via}" data-id="${i.id}">${label}<span class="sr"> · ${esc(i.name)}</span></a>`;
  return `<li class="invrow${i.revoked ? ' off' : ''}" data-inv-row="${i.id}">
    <div class="invtop"><b class="invname">${esc(i.name || names.join(', ') || t('invNoName'))}</b>${invStatus(i)}</div>
    <p class="small muted invwho">${esc(names.join(', '))}${ex.length ? ` <span class="invplus">+ ${esc(ex.join(', '))}</span>` : ''}${i.extra_allowed && !ex.length ? ` <span>(${esc(tn('invPlusN', i.extra_allowed))})</span>` : ''}</p>
    ${a.message ? `<p class="small invmsg"><q>${esc(a.message)}</q></p>` : ''}${a.allergies ? `<p class="small"><b>${t('allergies')}:</b> ${esc(a.allergies)}</p>` : ''}
    <p class="small muted">${last ? esc(t('invSentVia', { via: t('via_' + last.via), date: invAgo(last.at) })) : t('invNotSent')}</p>
    ${i.revoked ? '' : `<div class="row invsend">${send('wa', 'WhatsApp')}${send('viber', 'Viber')}${send('sms', t('invSms'))}${send('mail', t('invEmail'))}<button type="button" class="btn sm" data-inv="copy" data-id="${i.id}">${t('invCopy')}<span class="sr"> · ${esc(i.name)}</span></button></div>`}
    <button type="button" class="linkbtn" data-inv="edit" data-id="${i.id}">${t('invEditBtn')}<span class="sr"> · ${esc(i.name)}</span></button>
  </li>`;
}
function invForm() {
  const f = INV.form,
    q = skel(INV.picker),
    own = new Set(f.members);
  const other = new Map();
  (INV.list || []).forEach(i => {
    if (i.id !== f.id && !i.revoked) (i.members || []).forEach(m => other.set(m, i.name));
  });
  const gs = guestsOnly()
    .filter(g => !g.anon && g.name)
    .sort((a, b) => own.has(b.id) - own.has(a.id) || a.name.localeCompare(b.name));
  const shown = gs
    .filter(g => own.has(g.id) || !q || skel(g.name).includes(q) || skel(g.group).includes(q))
    .slice(0, 80);
  const btn = (k, label, cls = '') => `<button type="button" class="btn sm ${cls}" data-inv="${k}">${label}</button>`;
  const conf = (k, text, yes, cls) =>
    INV.confirm === k
      ? `<div class="confirm ${cls === 'danger' ? 'danger' : ''}" role="group" aria-label="${esc(text)}"><span>${text}</span><div class="row">${btn(k + '-yes', yes, cls)}${btn('nope', t('keepIt'))}</div></div>`
      : '';
  return `<section class="invform" aria-labelledby="if-h"><h3 id="if-h">${f.id ? t('invEdit') : t('invNew')}</h3>
    <label class="field"><span class="lbl">${t('invName')}</span><input id="if-name" class="inp" maxlength="120" value="${esc(f.name)}" placeholder="${esc(t('invNamePh'))}"></label>
    <fieldset class="field"><legend class="lbl">${t('invMembers')}</legend>
      <input id="if-q" type="search" class="inp" value="${esc(INV.picker)}" placeholder="${esc(t('findPh'))}" aria-label="${esc(t('invFindGuest'))}">
      <div class="invpick" id="if-pick">${shown.map(g => `<label class="check"><input type="checkbox" data-invm="${g.id}"${own.has(g.id) ? ' checked' : ''}> <span>${esc(g.name)}${other.has(g.id) ? ` <small class="muted">· ${esc(t('invAlsoIn', { name: other.get(g.id) }))}</small>` : ''}</span></label>`).join('') || `<p class="small muted">${t('invNoGuests')}</p>`}</div>
      <p class="small muted" id="if-n">${esc(tn('invNSelected', f.members.length))}</p></fieldset>
    <label class="field"><span class="lbl">${t('invExtra')}</span><select id="if-extra">${[0, 1, 2, 3, 4, 5].map(n => `<option value="${n}"${f.extra === n ? ' selected' : ''}>${n}</option>`).join('')}</select><span class="small muted">${t('invExtraHint')}</span></label>
    ${formParts(f)}
    <div class="row2"><label class="field"><span class="lbl">${t('invPhone')}</span><input id="if-phone" class="inp" type="tel" inputmode="tel" autocomplete="off" maxlength="32" value="${esc(f.phone)}" placeholder="5XX XX XX XX"></label>
      <label class="field"><span class="lbl">${t('invEmailLbl')}</span><input id="if-email" class="inp" type="email" autocomplete="off" maxlength="254" value="${esc(f.email)}"></label></div>
    <label class="field"><span class="lbl">${t('invLang')}</span><select id="if-lang"><option value="ka"${f.lang === 'ka' ? ' selected' : ''}>ქართული</option><option value="en"${f.lang === 'en' ? ' selected' : ''}>English</option></select></label>
    <p class="small muted">${t('invContactsHint')}</p>
    <p class="err" id="if-err" role="alert">${esc(INV.formErr)}</p>
    <div class="row">${btn('save', t('invSave'), 'primary')}${btn('cancel', t('cancel'))}</div>
    ${f.id && invById(f.id) ? plSection(invById(f.id)) : ''}
    ${
      f.id
        ? `<div class="row invmore">${btn('rotate', t('invNewLink'))}${btn(f.revoked ? 'unrevoke' : 'revoke', f.revoked ? t('invLinkOn') : t('invLinkOff'))}${btn('del', t('invDelete'), 'danger')}</div>
      ${conf('rotate', t('invRotateQ'), t('invRotateYes'), 'primary')}${conf('revoke', t('invRevokeQ'), t('invRevokeYes'), 'danger')}${conf('del', t('invDeleteQ'), t('invDeleteYes'), 'danger')}`
        : ''
    }
  </section>`;
}
function invPanel() {
  const L = INV.list,
    tt = invTotals(),
    e = appState.S.event,
    r = rsvpOf(e);
  let h = dhead(t('tabInvites'), L && feat('replies') ? esc(tn('invPeopleComing', tt.people)) : '');
  if (appState.cardOpen) return h + cardPanel();
  if (INV.err)
    h += `<div class="confirm danger" role="alert"><span>${esc(INV.err)}</span><div class="row"><button type="button" class="btn sm" data-inv="reload">${t('invRetry')}</button></div></div>`;
  if (!L) return h + (INV.err ? '' : `<p class="muted" role="status">${t('invLoading')}</p>`);
  const replies = feat('replies');
  if (replies && (!e.date || !e.time))
    h += `<p class="notice small">${t('invNeedTime')} <button type="button" class="linkbtn" data-panel="event">${t('invOpenEvent')}</button></p>`;
  if (replies && !r.open) h += `<p class="notice small">${t('invClosedNote')}</p>`;
  // P2: without Standard the invitations show the day and take no replies, so the counts become the lock
  if (!replies) h += lockBox('replies');
  else {
    h += `<div class="invstats">${[
      ['coming', tt.coming],
      ['declined', tt.declined],
      ['pending', tt.pending]
    ]
      .map(([k, n]) => `<div class="invstat st-${k}"><b>${n}</b><span>${esc(t('invSt_' + k))}</span></div>`)
      .join('')}</div>`;
    h += partCounts();
  }
  if (INV.form) return h + invForm();
  const plan = INV.plan;
  if (plan)
    h += `<section class="confirm" aria-labelledby="ip-h"><h3 id="ip-h">${esc(tn('invPlanTitle', plan.length))}</h3>
      <ul class="small invplan">${plan
        .slice(0, 40)
        .map(p => `<li><b>${esc(p.name)}</b> · ${esc(tn('nGuests', p.members.length))}</li>`)
        .join('')}${plan.length > 40 ? `<li>…</li>` : ''}</ul>
      <p class="small muted">${t('invPlanHint', { n: INV_GROUP_MAX })}</p>
      <div class="row"><button type="button" class="btn sm primary" data-inv="groups-yes">${esc(tn('invPlanYes', plan.length))}</button><button type="button" class="btn sm" data-inv="nope">${t('keepIt')}</button></div></section>`;
  else {
    const n = invGroupPlan().length;
    h += `<div class="row">${n ? `<button type="button" class="btn primary" data-inv="groups">${esc(tn('invFromGroups', n))}</button>` : ''}<button type="button" class="btn" data-inv="new">${t('invNewBtn')}</button></div>
      ${n ? '' : `<p class="small muted">${guestsOnly().length ? t('invAllCovered') : t('invNoGuestsYet')}</p>`}`;
  }
  h += `<div class="row"><button type="button" class="btn" data-card="open">${t('cardOpen')}</button></div>`;
  // X2 the animated invitation (Pro): guests see it once on each phone when they open their invitation (migration
  // 028); the couple can turn it off and play it here. Below Pro it is shown with its plan and price
  h += feat('animated')
    ? `<div class="field introfield"><label class="check"><input type="checkbox" id="rs-intro"${e.introOff ? '' : ' checked'} aria-describedby="rs-intro-hint"> ${t('introOn')}</label>
    <p class="small muted" id="rs-intro-hint">${t('introHint')}</p>
    <div class="row"><button type="button" class="btn sm" data-inv="intro-play">${t('introPlay')}</button></div></div>`
    : lockBox('intro', 'pro');
  // GP1: each invitation page shows where its guests sit, once the couple say so (migration 020); on every plan
  h += `<div class="field"><label class="check"><input type="checkbox" id="rs-seats"${e.seatsReady ? ' checked' : ''}> ${t('invSeatsReady')}</label>
    <p class="small muted">${t('invSeatsHint')}</p></div>`;
  // GP3c: guests choose their own colours through their link (Standard); the couple can turn it off
  h += feat('looks')
    ? `<div class="field"><label class="check"><input type="checkbox" id="rs-looks"${e.looksOff ? '' : ' checked'}> ${t('invLooksOn')}</label>
    <p class="small muted">${t('invLooksHint')}</p></div>`
    : lockBox('looks');
  if (L.length) {
    const q = skel(INV.q),
      list = L.filter(
        i =>
          (INV.filter === 'all' || (INV.filter === 'off' ? i.revoked : !i.revoked && i.state === INV.filter)) &&
          (!q || skel(i.name).includes(q) || invMembers(i).some(n => skel(n).includes(q)))
      );
    h += `<input id="inv-q" type="search" class="inp" value="${esc(INV.q)}" placeholder="${esc(t('invSearchPh'))}" aria-label="${esc(t('invSearch'))}">
      ${radios(
        t('invFilter'),
        ['all', 'pending', 'coming', 'declined'].map(k => ({
          attr: `data-invf="${k}"`,
          on: INV.filter === k,
          html: esc(t(k === 'all' ? 'invAll' : 'invSt_' + k))
        }))
      )}
      <ul class="invlist" aria-label="${esc(t('tabInvites'))}">${list.map(invRow).join('') || `<li class="small muted">${t('invNoneMatch')}</li>`}</ul>`;
  }
  h += partsTable();
  const name = id => invById(id)?.name || '';
  h += det(
    'invlog',
    t('invRecent'),
    INV.log.length
      ? `<ul class="invlog">${INV.log.map(l => `<li><b>${esc(name(l.invite_id))}</b> → ${esc(l.state_after === 'coming' ? tn('invComingN', l.coming_after) : t('invSt_' + l.state_after))}${l.by === 'couple' ? ` <small class="muted">(${t('invByYou')})</small>` : ''}<span class="muted small">${esc(invAgo(l.at))}</span></li>`).join('')}</ul>`
      : `<p class="small muted">${t('invNoChanges')}</p>`
  );
  const dl = invDeadline();
  h += det(
    'invset',
    t('invSettings'),
    `${
      replies
        ? `
    <label class="check"><input type="checkbox" id="rs-open"${r.open ? ' checked' : ''}> ${t('invOpenLbl')}</label>
    <fieldset class="field"><legend class="lbl">${t('invDeadline')}</legend>
      <label class="check"><input type="radio" name="rs-dl" value="auto"${r.deadline === 'auto' ? ' checked' : ''}> ${t('invDlAuto')}</label>
      <label class="check"><input type="radio" name="rs-dl" value="custom"${r.deadline === 'custom' ? ' checked' : ''}> ${t('invDlCustom')}</label>
      ${r.deadline === 'custom' ? `<input id="rs-at" class="inp" type="datetime-local" value="${esc(r.deadlineAt)}" aria-label="${esc(t('invDlCustom'))}">` : ''}
      <label class="check"><input type="radio" name="rs-dl" value="none"${r.deadline === 'none' ? ' checked' : ''}> ${t('invDlNone')}</label>
      <span class="small muted">${dl ? esc(t('invDlWhen', { when: fmtWhen(dl) })) : r.deadline === 'none' ? t('invDlNoneHint') : t('invDlNoStart')}</span></fieldset>`
        : ''
    }
    <div class="field"><span class="lbl">${t('invMsgTitle')}</span><p class="small muted">${t('invMsgHint')}</p>
      ${['ka', 'en'].map(l => `<label class="field"><span class="small">${l === 'ka' ? 'ქართული' : 'English'}</span><textarea id="rs-msg-${l}" class="inp" rows="3" placeholder="${esc((L10N[l] || L10N.en).invMsgDefault)}">${esc(r.msg[l] || '')}</textarea></label>`).join('')}</div>
    <div class="field"><span class="lbl">${t('invPrivacy')}</span><p class="small muted">${t('invPrivacyHint')}</p>
      ${
        INV.confirm === 'clear'
          ? `<div class="confirm danger" role="group" aria-label="${esc(t('invClearQ'))}"><span>${t('invClearQ')}</span><div class="row"><button type="button" class="btn sm danger" data-inv="clear-yes">${t('invClearYes')}</button><button type="button" class="btn sm" data-inv="nope">${t('keepIt')}</button></div></div>`
          : `<div class="row"><button type="button" class="btn sm danger" data-inv="clear">${t('invClear')}</button></div>`
      }</div>`
  );
  return h;
}

/* ---------- clicks and typing ---------- */
function invOpenForm(i) {
  INV.formErr = '';
  INV.confirm = null;
  INV.picker = '';
  INV.form = i
    ? {
        id: i.id,
        name: i.name || '',
        members: [...(i.members || [])],
        extra: i.extra_allowed || 0,
        phone: i.phone || '',
        email: i.email || '',
        lang: i.lang || 'ka',
        revoked: !!i.revoked,
        parts: Array.isArray(i.parts) ? [...i.parts] : null
      }
    : {
        id: null,
        name: '',
        members: [],
        extra: 0,
        phone: '',
        email: '',
        lang: appState.S.event.lang === 'en' ? 'en' : 'ka',
        revoked: false,
        parts: null
      };
}
async function invSaveForm() {
  const f = INV.form;
  const fail = (k, sel) => {
    INV.formErr = t(k);
    invRender(sel);
  };
  if (!f.members.length) return fail('invNeedMember', '#if-q');
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email)) return fail('invBadEmail', '#if-email');
  if (f.phone && phoneDigits(f.phone).length < 8) return fail('invBadPhone', '#if-phone');
  const row = {
    name: (
      f.name.trim() ||
      f.members
        .map(id => appState.S.guests[id]?.name)
        .filter(Boolean)
        .join(', ')
    ).slice(0, 120),
    members: f.members,
    extra_allowed: f.extra,
    phone: f.phone.trim() || null,
    email: f.email.trim() || null,
    lang: f.lang
  };
  // T4: the parts of the day, only when the couple decide (so a database without migration 015 is never asked)
  if (coupleDecidesFor(appState.S.event)) row.parts = f.parts;
  const q = f.id
    ? appState.SB.from('invites').update(row).eq('id', f.id)
    : appState.SB.from('invites').insert({ event_id: appState.ROW.id, ...row });
  const { data, error } = await q.select().single();
  if (error) {
    logSafe('invsave', error);
    if (needsPass(error)) {
      paywall('invite');
      return;
    }
    return fail('invSaveErr', '[data-inv="save"]');
  }
  invPut(data);
  INV.form = null;
  toast(t('invSaved'));
  invRender(`[data-inv-row="${data.id}"] [data-inv="edit"]`);
}
async function invAct(k, id) {
  const f = INV.form;
  if (k.startsWith('pl-')) return plAct(k, id);
  switch (k) {
    case 'reload':
      INV.list = null;
      INV.err = '';
      invLoad();
      invRender();
      return;
    case 'new':
      invOpenForm(null);
      invRender('#if-name');
      return;
    case 'edit':
      invOpenForm(invById(id));
      invRender('#if-name');
      return;
    case 'cancel': {
      const back = f?.id;
      INV.form = null;
      invRender(back ? `[data-inv-row="${back}"] [data-inv="edit"]` : '[data-inv="new"]');
      return;
    }
    case 'save':
      return invSaveForm();
    case 'nope': {
      const back = INV.plan ? '[data-inv="groups"]' : INV.confirm ? `[data-inv="${INV.confirm}"]` : null;
      INV.confirm = null;
      INV.plan = null;
      invRender(back);
      return;
    }
    case 'groups':
      INV.plan = invGroupPlan();
      invRender('[data-inv="groups-yes"]');
      return;
    case 'groups-yes': {
      const p = INV.plan;
      INV.plan = null;
      if (p && (await invCreate(p))) toast(tn('invCreated', p.length));
      invRender('[data-inv="new"]');
      return;
    }
    case 'copy': {
      const i = invById(id);
      if (!i) return;
      const m = invMessage(i);
      (navigator.clipboard ? navigator.clipboard.writeText(m) : Promise.reject()).then(
        () => {
          toast(t('invCopied'));
          invMarkSent(id, 'copy');
        },
        () => toast(t('copyFail', { url: invLink(i) }))
      );
      return;
    }
    case 'rotate':
    case 'revoke':
    case 'del':
    case 'clear':
      INV.confirm = k;
      invRender(`[data-inv="${k}-yes"]`);
      return;
    case 'rotate-yes': {
      INV.confirm = null;
      const { data, error } = await appState.SB.rpc('rotate_invite_link', { p_invite: f.id });
      if (error) {
        logSafe('invrotate', error);
        toast(t('invSaveErr'));
        return;
      }
      const i = invById(f.id);
      if (i) {
        i.token = data;
        i.sent = [];
      }
      toast(t('invRotated'));
      invRender('[data-inv="rotate"]');
      return;
    }
    case 'revoke-yes':
    case 'unrevoke': {
      INV.confirm = null;
      const off = k === 'revoke-yes',
        { data, error } = await appState.SB.from('invites').update({ revoked: off }).eq('id', f.id).select().single();
      if (error) {
        logSafe('invrevoke', error);
        toast(t('invSaveErr'));
        return;
      }
      invPut(data);
      f.revoked = off;
      toast(t(off ? 'invLinkOffDone' : 'invLinkOnDone'));
      invRender(`[data-inv="${off ? 'unrevoke' : 'revoke'}"]`);
      return;
    }
    case 'del-yes': {
      INV.confirm = null;
      const { error } = await appState.SB.from('invites').delete().eq('id', f.id);
      if (error) {
        logSafe('invdel', error);
        toast(t('invSaveErr'));
        return;
      }
      INV.list = INV.list.filter(i => i.id !== f.id);
      INV.form = null;
      toast(t('invDeleted'));
      invRender('[data-inv="new"]');
      return;
    }
    case 'clear-yes': {
      INV.confirm = null;
      const { error } = await appState.SB.rpc('clear_rsvp_contacts', { p_event: appState.ROW.id });
      if (error) {
        logSafe('invclear', error);
        toast(t('invSaveErr'));
        return;
      }
      (INV.list || []).forEach(i => {
        i.phone = null;
        i.email = null;
      });
      toast(t('invCleared'));
      invRender('[data-inv="clear"]');
      return;
    }
  }
}
/* GP2c: the couple make, copy, turn off and renew person links from an invitation's form. */
async function plAct(k, id) {
  const inv = INV.form && invById(INV.form.id);
  if (!inv) return;
  const l = (INV.links || []).find(x => x.id === id),
    fail = e => {
      logSafe('plink', e);
      toast(t('invSaveErr'));
    };
  if (k === 'pl-make') {
    const p = plPeople(inv).find(x => x.key === id);
    if (!p) return;
    const args = { p_token: inv.token };
    if (p.gid) args.p_member = p.gid;
    else args.p_extra = p.name;
    const { data, error } = await appState.SB.rpc('person_link', args);
    if (error || !data || data.status !== 'ok') {
      if (data?.status === 'locked') return paywall('people');
      return fail(error || data);
    }
    await plLoad();
    toast(t('plinkMade', { name: p.name }));
    invRender(`[data-inv="pl-copy"]`);
    return;
  }
  if (!l) return;
  if (k === 'pl-copy') {
    const u = `${location.origin}/r/${l.token}`;
    (navigator.clipboard ? navigator.clipboard.writeText(u) : Promise.reject()).then(
      () => toast(t('plinkCopied')),
      () => toast(t('copyFail', { url: u }))
    );
    return;
  }
  if (k === 'pl-off' || k === 'pl-on') {
    const off = k === 'pl-off',
      { error } = await appState.SB.from('guest_links').update({ revoked: off }).eq('id', l.id);
    if (error) return fail(error);
    l.revoked = off;
    toast(t(off ? 'plinkOffDone' : 'plinkOnDone'));
    invRender(`[data-inv="${off ? 'pl-on' : 'pl-off'}"][data-id="${l.id}"]`);
    return;
  }
  if (k === 'pl-rot') {
    INV.confirm = 'pl-rot';
    INV.plId = l.id;
    invRender(`[data-inv="pl-rot-yes"]`);
    return;
  }
  if (k === 'pl-rot-yes') {
    INV.confirm = null;
    const { data, error } = await appState.SB.rpc('rotate_person_link', { p_link: l.id });
    if (error) return fail(error);
    l.token = data;
    toast(t('plinkNewDone'));
    invRender(`[data-inv="pl-rot"][data-id="${l.id}"]`);
  }
}
/* Returns true when the event was the Invitations tab's, so the planner's own handlers skip it. */
function invClick(b) {
  const d = b.dataset;
  const card = cardClick(b);
  if (card) {
    if (card === 'refocus') invRender(appState.cardOpen ? '[data-card="back"]' : '[data-card="open"]');
    return true;
  }
  if (d.inv === 'intro-play') {
    const c = cardOf(appState.S.event),
      w = cardWords(c, '', null);
    playIntro({ names: w.couple, date: w.date, lang: c.lang, wait: 15000 }).then(r => {
      if (r === 'missing') toast(t('introMissing'));
    });
    return true;
  }
  if (d.inv === 'move-declined') {
    invMoveDeclined();
    return true;
  }
  if (d.inv) {
    invAct(d.inv, d.id);
    return true;
  }
  if (d.invf) {
    INV.filter = d.invf;
    invRender(`[data-invf="${d.invf}"]`);
    return true;
  }
  return false;
}
function invInput(e) {
  if (cardInput(e)) return true;
  const el = e.target,
    id = el.id || '',
    f = INV.form;
  if (id === 'inv-q') {
    INV.q = el.value;
    const keep = el.selectionStart;
    invRender('#inv-q');
    const n = $('#inv-q');
    if (n && keep != null) n.setSelectionRange(keep, keep);
    return true;
  }
  if (f) {
    if (id === 'if-q') {
      INV.picker = el.value;
      const keep = el.selectionStart;
      invRender('#if-q');
      const n = $('#if-q');
      if (n && keep != null) n.setSelectionRange(keep, keep);
      return true;
    }
    if (el.dataset?.invm) {
      const g = el.dataset.invm;
      if (el.checked) {
        if (!f.members.includes(g)) f.members.push(g);
      } else f.members = f.members.filter(x => x !== g);
      const n = $('#if-n');
      if (n) n.textContent = tn('invNSelected', f.members.length);
      if (INV.formErr) {
        INV.formErr = '';
        const p = $('#if-err');
        if (p) p.textContent = '';
      }
      return true;
    }
    const map = { 'if-name': 'name', 'if-phone': 'phone', 'if-email': 'email', 'if-lang': 'lang' };
    if (map[id]) {
      f[map[id]] = el.value;
      return true;
    }
    if (id === 'if-extra') {
      f.extra = +el.value;
      return true;
    }
  }
  return false;
}
/* RSVP settings live in the plan (S.event.rsvp) so they save, sync and undo like everything else. */
function invSettingChange(e) {
  const el = e.target,
    id = el.id || '';
  const set = fn =>
    commit(() => {
      appState.S.event.rsvp = rsvpOf(appState.S.event);
      fn(appState.S.event.rsvp);
    });
  if (id === 'rs-seats') {
    commit(() => {
      if (el.checked) appState.S.event.seatsReady = true;
      else delete appState.S.event.seatsReady;
    });
    return true;
  }
  if (id === 'rs-intro') {
    commit(() => {
      if (el.checked) delete appState.S.event.introOff;
      else appState.S.event.introOff = true;
    });
    return true;
  }
  if (id === 'rs-looks') {
    commit(() => {
      if (el.checked) delete appState.S.event.looksOff;
      else appState.S.event.looksOff = true;
    });
    return true;
  }
  if (id === 'rs-open') {
    set(r => (r.open = el.checked));
    return true;
  }
  if (el.name === 'rs-dl') {
    set(r => (r.deadline = el.value));
    invRender(el.value === 'custom' ? '#rs-at' : `input[name="rs-dl"][value="${el.value}"]`);
    return true;
  }
  if (id === 'rs-at') {
    set(r => (r.deadlineAt = el.value));
    return true;
  }
  if (id === 'rs-msg-ka' || id === 'rs-msg-en') {
    const l = id.slice(-2);
    set(r => {
      r.msg = Object.assign({}, r.msg, { [l]: el.value });
    });
    return true;
  }
  return false;
}
document.addEventListener('click', e => {
  if (appState.guestMode) return;
  const a = e.target.closest('a[data-send]');
  if (a) invMarkSent(a.dataset.id, a.dataset.send);
});

/* ---------- RSVP M4: answers flow into the plan ----------
   Who can't come is shown on their seat; meal choices go into the guests; extra guests a household adds become
   guests in the waiting list (remembered in S.rsvpExtra so they're made once). Household allergies stay with the
   household and are listed in the caterer summary. Applying is one undoable step. */
let INV_AT = 0;
function invGuestStatus(gid) {
  if (!INV.list) return null;
  const x = appState.S.rsvpExtra && appState.S.rsvpExtra[gid];
  if (x) {
    const i = invById(x.inv);
    if (!i || i.revoked || !i.answer) return null;
    return (i.answer.extras || []).some(e => skel(e.name) === skel(x.name)) ? 'yes' : 'no';
  }
  for (const i of INV.list) {
    if (i.revoked || !(i.members || []).includes(gid)) continue;
    const a = i.answer?.members?.[gid];
    return a ? (a.coming ? 'yes' : 'no') : 'pending';
  }
  return null;
}
const invOfGuest = gid => {
  const x = appState.S.rsvpExtra && appState.S.rsvpExtra[gid];
  return x ? invById(x.inv) : (INV.list || []).find(i => !i.revoked && (i.members || []).includes(gid));
};
function invSeatedNo() {
  const out = [];
  appState.S.tables.forEach(x =>
    x.seats.forEach(id => {
      if (id && invGuestStatus(id) === 'no') out.push(id);
    })
  );
  return out;
}
function invApply() {
  if (appState.MODE !== 'edit' || !INV.list) return;
  const fresh = INV.list.filter(
    i => !i.revoked && i.answer && i.answered_at && (!i.applied_at || i.answered_at > i.applied_at)
  );
  if (!fresh.length) return;
  // guests' answers are never refused, even past the free limit
  commit(
    () => {
      appState.S.rsvpExtra = appState.S.rsvpExtra || {};
      fresh.forEach(i => {
        const a = i.answer;
        Object.entries(a.members || {}).forEach(([gid, v]) => {
          const g = appState.S.guests[gid];
          if (g && v.coming && v.meal) g.meal = v.meal;
        });
        const have = Object.entries(appState.S.rsvpExtra)
          .filter(([, x]) => x.inv === i.id)
          .map(([, x]) => skel(x.name));
        (a.extras || []).forEach(e => {
          if (have.includes(skel(e.name))) return;
          const gid = mkGuest(e.name);
          const g = appState.S.guests[gid];
          if (g) {
            g.meal = e.meal || '';
            const fam = (appState.S.guests[(i.members || [])[0]] || {}).group;
            if (fam) g.group = fam;
          }
          appState.S.waiting.push(gid);
          appState.S.rsvpExtra[gid] = { inv: i.id, name: e.name };
        });
      });
    },
    { allowOver: true }
  );
  toast(tn('invApplied', fresh.length));
  const at = new Date().toISOString();
  fresh.forEach(async i => {
    i.applied_at = at;
    const { error } = await appState.SB.from('invites').update({ applied_at: at }).eq('id', i.id);
    if (error) logSafe('invapply', error);
  });
}
async function invRefresh() {
  INV_AT = Date.now();
  await invLoad();
  if (appState.MODE !== 'edit') return;
  invApply();
  lookApply();
  renderPlan();
  if (appState.panel === 'guests' && !appState.sel.kind) renderLeft();
  if (appState.sel.kind === 'seat') renderRight();
}
function invMoveDeclined() {
  const ids = invSeatedNo();
  if (!ids.length) return;
  commit(() => {
    appState.S.tables.forEach(x =>
      x.seats.forEach((id, i) => {
        if (id && ids.includes(id)) {
          x.seats[i] = null;
          appState.S.waiting.push(id);
        }
      })
    );
  });
  toast(tn('invMoved', ids.length));
}

export {
  INV,
  INV_AT,
  eventCols,
  invClick,
  invLink,
  invDropGuests,
  invHolding,
  invPut,
  invRender,
  invGuestStatus,
  invInput,
  invOfGuest,
  plOfGuest,
  invPanel,
  invRefresh,
  invSeatedNo,
  invSettingChange,
  okMapUrl
};
