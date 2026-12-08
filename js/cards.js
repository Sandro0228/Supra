import { $, IMG, NAT, UL, appState, esc, isHost, t, tn } from './core.js';
import { P, commit, splitCouple, toast } from './state.js';
import { PDFLIB, QRLIB, loadScript, logSafe, radios } from './panels.js';
import { fname, offerFile } from './files.js';
import { fmtDate } from './guest.js';
import { INV, invLink } from './invites.js';
import { partsFor, shownParts } from './timetable.js';
import { cardMark, designOk, paywall } from './access.js';
import { PACK_PRICE, packArt, packDesigns, packEmbed, packOf, packOwned } from './packs.js';
import { lookField, lookInput } from './pagelook.js';
/* F2a invitation cards: the couple choose the words of an A6 card (105 × 148 mm) in the Invitations tab and see a
   live preview. The choice lives in the plan (S.event.card: {lang, text}), so it saves and undoes like the rest.
   The card is drawn as SVG at 4 units per millimetre; printing one card per household with its own RSVP QR code
   is F2b, at the end of this file. Part of the planner (app.html); see js/README.md. */
const CW = 420,
  CH = 592,
  TEXTS = 3, // suggested wordings per language: cardT0Top/cardT0Bottom …
  GOLD = '#A57F2E', // hairlines only (design direction A)
  PAPER = '#FFFDF9';

// The card's own language, whatever language the couple use the planner in.
function withLang(lang, fn) {
  const keep = appState.LANG;
  appState.LANG = lang;
  try {
    return fn();
  } finally {
    appState.LANG = keep;
  }
}
const inLang = (lang, key, vars) => withLang(lang, () => t(key, vars));
/* F2c: the couple's own words (text 'own' with top/bottom), the colour of the names and the letters. Colours are
   print colours, not the screen theme; 'event' follows the event's style (palette accent). */
const COLORS = { event: null, wine: '#7B1F3E', green: '#4E6A4C', navy: '#2B3A55', ink: '#2A2326' },
  FONTS = ['serif', 'sans'],
  DESIGNS = ['classic', 'flowers', 'garden', 'arch', 'simple'], // F2d
  OWN_MAX = 60,
  LOCK =
    '<svg class="lockic" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
function cardOf(e) {
  const c = e.card || {},
    line = v => String(v || '').slice(0, OWN_MAX);
  return {
    lang: c.lang === 'en' || c.lang === 'ka' ? c.lang : UL() === 'en' ? 'en' : 'ka',
    text: c.text === 'own' || (Number.isInteger(c.text) && c.text >= 0 && c.text < TEXTS) ? c.text : 0,
    top: line(c.top),
    bottom: line(c.bottom),
    color: c.color in COLORS ? c.color : 'event',
    font: FONTS.includes(c.font) ? c.font : 'serif',
    // P2b: a design the plan doesn't have (chosen before, or a plan refunded) prints as the classic one; the choice
    // itself stays in the plan and comes back with the plan
    design: allDesigns().includes(c.design) && designOk(c.design) ? c.design : 'classic'
  };
}
// the five designs, then each pack's (X1a)
const allDesigns = () => DESIGNS.concat(packDesigns());
// A suggested wording's lines, in the card's language (also the placeholders of the couple's own words).
const suggested = (c, k, pos) => inLang(c.lang, `cardT${k}${pos}`);
// "Nino & Giorgi": the couple's first names (bride first), else the event name split the same way, else as typed.
function coupleLine(lang) {
  const S = appState.S,
    hosts = Object.values(S.guests || {}).filter(isHost),
    first = n =>
      String(n || '')
        .trim()
        .split(/\s+/)[0] || '',
    b = hosts.find(g => g.host === 'bride'),
    g = hosts.find(g => g.host === 'groom');
  let two = b && g ? [first(b.name), first(g.name)] : splitCouple(S.event.name);
  if (!two[0] || !two[1]) return String(S.event.name || '').trim();
  return two.join(inLang(lang, 'cardAnd'));
}
// Splits a line into at most `max` lines of about `n` characters, on spaces.
function wrap(s, n, max) {
  const out = [];
  let cur = '';
  String(s || '')
    .split(/\s+/)
    .filter(Boolean)
    .forEach(w => {
      if (cur && (cur + ' ' + w).length > n) {
        out.push(cur);
        cur = w;
      } else cur = cur ? cur + ' ' + w : w;
    });
  if (cur) out.push(cur);
  if (out.length > max) out.splice(max - 1, out.length, out.slice(max - 1).join(' '));
  return out;
}
/* The words on one card, in reading order (also the preview's accessible name). */
function cardWords(c, household, inv) {
  const e = appState.S.event,
    L = c.lang;
  return {
    forLine: household ? inLang(L, 'cardFor', { name: household }) : '',
    top: c.text === 'own' ? c.top.trim() : suggested(c, c.text, 'Top'),
    couple: coupleLine(L),
    bottom: c.text === 'own' ? c.bottom.trim() : suggested(c, c.text, 'Bottom'),
    date: e.date ? withLang(L, () => fmtDate(e.date)) : '',
    time: e.time || '',
    venue: (e.venue || '').trim(),
    // T1: with a day timetable, one line per part ("15:00  Church ceremony · Sameba Cathedral") replaces the
    // start time and venue
    parts: partsFor(e, inv).map(x =>
      [x.time, [x.name.trim(), x.place.trim()].filter(Boolean).join(' · ')].filter(Boolean).join('  ')
    ),
    scan: inLang(L, 'cardScan')
  };
}
const SERIF = "'Noto Serif Display', 'Noto Serif Georgian', Georgia, serif",
  SANS = "'Noto Sans', 'Noto Sans Georgian', sans-serif",
  QR = { x: CW / 2 - 42, y: 448, s: 84 }; // where the household's answer code goes
