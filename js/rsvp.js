import { lookHead } from './pagelook.js';
import { $, MEAL_LBL, OPT, UL, appState, esc, setLang, t, tn, uid, setDocLang } from './core.js';
import { toast } from './state.js';
import { logSafe, portrait } from './panels.js';
import { fname, offerFile } from './files.js';
import { fmtDate, poweredBy } from './guest.js';
import { fatal } from './boot.js';
import { photoClick, photoSection } from './photos.js';
import { guestAlbumClick, guestAlbumSection } from './guestalbum.js';
/* The household RSVP page (/r/<token>). Part of the planner (app.html); see js/README.md. */
/* ---------------- RSVP: /r/<token> ----------------
   One household's invitation. The server sends only this household (rsvp_get) and checks every answer and the
   deadline itself (rsvp_answer); this page helps people answer and keeps their typing across language switches. */
let REDIT = false,
  RSEEN = false, // the thank-you card has played its entrance: redraws (language, colours) don't replay it
  RJUST = false, // GP4b: answered on this visit: the big thank-you; coming back later shows the answer compactly
  RBUSY = false,
  RERR = '';
/* GP2b: a person link (migration 021) opens this page for one person; the household's page hands those links out.
   PL keeps each person's link while the page is open ('m:<guest id>' or 'x:<plus-one index>'). */
const PL = {};
let PLOCKED = false;
const isPerson = () => !!appState.R?.person;
const RMEALS = ['', 'meat', 'fish', 'veg', 'vegan', 'kids'];
const mealName = m => t(MEAL_LBL[m] || m);
/* Times are shown in Tbilisi time, where the wedding is, whatever the guest's phone is set to. */
function tbParts(iso) {
  const p = {};
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Tbilisi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  })
    .formatToParts(new Date(iso))
    .forEach(x => (p[x.type] = x.value));
  return p;
}
function fmtWhen(iso) {
  if (!iso) return '';
  const p = tbParts(iso);
  return t('rsvpAt', { date: fmtDate(`${p.year}-${p.month}-${p.day}`), time: `${p.hour}:${p.minute}` });
}
/* T5: when guests decide and the day has more than one part, each person coming says which parts (all at first). */
const dayParts = () => (appState.R?.event?.parts || []).filter(x => x && x.id && (x.name || x.place));
const askParts = () => appState.R?.event?.partsWho !== 'couple' && dayParts().length >= 2;
const partName = x => [x.time, x.name || x.place].filter(Boolean).join(' ');
function partsBox(attr, picked, hidden) {
  return `<fieldset class="rparts"${hidden ? ' hidden' : ''}><legend>${t('rsvpComingTo')}</legend>${dayParts()
    .map(
      x =>
        `<label class="check"><input type="checkbox" ${attr} value="${esc(x.id)}"${!picked || picked.includes(x.id) ? ' checked' : ''}> <span>${esc(partName(x))}</span></label>`
    )
    .join('')}</fieldset>`;
}
// "Coming to: …" under a name in the summary, only when it isn't the whole day.
function partsLine(p) {
  const D = dayParts();
  if (!Array.isArray(p) || !D.length || D.every(x => p.includes(x.id))) return '';
  const names = D.filter(x => p.includes(x.id)).map(partName);
  return `<small class="rpartsum">${esc(t('rsvpOnlyParts', { parts: names.join(', ') }))}</small>`;
}
function rsvpDraftFrom(a) {
  const inv = appState.R.invite;
  return {
    members: Object.fromEntries(
      inv.members.map(m => {
        const x = a?.members?.[m.id];
        return [m.id, { coming: x ? !!x.coming : null, meal: x?.meal || '', parts: x?.parts ? [...x.parts] : null }];
      })
    ),
    extras: (a?.extras || []).map(x => ({
      name: x.name || '',
      meal: x.meal || '',
      parts: x.parts ? [...x.parts] : null
    })),
    allergies: a?.allergies || '',
    message: a?.message || ''
  };
}
const mealSelect = (attr, val) =>
  `<select ${attr}>${RMEALS.map(k => `<option value="${k}"${val === k ? ' selected' : ''}>${esc(mealName(k))}</option>`).join('')}</select>`;