/* A drawing from the planner's set (img/*.webp, loaded as data URLs) placed w units wide, inside the card: a nested
   <svg> clips it to the paper without clip-path ids, so several cards can share a page. Skipped if not loaded. */
function pic(k, x, y, w, rot = 0) {
  const n = NAT[k];
  if (!n || !IMG[k]) return '';
  const h = (w * n[1]) / n[0],
    r = rot ? ` transform="rotate(${rot} ${x + w / 2} ${(y + h / 2).toFixed(1)})"` : '';
  return `<svg x="0" y="0" width="${CW}" height="${CH}" viewBox="0 0 ${CW} ${CH}"><image href="${IMG[k]}" x="${x}" y="${y}" width="${w}" height="${h.toFixed(1)}" preserveAspectRatio="none"${r}/></svg>`;
}
/* F2d: the card's picture for each design, behind the same words. Every design keeps the middle (the words, from
   y 74 to 560) clear. Gold, the event's colours and the planner's drawings; no text. */
function cardArt(design, p, embed) {
  const mid = CW / 2,
    diamond = (y, r = 5, fill = GOLD) =>
      `<path d="M${mid},${y - r} L${mid + r},${y} L${mid},${y + r} L${mid - r},${y} Z" fill="${fill}"/>`,
    rule = (y, half, gap, col = GOLD) =>
      `<path d="M${mid - half},${y} H${mid - gap} M${mid + gap},${y} H${mid + half}" stroke="${col}" stroke-width=".8"/>`,
    frame = (inset, col, width) =>
      `<rect x="${inset}" y="${inset}" width="${CW - 2 * inset}" height="${CH - 2 * inset}" fill="none" stroke="${col}" stroke-width="${width}"/>`;
  let s = `<rect width="${CW}" height="${CH}" fill="${PAPER}"/>`;
  if (design === 'flowers') {
    // bouquets peeping in at two corners, a fine frame in the wedding colour
    s += pic('flowers_top', -62, -62, 170) + pic('flowers_top', CW - 108, CH - 108, 170, 180);
    s += `<rect x="16" y="16" width="${CW - 32}" height="${CH - 32}" fill="none" stroke="${p.accent}" stroke-opacity=".55" stroke-width="1"/>`;
    s += rule(296, 64, 10, p.accent) + diamond(296, 3.5, p.accent);
  } else if (design === 'garden') {
    // greenery above the words and between the names and the date; a sage frame
    s += frame(16, p.leaf, 1.1) + frame(22, p.leaf, 0.5);
    s += pic('deco_greenery', mid - 70, 24, 140) + pic('deco_greenery', mid - 56, 278, 112);
  } else if (design === 'arch') {
    // a doorway: two gold arch lines, a keystone, and a fine line on the floor
    const arch = (inset, wd) =>
      `<path d="M${inset},${CH - 20} V${mid} A${mid - inset} ${mid - inset} 0 0 1 ${CW - inset},${mid} V${CH - 20}" fill="none" stroke="${GOLD}" stroke-width="${wd}"/>`;
    s += arch(22, 1.2) + arch(30, 0.5);
    s += `<path d="M22,${CH - 20} H${CW - 22}" stroke="${GOLD}" stroke-width="1.2"/>`;
    s += diamond(22, 6) + rule(296, 60, 10) + diamond(296, 3.5);
  } else if (packOf(design)) {
    s += packArt(design, { CW, CH, GOLD, mid, diamond, rule, frame }, embed);
  } else if (design === 'simple') {
    // one fine line and room to breathe
    s += frame(24, '#2A2326', 0.6) + `<circle cx="${mid}" cy="52" r="2.5" fill="${GOLD}"/>`;
    s += `<path d="M${mid - 24},296 H${mid + 24}" stroke="#2A2326" stroke-width=".6"/>`;
  } else {
    // classic: a double gold hairline frame with diamonds
    s += frame(14, GOLD, 1.2) + frame(21, GOLD, 0.5);
    s += diamond(48) + rule(48, 60, 12);
    s += rule(296, 70, 12) + diamond(296, 4);
  }
  return s;
}
/* One card as a layout: the picture (paper, frame, ornaments) as SVG without text, and the lines of text. The preview
   draws both as SVG; printing draws the picture once and the text on a canvas with the page's own fonts (an SVG
   turned into a picture can't use web fonts). Design "classic": a double gold hairline frame, the couple's names in
   the event's accent colour. Units: 420 × 592, 4 per millimetre. */
function cardLayout(c, household, inv, embed) {
  const p = P(),
    w = cardWords(c, household, inv),
    art = cardArt(c.design, p, embed);
  const texts = [],
    add = (y, s, size, font, more) =>
      s && texts.push(Object.assign({ y, s, size, font, fill: p.ink, alpha: 1, weight: 400 }, more)),
    // the letters of the words around the names (and the names): classic serif or modern sans
    WORDS = c.font === 'sans' ? SANS : SERIF,
    fitLine = (l, size) => (l.length * size * 0.55 > CW - 60 ? CW - 60 : 0);
  add(84, w.forLine, 13, SANS, { alpha: 0.75 });
  add(148, w.top, 19, WORDS, { fit: fitLine(w.top, 19) });
  // the names as large as fit in 360 units: Georgian letters are about 0.62 em wide, Latin ones about 0.5 em; at the
  // smallest size a still longer line is squeezed to the width rather than run off the card
  const em = /[Ⴀ-ჿ]/.test(w.couple) ? 0.62 : 0.5,
    want = 360 / (Math.max(8, w.couple.length) * em);
  add(210, w.couple, Math.round(Math.max(22, Math.min(42, want))), WORDS, {
    fill: COLORS[c.color] || p.accent,
    fit: want < 22 ? 360 : 0,
    weight: c.font === 'sans' ? 500 : 400
  });
  add(262, w.bottom, 19, WORDS, { fit: fitLine(w.bottom, 19) });
  add(340, w.date, 22, WORDS);
  if (w.parts.length) {
    // up to six lines between the date (340) and the code (448)
    const n = w.parts.length,
      size = n <= 3 ? 14 : n === 4 ? 13 : 12,
      gap = n <= 3 ? 24 : n === 4 ? 20 : 15;
    w.parts.forEach((l, i) =>
      add(372 + i * gap, l, size, SANS, { fit: l.length * size * 0.55 > CW - 60 ? CW - 60 : 0 })
    );
  } else {
    add(372, w.time, 18, WORDS);
    wrap(w.venue, 34, 2).forEach((l, i) => add(404 + i * 20, l, 14, SANS));
  }
  add(554, w.scan, 11, SANS, { alpha: 0.75 });
  // P2b: free cards carry a small mark under the QR code
  if (cardMark()) add(580, inLang(c.lang, 'cardMark'), 9, SANS, { alpha: 0.55 });
  return { art, texts };
}
/* The preview as SVG markup (no outer <svg>), viewBox 0 0 420 592; without a QR code, its place is marked. */
function cardSVG(c, household, inv) {
  const { art, texts } = cardLayout(c, household, inv);
  return (
    art +
    `<rect x="${QR.x}" y="${QR.y}" width="${QR.s}" height="${QR.s}" rx="4" fill="none" stroke="${GOLD}" stroke-width="1" stroke-dasharray="4 4"/>` +
    `<text x="${CW / 2}" y="${QR.y + 47}" text-anchor="middle" font-family="${SANS}" font-size="13" fill="${GOLD}">QR</text>` +
    texts
      .map(
        x =>
          `<text x="${CW / 2}" y="${x.y}" text-anchor="middle" font-family="${esc(x.font)}" font-size="${x.size}"${x.weight !== 400 ? ` font-weight="${x.weight}"` : ''} fill="${x.fill}"${x.alpha < 1 ? ` opacity="${x.alpha}"` : ''}${x.fit ? ` textLength="${x.fit}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(x.s)}</text>`
      )
      .join('')
  );
}
// The preview shows the first invitation (its name and, when the couple decide, its parts), else a sample household.
const firstInvite = () => (INV.list || []).find(i => !i.revoked && i.name) || null;
const sampleHousehold = lang => firstInvite()?.name || inLang(lang, 'cardSample');