function rsvpForm() {
  const inv = appState.R.invite,
    d = appState.RD,
    left = inv.extraAllowed - d.extras.length;
  return `<form id="rform" class="rform" novalidate aria-labelledby="rformh">
    <div class="rintro"><h2 id="rformh">${esc((isPerson() ? appState.R.person.name : inv.name) || t('rsvpTitle'))}</h2><p class="rlead">${t(isPerson() ? 'rsvpLeadOne' : 'rsvpLead')}</p></div>
    <ul class="rmembers">${inv.members
      .map(m => {
        const x = d.members[m.id],
          c = x.coming;
        return `<li class="rmember${c === true ? ' ryes' : c === false ? ' rno' : ''}" data-mid="${esc(m.id)}">
        <div class="rface">${portrait(m, 72)}</div>
        <fieldset class="rpick"><legend class="rname">${esc(m.name)}</legend>
          <label class="rchoice rc-yes"><input type="radio" name="c-${esc(m.id)}" value="yes"${c === true ? ' checked' : ''}><span><svg class="ric" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"/></svg>${t('rsvpYes')}</span></label>
          <label class="rchoice rc-no"><input type="radio" name="c-${esc(m.id)}" value="no"${c === false ? ' checked' : ''}><span><svg class="ric" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg>${t('rsvpNo')}</span></label>
        </fieldset>
        <label class="rmeal"${c === true ? '' : ' hidden'}><span>${t('meal')}</span>${mealSelect(`data-meal="${esc(m.id)}"`, x.meal)}</label>
        ${askParts() ? partsBox(`data-mpart="${esc(m.id)}"`, x.parts, c !== true) : ''}
      </li>`;
      })
      .join('')}</ul>
    ${
      inv.extraAllowed
        ? `<section class="rextras" aria-labelledby="rxh"><h3 id="rxh">${t('rsvpExtrasTitle')}</h3>
      <p class="rnote rleft">${esc(left > 0 ? tn('rsvpExtraLeft', left) : t('rsvpExtraFull'))}</p>
      ${d.extras
        .map(
          (
            x,
            i
          ) => `<div class="rextra"><label class="gfield"><span>${t('rsvpExtraName')}</span><input class="ginput rin" data-xname="${i}" value="${esc(x.name)}" maxlength="80" autocomplete="off" autocapitalize="words" spellcheck="false"></label>
        <label class="rmeal"><span>${t('meal')}</span>${mealSelect(`data-xmeal="${i}"`, x.meal)}</label>
        ${askParts() ? partsBox(`data-xpart="${i}"`, x.parts, false) : ''}
        <button type="button" class="linkbtn rdel" data-xdel="${i}" aria-label="${esc(t('rsvpExtraRemoveA11y', { name: x.name || t('rsvpExtraName') }))}">${t('rsvpExtraRemove')}</button></div>`
        )
        .join('')}
      ${left > 0 ? `<button type="button" class="btn" data-xadd>${t('rsvpExtraAdd')}</button>` : ''}</section>`
        : ''
    }
    ${
      isPerson()
        ? ''
        : `<label class="gfield"><span>${t('rsvpAllergies')} <span class="ropt">${t('rsvpOptional')}</span></span><textarea id="rall" class="ginput rin" maxlength="500" rows="2" aria-describedby="rallh">${esc(d.allergies)}</textarea><small id="rallh">${t('rsvpAllergiesHint')}</small></label>
    <label class="gfield"><span>${t('rsvpMessage')} <span class="ropt">${t('rsvpOptional')}</span></span><textarea id="rmsg" class="ginput rin" maxlength="1000" rows="3">${esc(d.message)}</textarea></label>`
    }
    <p id="rerr" class="gerr" role="alert" tabindex="-1">${esc(RERR)}</p>
    <button type="submit" class="btn primary rsend"${RBUSY ? ' aria-busy="true" disabled' : ''}>${RBUSY ? t('rsvpSending') : REDIT ? t('rsvpSave') : t('rsvpSend')}</button>
    ${REDIT ? `<button type="button" class="linkbtn" data-rcancel>${t('rsvpCancel')}</button>` : ''}
    ${appState.R.deadline ? `<p class="rnote">${esc(t('rsvpUntil', { when: fmtWhen(appState.R.deadline) }))}</p>` : ''}
  </form>`;
}
function rsvpDone() {
  const inv = appState.R.invite,
    a = inv.answer || { members: {}, extras: [] },
    ex = a.extras || [],
    n = inv.members.filter(m => a.members[m.id]?.coming).length + ex.length,
    big = RJUST;
  // The household's peak moment, right after answering: everyone coming shines in the same gold glow as the guest
  // page's seat reveal. Coming back later, the answer is a short summary under "Your answer" (GP4b).
  return `<section class="rdone${big ? (n ? ' rcoming' : '') + (RSEEN ? ' rseen' : '') : ' rcompact'}" id="rdone" tabindex="-1" aria-labelledby="rdoneh">
    ${
      big
        ? `<div class="rfaces" aria-hidden="true">${inv.members.map(m => `<span class="${a.members[m.id]?.coming ? 'ron' : 'rno'}">${portrait(m, 64)}</span>`).join('')}</div>
    <div class="rdonehead"><h2 id="rdoneh">${n ? esc(tn('rsvpThanksYes', n)) : t('rsvpThanksNo')}</h2>${n ? `<p class="rlead">${t('rsvpSeeYou')}</p>` : ''}</div>`
        : `<h2 id="rdoneh">${t('rsvpYourAnswer')}</h2>`
    }
    <ul class="rsum">${inv.members
      .map(m => {
        const x = a.members[m.id];
        return `<li><span class="rn">${esc(m.name)}</span><span class="${x?.coming ? 'ryes' : 'rnot'}">${!x ? t('rsvpNoAnswer') : x.coming ? t('rsvpYes') : t('rsvpNo')}${x?.coming && x.meal ? `<small>${esc(mealName(x.meal))}</small>` : ''}</span>${x?.coming ? partsLine(x.parts) : ''}</li>`;
      })
      .join('')}
      ${ex.map(x => `<li><span class="rn">${esc(x.name)}</span><span class="ryes">${t('rsvpYes')}${x.meal ? `<small>${esc(mealName(x.meal))}</small>` : ''}</span>${partsLine(x.parts)}</li>`).join('')}</ul>
    ${a.allergies ? `<div class="rextra-text"><h3>${t('rsvpAllergies')}</h3><p>${esc(a.allergies)}</p></div>` : ''}
    ${a.message ? `<div class="rextra-text"><h3>${t('rsvpMessage')}</h3><p>${esc(a.message)}</p></div>` : ''}
    <div class="racts">${appState.R.event.startsAt && n ? `<button type="button" class="btn primary" data-rics>${t('rsvpCalendar')}</button>` : ''}${appState.R.closed ? '' : `<button type="button" class="btn" data-rchange>${t('rsvpChange')}</button>`}</div>
    <p class="rnote">${appState.R.closed ? t('rsvpClosed') : appState.R.deadline ? esc(t('rsvpUntil', { when: fmtWhen(appState.R.deadline) })) : ''}</p>
  </section>`;
}
/* T3: the day timetable (church, civil registration, reception…) as the server sends it: cleaned, and only this
   household's parts when the couple decide who goes where (migration 015). Map links are https only. */
const okMap = u => /^https:\/\/\S+$/.test(u || '') && u.length <= 500;
function rsvpParts(parts) {
  return `<section class="rtt" aria-labelledby="rtt-h"><h2 id="rtt-h">${t('rsvpDay')}</h2><ol>${parts
    .map(x => {
      const what = x.name || x.place || '';
      return `<li>${x.time ? `<span class="rttime">${esc(x.time)}</span>` : '<span class="rttime"></span>'}<div><b>${esc(what)}</b>${x.name && x.place ? `<span class="rtplace">${esc(x.place)}</span>` : ''}${okMap(x.map) ? `<a href="${esc(x.map)}" target="_blank" rel="noopener noreferrer">${t('rsvpMap')}<span class="sr">: ${esc(what)}</span></a>` : ''}</div></li>`;
    })
    .join('')}</ol></section>`;
}
/* GP4a: "What's next", worked out from the day's parts (or the start time and venue) in Tbilisi time: before the day
   a countdown and how it starts; on the day what is on now and next (until 04:00 the next night, as weddings run late);
   afterwards a thank-you. The card alone is redrawn each minute, so nobody's typing is disturbed. */
const hm = s => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s || '');
  return m ? +m[1] * 60 + +m[2] : null;
};
function nextParts() {
  const ev = appState.R.event,
    ps = (Array.isArray(ev.parts) ? ev.parts : []).filter(x => x && (x.name || x.place));
  if (ps.length) return ps;
  const p = ev.startsAt ? tbParts(ev.startsAt) : null;
  return p || ev.venue
    ? [{ time: p ? `${p.hour}:${p.minute}` : '', name: '', place: ev.venue || '', map: ev.mapUrl }]
    : [];
}
// Days until the wedding in Tbilisi (0 = today; the night after counts as the day until 04:00), or null without a date
function dayOf(now = Date.now()) {
  const ev = appState.R.event;
  let day = ev.date;
  if (!day && ev.startsAt) {
    const p = tbParts(ev.startsAt);
    day = `${p.year}-${p.month}-${p.day}`;
  }
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || '');
  if (!d) return null;
  const n = tbParts(new Date(now).toISOString()),
    diff = Math.round((Date.UTC(+d[1], +d[2] - 1, +d[3]) - Date.UTC(+n.year, +n.month - 1, +n.day)) / 864e5);
  return { n, diff, late: diff === -1 && +n.hour < 4 };
}
function whatNext(now = Date.now()) {
  const dd = dayOf(now);
  if (!dd) return '';
  const { n, diff, late } = dd,
    ps = nextParts(),
    row = (lbl, x) => {
      const what = x.name || x.place || '';
      return `<li><span class="rnl">${t(lbl)}</span><div>${x.time ? `<b class="rntime">${esc(x.time)}</b> ` : ''}<b>${esc(what)}</b>${x.name && x.place ? `<span class="rtplace">${esc(x.place)}</span>` : ''}${okMap(x.map) ? ` <a href="${esc(x.map)}" target="_blank" rel="noopener noreferrer">${t('rsvpMap')}<span class="sr">: ${esc(what)}</span></a>` : ''}</div></li>`;
    };
  let head,
    rows = [];
  if (diff > 0) {
    head = diff === 1 ? t('wnTomorrow') : tn('wnIn', diff);
    // without a timetable the header already says when and where it starts
    if (ps[0] && ps[0].id) rows.push(row('wnFirst', ps[0]));
  } else if (diff === 0 || late) {
    head = t('wnToday');
    const m = +n.hour * 60 + +n.minute + (late ? 1440 : 0),
      timed = ps.filter(x => hm(x.time) !== null),
      cur = timed.filter(x => hm(x.time) <= m).pop(),
      nxt = timed.find(x => hm(x.time) > m);
    if (cur) rows.push(row('wnNow', cur));
    if (nxt) rows.push(row('wnNext', nxt));
    if (!rows.length && ps[0]) rows.push(row('wnFirst', ps[0]));
  } else head = t('wnAfter');
  return `<section class="rnext" id="rnext" aria-labelledby="rnext-h"><h2 id="rnext-h">${esc(head)}</h2>${rows.length ? `<ul>${rows.join('')}</ul>` : ''}</section>`;
}
let WN_TIMER = 0;
function whatNextTick() {
  const el = $('#rnext');
  if (!el) return;
  const html = whatNext();
  if (html && el.outerHTML !== html) el.outerHTML = html;
}
/* GP1 (migration 020): once the couple say seating is ready, the server sends where this household sits (members and
   plus-ones already in the plan), one table at a time; tablemates only when the couple show them on the guest page. */