/* X1a: under the designs, each pack the wedding doesn't have yet: what it is and its price */
function packNote() {
  const out = [...new Set(packDesigns().map(k => packOf(k)))].filter(pk => !packOwned(pk.id));
  return out
    .map(
      pk =>
        `<p class="small muted packnote">${esc(tn('cardPackNote', pk.designs.length, { pack: t('pack_' + pk.id), p: PACK_PRICE }))} <button type="button" class="linkbtn" data-getplan="pack:${esc(pk.id)}">${esc(t('cardPackSee'))}</button></p>`
    )
    .join('');
}

/* ---------- the panel (Invitations tab) ---------- */
function cardPanel() {
  const e = appState.S.event,
    c = cardOf(e),
    hh = sampleHousehold(c.lang),
    inv = firstInvite(),
    w = cardWords(c, hh, inv),
    label = [w.forLine, w.top, w.couple, w.bottom, w.date, ...(w.parts.length ? w.parts : [w.time, w.venue])]
      .filter(Boolean)
      .join('. ');
  let h = `<div class="row"><button type="button" class="btn sm" data-card="back">← ${t('cardBack')}</button></div>`;
  h += `<h3 class="cardh">${t('cardTitle')}</h3><p class="small muted">${t('cardHint')}</p>`;
  if (!e.date || (!shownParts(e).length && (!e.time || !(e.venue || '').trim())))
    h += `<p class="notice small">${t('cardNeedInfo')} <button type="button" class="linkbtn" data-panel="event">${t('invOpenEvent')}</button></p>`;
  h += `<figure class="cardprev"><svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${esc(t('cardA11y') + ': ' + label)}" xmlns="http://www.w3.org/2000/svg">${cardSVG(c, hh, inv)}</svg></figure>`;
  h += `<div class="field"><span class="lbl">${t('cardDesign')}</span>${radios(
    t('cardDesign'),
    allDesigns().map(k => {
      const pk = packOf(k),
        ok = designOk(k),
        name = t('cardDesign_' + k),
        pn = pk ? t('pack_' + pk.id) : '';
      return {
        attr: `data-card-design="${k}"`,
        cls: 'chip carddesign' + (pk ? ' pack' : '') + (ok ? '' : ' locked'),
        on: c.design === k,
        // P2b: designs the plan doesn't have stay visible with a lock; choosing one opens the plans panel. X1a: a
        // pack's designs say which pack they come from
        label: ok
          ? pk
            ? t('cardInPack', { name, pack: pn })
            : ''
          : t(pk ? 'cardLockedPack' : 'cardLocked', { name, pack: pn }),
        html: `<svg viewBox="0 0 ${CW} ${CH}" width="46" height="65" aria-hidden="true" focusable="false">${cardArt(k, P())}</svg>${ok ? '' : LOCK}<span>${esc(name)}</span>${pk ? `<span class="packtag">${esc(pn)}</span>` : ''}`
      };
    })
  )}${packNote()}${lookField(c)}${cardMark() ? `<p class="small muted">${t('cardMarkNote')} <button type="button" class="linkbtn" data-getplan="designs">${esc(t('lockSee', { plan: t('plStd') }))}</button></p>` : ''}</div>`;
  h += `<div class="field"><span class="lbl" id="card-lang-l">${t('cardLang')}</span>${radios(
    t('cardLang'),
    [
      ['ka', 'ქართული'],
      ['en', 'English']
    ].map(([k, l]) => ({ attr: `data-card-lang="${k}"`, on: c.lang === k, html: l }))
  )}</div>`;
  h += `<div class="field"><span class="lbl">${t('cardWords')}</span>${radios(t('cardWords'), [
    ...Array.from({ length: TEXTS }, (_, k) => ({
      attr: `data-card-text="${k}" lang="${c.lang}"`,
      cls: 'chip cardtext',
      on: c.text === k,
      html: `${esc(suggested(c, k, 'Top'))} … ${esc(suggested(c, k, 'Bottom'))}`
    })),
    { attr: 'data-card-text="own"', cls: 'chip cardtext', on: c.text === 'own', html: esc(t('cardOwn')) }
  ])}</div>`;
  if (c.text === 'own') {
    const k = 0;
    h += `<div class="field cardown"><label class="field"><span class="lbl">${t('cardOwnTop')}</span><input id="card-top" class="inp" maxlength="${OWN_MAX}" lang="${c.lang}" value="${esc(c.top)}" placeholder="${esc(suggested(c, k, 'Top'))}"></label>
      <label class="field"><span class="lbl">${t('cardOwnBottom')}</span><input id="card-bottom" class="inp" maxlength="${OWN_MAX}" lang="${c.lang}" value="${esc(c.bottom)}" placeholder="${esc(suggested(c, k, 'Bottom'))}"></label></div>`;
  }
  h += `<div class="field"><span class="lbl">${t('cardColor')}</span>${radios(
    t('cardColor'),
    Object.keys(COLORS).map(k => ({
      attr: `data-card-color="${k}"`,
      cls: 'chip cardcol',
      on: c.color === k,
      html: `<span class="dot" style="background:${COLORS[k] || P().accent}" aria-hidden="true"></span>${esc(t('cardCol_' + k))}`
    }))
  )}</div>`;
  h += `<div class="field"><span class="lbl">${t('cardFont')}</span>${radios(
    t('cardFont'),
    FONTS.map(k => ({
      attr: `data-card-font="${k}"`,
      cls: `chip cardfont cf-${k}`,
      on: c.font === k,
      html: esc(t('cardFont_' + k))
    }))
  )}</div>`;
  return h + printSection();
}
/* F2b: one card per invitation (household), each with its name and its own answer code. */
function printSection() {
  let h = `<section class="cardprint" aria-labelledby="cp-h"><h4 id="cp-h">${t('cardPrint')}</h4>`;
  if (!INV.list) return h + `<p class="small muted" role="status">${t('invLoading')}</p></section>`;
  const L = liveInvites(),
    dis = PRINT.busy ? ' disabled aria-busy="true"' : '';
  if (!L.length)
    return (
      h +
      `<p class="small muted">${t('cardNoInv')}</p><div class="row"><button type="button" class="btn" data-card="back">${t('cardBack')}</button></div></section>`
    );
  h += `<p class="small muted">${esc(tn('cardPrintN', L.length))}</p>`;
  h += `<div class="row"><button type="button" class="btn primary" data-card="pdf4"${dis}>${t('cardPdf4')}</button></div>`;
  h += `<p class="small muted">${t('cardPdf4Hint')}</p>`;
  h += `<div class="row"><button type="button" class="btn" data-card="pdf1"${dis}>${t('cardPdf1')}</button></div>`;
  h += `<div class="field"><label class="lbl" for="card-hh">${t('cardPng')}</label><div class="row cardpng"><select id="card-hh" class="inp">${L.map(
    i => `<option value="${esc(i.id)}"${i.id === PRINT.hh ? ' selected' : ''}>${esc(i.name || '')}</option>`
  ).join('')}</select><button type="button" class="btn" data-card="png"${dis}>${t('cardPngBtn')}</button></div></div>`;
  h += `<p id="card-prog" class="small muted" role="status" aria-live="polite">${esc(PRINT.msg)}</p></section>`;
  return h;
}
const PRINT = { busy: false, msg: '', hh: '' }; // only this file changes it
const liveInvites = () => (INV.list || []).filter(i => !i.revoked);
function setMsg(m) {
  PRINT.msg = m;
  const el = $('#card-prog');
  if (el) el.textContent = m;
}
function setBusy(on) {
  PRINT.busy = on;
  document.querySelectorAll('[data-card=pdf4],[data-card=pdf1],[data-card=png]').forEach(b => {
    b.disabled = on;
    if (on) b.setAttribute('aria-busy', 'true');
    else b.removeAttribute('aria-busy');
  });
}
const loadImg = src =>
  new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = no;
    im.src = src;
  });