const seatTable = n =>
  n === 'Head table' ? t('headTable') : String(n || '').replace(/^Table (\d+)$/, (m, k) => t('table') + ' ' + k);
function rsvpSeats(seats) {
  const byT = [];
  for (const x of seats) {
    let g = byT.find(o => o.table === x.table);
    if (!g) byT.push((g = { table: x.table, name: x.tableName, people: [], mates: [] }));
    g.people.push(x);
    for (const m of Array.isArray(x.mates) ? x.mates : []) if (m && !g.mates.includes(m)) g.mates.push(m);
  }
  return `<section class="rseats" aria-labelledby="rseats-h"><h2 id="rseats-h">${t('rsvpSeats')}</h2><ul>${byT
    .map(
      g =>
        `<li><div class="rstable">${esc(seatTable(g.name))}</div><ul class="rspeople">${g.people
          .map(
            x =>
              `<li><span class="rn">${esc(x.name || '')}</span>${x.seat ? `<span class="rseat">${esc(t('seatN', { number: x.seat }))}</span>` : ''}</li>`
          )
          .join(
            ''
          )}</ul>${g.people.some(x => x.seat) ? '' : `<p class="small">${t('fgAnySeat')}</p>`}${g.mates.length ? `<p class="rmates"><span>${t('rsvpSeatsMates')}</span> ${esc(g.mates.join(', '))}</p>` : ''}</li>`
    )
    .join('')}</ul></section>`;
}
/* Someone in the household hasn't answered yet (a person answered for themselves first, 021): ask the rest. */
const unanswered = () => {
  const a = appState.R.invite.answer;
  return !!a && !isPerson() && appState.R.invite.members.some(m => !a.members || !(m.id in a.members));
};
/* A plus-one's own page: the household answers for them (the server takes no answer from this link). */
function rsvpPlusOne() {
  const x = appState.R.invite.answer?.extras?.[0];
  return `<section class="rdone rcoming${RSEEN ? ' rseen' : ''}" id="rdone" tabindex="-1" aria-labelledby="rdoneh">
    <div class="rdonehead"><h2 id="rdoneh">${esc(appState.R.person.name)}</h2><p class="rlead">${esc(t('rsvpPlusOneLead', { household: appState.R.invite.name || '' }))}</p></div>
    ${x?.meal ? `<ul class="rsum"><li><span class="rn">${t('meal')}</span><span class="ryes">${esc(mealName(x.meal))}</span>${partsLine(x.parts)}</li></ul>` : ''}
    <p class="rnote">${t('rsvpPlusOneAsk')}</p>
    ${appState.R.event.startsAt ? `<div class="racts"><button type="button" class="btn primary" data-rics>${t('rsvpCalendar')}</button></div>` : ''}
  </section>`;
}
/* GP3b: a guest changes the hair, beard and clothes colours of their own drawing (look_set, migration 022). The
   server says when it is allowed (person.colors: Standard, not turned off, a member, never the couple); the planner
   applies the choice later (GP3c). LK.draft holds the colours being tried; the drawing shows them at once. */
const LK = { open: false, draft: null, busy: false, msg: '' };
const lookMember = () => (appState.R?.person?.colors && appState.R.invite.members[0]) || null;
function lookRows(L) {
  return [
    L.hair !== 'bald' && ['hairColor', 'hairColour', OPT.hairColor],
    L.beard && L.beard !== 'none' && ['beardColor', 'beardColour', OPT.hairColor],
    !['gown', 'tuxedo'].includes(L.outfit) && ['outfitColor', 'outfitColour', OPT.outfitColor]
  ].filter(Boolean);
}
function rsvpLook() {
  const m = lookMember();
  if (!m) return '';
  const L = m.look || {};
  const rows = lookRows(L);
  if (!rows.length) return '';
  if (!LK.open)
    return `<section class="rlook" aria-labelledby="rlook-h"><h2 id="rlook-h">${t('rlookH')}</h2><p class="rnote">${t('rlookHint')}</p>
    <div class="racts"><button type="button" class="btn" data-lkopen>${t('rlookOpen')}</button></div>
    ${LK.msg ? `<p class="rnote" role="status">${esc(LK.msg)}</p>` : ''}</section>`;
  const d = LK.draft;
  return `<section class="rlook" aria-labelledby="rlook-h"><h2 id="rlook-h">${t('rlookH')}</h2>
    <div class="rlookface">${portrait({ ...m, look: { ...L, ...d } }, 132, t('rlookPreviewA11y'))}</div>
    ${rows
      .map(
        ([k, lbl, list]) =>
          `<div class="rlookrow"><span class="rlookl" id="lk-${k}">${t(lbl)}</span><div class="rsws" role="radiogroup" aria-labelledby="lk-${k}">${list
            .map((c, i) => {
              const on = String(d[k] || '').toUpperCase() === c.toUpperCase(),
                any = list.some(x => x.toUpperCase() === String(d[k] || '').toUpperCase());
              return `<button type="button" role="radio" class="rsw" data-lk="${k}" data-v="${c}" aria-checked="${on}" tabindex="${on || (!any && i === 0) ? 0 : -1}" aria-label="${esc(t('shadeN', { n: i + 1, of: list.length }))}" style="background:${c}"></button>`;
            })
            .join('')}</div></div>`
      )
      .join('')}
    <p class="gerr" role="alert">${esc(LK.msg)}</p>
    <div class="racts"><button type="button" class="btn" data-lksave${LK.busy ? ' aria-busy="true" disabled' : ''}>${LK.busy ? t('rlookSaving') : t('rlookSave')}</button><button type="button" class="btn" data-lkcancel>${t('rlookCancel')}</button></div>
    <button type="button" class="linkbtn" data-lkreset${LK.busy ? ' disabled' : ''}>${t('rlookReset')}</button></section>`;
}
async function lookSend(look) {
  const m = lookMember();
  if (!m || LK.busy) return;
  LK.busy = true;
  LK.msg = '';
  rsvpRender();
  let r;
  try {
    const { data, error } = await appState.SB.rpc('look_set', { p_token: appState.RTOK, p_look: look });
    if (error) throw error;
    r = data || {};
  } catch (e) {
    logSafe('look_set', e);
    r = {};
  }
  LK.busy = false;
  if (r.status === 'ok') {
    if (Object.keys(look).length) {
      m.look = { ...m.look, ...r.look };
      LK.msg = t('rlookSaved');
    } else {
      // the couple's own colours come back from the server (the page never had them apart from the choice)
      try {
        const { data } = await appState.SB.rpc('rsvp_get', { p_token: appState.RTOK });
        const back = data?.invite?.members?.find(x => x.id === m.id);
        if (back) m.look = back.look;
      } catch (e) {
        logSafe('rsvp_get', e);
      }
      LK.msg = t('rlookResetDone');
    }
    LK.open = false;
    LK.draft = null;
  } else if (r.status === 'off' || r.status === 'locked' || r.status === 'unavailable') {
    appState.R.person.colors = false;
    LK.open = false;
    toast(t('rlookOff'));
  } else LK.msg = t(r.status === 'rate_limited' ? 'rlookRate' : 'rlookErr');
  rsvpRender();
  ($(LK.open ? '[data-lksave]' : '[data-lkopen]') || $('#rlook-h') || $('#guest h1'))?.focus();
}
/* GP2b: the household hands each person their own link (person_link, Standard; guests never see a lock: on Free
   the section isn't there). Shared through the phone's share sheet, WhatsApp, or copied. */