// The household's answer link as a QR code (the same library as the guest-link QR in the Share tab).
function qrCanvas(text, px) {
  const box = document.createElement('div');
  new window.QRCode(box, {
    text,
    width: px,
    height: px,
    colorDark: '#24302A',
    colorLight: '#FFFFFF',
    correctLevel: window.QRCode.CorrectLevel.M
  });
  return box.querySelector('canvas');
}
/* Draws one household's card at S pixels per unit; `art` is the card's picture, drawn once per print. */
function drawCard(x, art, c, inv, S) {
  const { texts } = cardLayout(c, inv.name || '', inv);
  x.drawImage(art, 0, 0, CW * S, CH * S);
  x.textAlign = 'center';
  texts.forEach(l => {
    x.globalAlpha = l.alpha;
    x.fillStyle = l.fill;
    x.font = `${l.weight} ${l.size * S}px ${l.font}`;
    x.fillText(l.s, (CW / 2) * S, l.y * S, (l.fit || CW - 60) * S);
  });
  x.globalAlpha = 1;
  const q = qrCanvas(invLink(inv), Math.round(QR.s * S));
  if (q) x.drawImage(q, QR.x * S, QR.y * S, QR.s * S, QR.s * S);
}
async function printCards(kind) {
  if (PRINT.busy) return;
  const L = liveInvites().filter(i => kind !== 'png' || i.id === ($('#card-hh')?.value || PRINT.hh));
  if (!L.length) return;
  const c = cardOf(appState.S.event);
  setBusy(true);
  try {
    await loadScript(QRLIB);
    if (kind !== 'png') await loadScript(PDFLIB);
    // a4: four cards on an A4 sheet at 300 dpi (2480 × 3508); a6 and png: one card at 1260 × 1776 (about 300 dpi)
    // X1b: a picture design goes into the printed card as data
    await packEmbed(c.design);
    const S = kind === 'a4' ? 2480 / 2 / CW : 3,
      art = await loadImg(
        'data:image/svg+xml;charset=utf-8,' +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CW} ${CH}" width="${CW * S}" height="${CH * S}">${cardLayout(c, '', null, true).art}</svg>`
          )
      );
    if (document.fonts?.load)
      await Promise.all(
        L.slice(0, 1)
          .flatMap(i => cardLayout(c, i.name || '', i).texts)
          .map(l => document.fonts.load(`${l.weight} ${l.size * S}px ${l.font}`, l.s).catch(() => {}))
      );
    const one = document.createElement('canvas');
    one.width = Math.round(CW * S);
    one.height = Math.round(CH * S);
    const ox = one.getContext('2d');
    if (kind === 'png') {
      drawCard(ox, art, c, L[0], S);
      const b = await new Promise(ok => one.toBlob(ok, 'image/png'));
      offerFile(fname('-' + (L[0].name || t('cardFile')).replace(/[^\p{L}\p{N}]+/gu, '-') + '.png'), b);
      setMsg(t('cardPngDone', { name: L[0].name || '' }));
      return;
    }
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: kind, compress: true });
    let sheet = null,
      sx = null;
    for (let k = 0; k < L.length; k++) {
      setMsg(t('cardProg', { a: k + 1, b: L.length }));
      await new Promise(r => setTimeout(r)); // let the progress line show
      ox.clearRect(0, 0, one.width, one.height);
      drawCard(ox, art, c, L[k], S);
      if (kind === 'a6') {
        if (k) doc.addPage('a6', 'portrait');
        doc.addImage(one.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 105, 148, undefined, 'FAST');
        continue;
      }
      // four to a sheet, two by two, with light cut lines between them
      const pos = k % 4;
      if (!pos) {
        sheet = document.createElement('canvas');
        sheet.width = 2480;
        sheet.height = 3508;
        sx = sheet.getContext('2d');
        sx.fillStyle = '#FFFFFF';
        sx.fillRect(0, 0, 2480, 3508);
      }
      sx.drawImage(one, (pos % 2) * 1240, Math.floor(pos / 2) * 1754);
      if (pos === 3 || k === L.length - 1) {
        sx.strokeStyle = '#BBBBBB';
        sx.lineWidth = 2;
        sx.setLineDash([18, 14]);
        sx.beginPath();
        sx.moveTo(1240, 0);
        sx.lineTo(1240, 3508);
        sx.moveTo(0, 1754);
        sx.lineTo(2480, 1754);
        sx.stroke();
        if (k > 3) doc.addPage('a4', 'portrait');
        doc.addImage(sheet.toDataURL('image/jpeg', 0.9), 'JPEG', 0, 0, 210, 297, undefined, 'FAST');
      }
    }
    doc.setProperties({ title: t('cardTitle') + ' · ' + (appState.S.event.name || ''), creator: 'Supra' });
    offerFile(fname('-' + t('cardFile') + '.pdf'), doc.output('blob'));
    setMsg(tn('cardPdfDone', L.length));
  } catch (e) {
    logSafe('cards', e);
    setMsg('');
    toast(t('pdfFail'));
  } finally {
    setBusy(false);
  }
}
function setCard(change) {
  commit(() => {
    appState.S.event.card = Object.assign(cardOf(appState.S.event), change);
  });
}
/* Clicks in the panel; true when handled. */
function cardClick(b) {
  const d = b.dataset;
  if (d.card === 'open' || d.card === 'back') {
    appState.cardOpen = d.card === 'open';
    return 'refocus';
  }
  if (d.cardLang) {
    setCard({ lang: d.cardLang });
    return true;
  }
  if (d.cardText != null) {
    const own = d.cardText === 'own',
      c = cardOf(appState.S.event);
    // the couple's own words start from the wording they had chosen, so they only change what they want
    setCard(
      own
        ? {
            text: 'own',
            top: c.top || suggested(c, c.text === 'own' ? 0 : c.text, 'Top'),
            bottom: c.bottom || suggested(c, c.text === 'own' ? 0 : c.text, 'Bottom')
          }
        : { text: +d.cardText }
    );
    if (own) $('#card-top')?.focus();
    return true;
  }
  if (d.cardColor) {
    setCard({ color: d.cardColor });
    return true;
  }
  if (d.cardFont) {
    setCard({ font: d.cardFont });
    return true;
  }
  if (d.cardDesign) {
    const pk = packOf(d.cardDesign);
    if (!designOk(d.cardDesign)) paywall(pk ? 'pack:' + pk.id : 'designs');
    else setCard({ design: d.cardDesign });
    return true;
  }
  if (d.card === 'pdf4' || d.card === 'pdf1' || d.card === 'png') {
    PRINT.hh = $('#card-hh')?.value || PRINT.hh;
    printCards(d.card === 'pdf4' ? 'a4' : d.card === 'pdf1' ? 'a6' : 'png');
    return true;
  }
  return false;
}
/* The couple's own words: the preview follows each letter; the plan changes (one undo step) when the field is left. */
function cardInput(e) {
  if (lookInput(e)) return true;
  const el = e.target;
  if (el.id !== 'card-top' && el.id !== 'card-bottom') return false;
  const key = el.id === 'card-top' ? 'top' : 'bottom',
    v = el.value.slice(0, OWN_MAX);
  if (e.type === 'change') {
    if (cardOf(appState.S.event)[key] !== v) setCard({ [key]: v }); // the redraw keeps focus where it went
    return true;
  }
  const c = Object.assign(cardOf(appState.S.event), { [key]: v }),
    svg = document.querySelector('.cardprev > svg'),
    inv = firstInvite();
  if (svg) svg.innerHTML = cardSVG(c, sampleHousehold(c.lang), inv);
  return true;
}
export { cardArt, cardClick, cardInput, cardOf, cardPanel, cardSVG, cardWords };