function ownPeople() {
  const inv = appState.R.invite;
  return [
    ...inv.members.map(m => ({ key: 'm:' + m.id, name: m.name })),
    // a plus-one by name (the server matches their link by name too): the list's order changes with the answer
    ...(inv.answer?.extras || []).map(x => ({ key: 'x:' + x.name, name: x.name }))
  ];
}
function ownPages() {
  const ps = ownPeople();
  if (!ps.length) return '';
  return `<section class="rown" aria-labelledby="rown-h"><h2 id="rown-h">${t('rsvpOwnH')}</h2><p class="rnote">${t('rsvpOwnHint')}</p>
    <ul>${ps
      .map(o => {
        const st = PL[o.key] || {};
        return `<li data-own="${esc(o.key)}"><span class="rn">${esc(o.name)}</span>${
          st.url
            ? `<div class="rownlink"><input class="ginput" readonly value="${esc(st.url)}" aria-label="${esc(t('rsvpOwnLinkA11y', { name: o.name }))}">
              <div class="racts">${navigator.share ? `<button type="button" class="btn primary" data-oshare="${esc(o.key)}">${t('rsvpOwnShare')}</button>` : ''}<a class="btn" href="https://wa.me/?text=${encodeURIComponent(ownText(o.name, st.url))}" target="_blank" rel="noopener noreferrer">WhatsApp</a><button type="button" class="btn" data-ocopy="${esc(o.key)}">${t('rsvpOwnCopy')}</button></div></div>`
            : `<button type="button" class="btn" data-oget="${esc(o.key)}"${st.busy ? ' aria-busy="true" disabled' : ''} aria-label="${esc(t('rsvpOwnGetA11y', { name: o.name }))}">${t('rsvpOwnGet')}</button>`
        }${st.msg ? `<p class="gerr" role="alert">${esc(st.msg)}</p>` : ''}</li>`;
      })
      .join('')}</ul></section>`;
}
const ownText = (name, url) => (t('rsvpOwnText', { name, event: appState.R.event.name || '' }) + ' ' + url).trim();
async function ownGet(key) {
  const o = ownPeople().find(x => x.key === key);
  if (!o) return;
  PL[key] = { busy: true };
  rsvpRender();
  let r;
  try {
    const args = { p_token: appState.RTOK };
    if (key.startsWith('m:')) args.p_member = key.slice(2);
    else args.p_extra = o.name;
    const { data, error } = await appState.SB.rpc('person_link', args);
    if (error) throw error;
    r = data || {};
  } catch (e) {
    logSafe('person_link', e);
    r = {};
  }
  if (r.status === 'locked') {
    PLOCKED = true;
    delete PL[key];
  } else if (r.status === 'ok' && r.token) PL[key] = { url: location.origin + '/r/' + r.token };
  else PL[key] = { msg: t(r.status === 'off' ? 'rsvpOwnOff' : 'rsvpOwnErr') };
  rsvpRender();
  (
    document.querySelector(`[data-own="${CSS.escape(key)}"] input, [data-own="${CSS.escape(key)}"] button`) ||
    $('#rown-h')
  )?.focus();
}
function ownShare(key, copy) {
  const o = ownPeople().find(x => x.key === key),
    url = PL[key]?.url;
  if (!o || !url) return;
  if (!copy && navigator.share) {
    navigator.share({ title: appState.R.event.name || 'Supra', text: ownText(o.name, ''), url }).catch(() => {});
    return;
  }
  (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(
    () => toast(t('rsvpOwnCopied')),
    () => document.querySelector(`[data-own="${CSS.escape(key)}"] input`)?.select()
  );
}
function rsvpRender() {
  document.body.classList.add('guestmode');
  setDocLang(UL());
  const ev = appState.R.event,
    a = appState.R.invite.answer;
  document.title = [t('rsvpTitle'), ev.name, 'Supra'].filter(Boolean).join(' · ');
  const parts = Array.isArray(ev.parts) ? ev.parts.filter(x => x && (x.name || x.place)) : [];
  // with a timetable, its parts say where and when: the header keeps only the date (as on the printed cards)
  const when = parts.length ? fmtDate(ev.date) : ev.startsAt ? fmtWhen(ev.startsAt) : fmtDate(ev.date);
  // 018: without Standard the invitation shows the day and takes no replies (no buttons, no "closed" message)
  const body =
    appState.R.replies === false
      ? `<section class="rinvited" aria-label="${esc(t('rsvpInvitedA11y'))}"><p class="rlead">${esc(t('rsvpInvited', { name: appState.R.invite.name || '' }).trim())}</p>${ev.startsAt ? `<div class="racts"><button type="button" class="btn primary" data-rics>${t('rsvpCalendar')}</button></div>` : ''}</section>`
      : appState.R.closed
        ? a
          ? rsvpDone()
          : `<p class="gnone rclosed" role="status">${t('rsvpClosed')}</p>`
        : !a || REDIT || unanswered()
          ? rsvpForm()
          : rsvpDone();
  // GP4b: the page follows the day: what's next, your seat, your reply, then the whole day. From the wedding day on the
  // reply (closed by then) moves below the day's parts.
  const dd = dayOf(),
    replyFirst = !dd || dd.diff > 0,
    reply = appState.R.person?.kind === 'extra' && appState.R.replies !== false ? rsvpPlusOne() : body;
  $('#guest').innerHTML = `<div class="gwrap rwrap">
    <div class="glang" role="radiogroup" aria-label="${esc(t('language'))}">${[
      ['en', 'English'],
      ['ka', 'ქართული']
    ]
      .map(
        ([k, l]) =>
          `<button type="button" role="radio" data-glang="${k}" aria-checked="${UL() === k}" tabindex="${UL() === k ? 0 : -1}" lang="${k}">${l}</button>`
      )
      .join('')}</div>
    <header class="rhead">${lookHead(`${when ? `<p class="gdate">${esc(when)}</p>` : ''}<h1>${esc(ev.name || 'Supra')}</h1>`)}
      ${!parts.length && (ev.venue || ev.mapUrl) ? `<p class="rvenue">${esc(ev.venue || '')}${ev.mapUrl ? `${ev.venue ? ' ' : ''}<a href="${esc(ev.mapUrl)}" target="_blank" rel="noopener noreferrer">${t('rsvpMap')}</a>` : ''}</p>` : ''}</header>
    ${whatNext()}
    ${photoSection('top')}
    ${guestAlbumSection()}
    ${Array.isArray(appState.R.seats) && appState.R.seats.length ? rsvpSeats(appState.R.seats) : ''}
    ${replyFirst ? reply : ''}
    ${parts.length ? rsvpParts(parts) : ''}
    ${replyFirst ? '' : reply}
    ${photoSection('end')}
    ${rsvpLook()}
    ${isPerson() || appState.R.replies === false || PLOCKED ? '' : ownPages()}
    ${poweredBy()}</div>`;
  RSEEN = !!$('#rdone');
  if (!WN_TIMER) WN_TIMER = window.setInterval(whatNextTick, 60000);
}
function rsvpInput(e) {
  const el = e.target;
  if (el.id === 'phfile') return; // photos: js/photos.js (through actions.js)
  if (!appState.RD) return;
  if (el.type === 'radio' && el.name.startsWith('c-')) {
    const li = el.closest('[data-mid]'),
      yes = el.value === 'yes';
    appState.RD.members[li.dataset.mid].coming = yes;
    li.classList.toggle('ryes', yes);
    li.classList.toggle('rno', !yes);
    const ml = li.querySelector('.rmeal');
    if (ml) ml.hidden = !yes;
    const pl = li.querySelector('.rparts');
    if (pl) pl.hidden = !yes;
    if (RERR) {
      RERR = '';
      const p = $('#rerr');
      if (p) p.textContent = '';
    }
    return;
  }
  if (el.dataset.mpart !== undefined || el.dataset.xpart !== undefined) {
    const box = el.closest('.rparts'),
      picked = [...box.querySelectorAll('input')].filter(c => c.checked).map(c => c.value);
    if (el.dataset.mpart !== undefined) appState.RD.members[el.dataset.mpart].parts = picked;
    else appState.RD.extras[+el.dataset.xpart].parts = picked;
    return;
  }
  if (el.dataset.meal !== undefined) {
    appState.RD.members[el.dataset.meal].meal = el.value;
    return;
  }
  if (el.dataset.xname !== undefined) {
    appState.RD.extras[+el.dataset.xname].name = el.value;
    return;
  }
  if (el.dataset.xmeal !== undefined) {
    appState.RD.extras[+el.dataset.xmeal].meal = el.value;
    return;
  }
  if (el.id === 'rall') appState.RD.allergies = el.value;
  else if (el.id === 'rmsg') appState.RD.message = el.value;
}
function rsvpCheck() {
  for (const m of appState.R.invite.members)
    if (appState.RD.members[m.id].coming === null)
      return { msg: t('rsvpPickAll', { name: m.name }), focus: `input[name="c-${CSS.escape(m.id)}"]` };
  for (let i = 0; i < appState.RD.extras.length; i++)
    if (!appState.RD.extras[i].name.trim()) return { msg: t('rsvpNameNeeded'), focus: `[data-xname="${i}"]` };
  if (askParts()) {
    for (const m of appState.R.invite.members) {
      const v = appState.RD.members[m.id];
      if (v.coming && v.parts && !v.parts.length)
        return { msg: t('rsvpPickPart', { name: m.name }), focus: `[data-mpart="${CSS.escape(m.id)}"]` };
    }
    for (let i = 0; i < appState.RD.extras.length; i++) {
      const x = appState.RD.extras[i];
      if (x.parts && !x.parts.length)
        return { msg: t('rsvpPickPart', { name: x.name.trim() }), focus: `[data-xpart="${i}"]` };
    }
  }
  return null;
}
async function rsvpSend() {
  if (RBUSY) return;
  const bad = rsvpCheck();
  if (bad) {
    RERR = bad.msg;
    rsvpRender();
    document.querySelector(bad.focus)?.focus();
    return;
  }
  RBUSY = true;
  RERR = '';
  rsvpRender();
  // with parts to choose, each person coming who left some out sends the parts they picked; no list = the whole day
  // (so a part the couple add later counts them too)
  const ask = askParts(),
    all = dayParts().map(x => x.id),
    some = p => Array.isArray(p) && !all.every(id => p.includes(id)),
    withParts = (o, p, coming) =>
      ask && coming && some(p) ? Object.assign(o, { parts: all.filter(id => p.includes(id)) }) : o;
  const ans = {
    members: Object.fromEntries(
      Object.entries(appState.RD.members).map(([k, v]) => [
        k,
        withParts({ coming: v.coming, meal: v.coming ? v.meal : '' }, v.parts, v.coming)
      ])
    ),
    extras: appState.RD.extras.map(x => withParts({ name: x.name.trim(), meal: x.meal }, x.parts, true)),
    allergies: appState.RD.allergies.trim(),
    message: appState.RD.message.trim()
  };
  if (isPerson()) {
    // 021: a member's link answers only for them; the household's plus-ones, allergies and message stay theirs
    delete ans.extras;
    delete ans.allergies;
    delete ans.message;
  }
  let r;
  try {
    const { data, error } = await appState.SB.rpc('rsvp_answer', { p_token: appState.RTOK, p_answer: ans });
    if (error) throw error;
    r = data || { status: 'error' };
  } catch (e) {
    logSafe('rsvp', e);
    r = { status: 'error' };
  }
  RBUSY = false;
  if (r.status === 'ok' || r.status === 'closed') {
    appState.R = r;
    REDIT = false;
    RJUST = r.status === 'ok';
    appState.RD = rsvpDraftFrom(appState.R.invite.answer);
    rsvpRender();
    if (r.status === 'ok') toast(t('rsvpSaved'));
    ($('#rdone') || $('.rclosed'))?.focus();
    return;
  }
  if (r.status === 'unavailable') {
    fatal(t('rsvpUnavailable'));
    return;
  }
  RERR = t(r.status === 'rate_limited' ? 'rsvpRate' : 'rsvpErr');
  rsvpRender();
  $('#rerr')?.focus();
}
function rsvpIcs() {
  const ev = appState.R.event,
    s = new Date(ev.startsAt),
    e = new Date(s.getTime() + 6 * 3600e3),
    f = d => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const tx = v =>
    String(v || '')
      .replace(/[\;,]/g, m => '\\' + m)
      .replace(/\r?\n/g, '\\n');
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Supra//RSVP//EN',
    'BEGIN:VEVENT',
    'UID:supra-' + uid() + uid() + '@supra',
    'DTSTAMP:' + f(new Date()),
    'DTSTART:' + f(s),
    'DTEND:' + f(e),
    'SUMMARY:' + tx(ev.name),
    ev.venue ? 'LOCATION:' + tx(ev.venue) : '',
    ev.mapUrl ? 'URL:' + ev.mapUrl : '',
    'END:VEVENT',
    'END:VCALENDAR'
  ]
    .filter(Boolean)
    .join('\r\n');
  offerFile(fname('.ics'), new Blob([ics], { type: 'text/calendar' }));
}
function rsvpClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.glang) {
    setLang(b.dataset.glang);
    rsvpRender();
    $(`[data-glang="${b.dataset.glang}"]`)?.focus();
    return;
  }
  if (photoClick(b) || guestAlbumClick(b)) return;
  if (b.dataset.xadd !== undefined) {
    appState.RD.extras.push({ name: '', meal: '' });
    rsvpRender();
    $(`[data-xname="${appState.RD.extras.length - 1}"]`)?.focus();
    return;
  }
  if (b.dataset.xdel !== undefined) {
    appState.RD.extras.splice(+b.dataset.xdel, 1);
    rsvpRender();
    ($('[data-xadd]') || $('#rall'))?.focus();
    return;
  }
  if (b.dataset.rchange !== undefined) {
    REDIT = true;
    RERR = '';
    appState.RD = rsvpDraftFrom(appState.R.invite.answer);
    rsvpRender();
    $('#rform input[type=radio]:checked, #rform input[type=radio]')?.focus();
    return;
  }
  if (b.dataset.rcancel !== undefined) {
    REDIT = false;
    RERR = '';
    appState.RD = rsvpDraftFrom(appState.R.invite.answer);
    rsvpRender();
    $('[data-rchange]')?.focus();
    return;
  }
  if (b.dataset.lkopen !== undefined) {
    const L = lookMember()?.look || {};
    LK.open = true;
    LK.msg = '';
    LK.draft = Object.fromEntries(lookRows(L).map(([k]) => [k, L[k] || '']));
    rsvpRender();
    $('.rsw[tabindex="0"]')?.focus();
    return;
  }
  if (b.dataset.lk) {
    LK.draft[b.dataset.lk] = b.dataset.v;
    LK.msg = '';
    rsvpRender();
    $(`[data-lk="${b.dataset.lk}"][data-v="${b.dataset.v}"]`)?.focus();
    return;
  }
  if (b.dataset.lkcancel !== undefined) {
    LK.open = false;
    LK.draft = null;
    LK.msg = '';
    rsvpRender();
    $('[data-lkopen]')?.focus();
    return;
  }
  if (b.dataset.lksave !== undefined) lookSend(Object.fromEntries(Object.entries(LK.draft || {}).filter(([, v]) => v)));
  if (b.dataset.lkreset !== undefined) lookSend({});
  if (b.dataset.rics !== undefined) rsvpIcs();
  if (b.dataset.oget) ownGet(b.dataset.oget);
  if (b.dataset.oshare) ownShare(b.dataset.oshare, false);
  if (b.dataset.ocopy) ownShare(b.dataset.ocopy, true);
}
document.addEventListener('submit', e => {
  if (e.target.id === 'rform') {
    e.preventDefault();
    rsvpSend();
  }
});

export { fmtWhen, rsvpClick, rsvpDraftFrom, rsvpInput, rsvpRender };
