import { UL, appState, esc, isHost, t } from './core.js';
import { P, commit, splitCouple } from './state.js';
import { radios } from './panels.js';
import { fmtDate } from './guest.js';
import { INV } from './invites.js';
/* F2a invitation cards: the couple choose the words of an A6 card (105 × 148 mm) in the Invitations tab and see a
   live preview. The choice lives in the plan (S.event.card: {lang, text}), so it saves and undoes like the rest.
   The card is drawn as SVG at 4 units per millimetre; printing one card per household with its own RSVP QR code
   comes next (F2b). Part of the planner (app.html); see js/README.md. */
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
function cardOf(e) {
  const c = e.card || {};
  return {
    lang: c.lang === 'en' || c.lang === 'ka' ? c.lang : UL() === 'en' ? 'en' : 'ka',
    text: Number.isInteger(c.text) && c.text >= 0 && c.text < TEXTS ? c.text : 0
  };
}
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
function cardWords(c, household) {
  const e = appState.S.event,
    L = c.lang;
  return {
    forLine: household ? inLang(L, 'cardFor', { name: household }) : '',
    top: inLang(L, `cardT${c.text}Top`),
    couple: coupleLine(L),
    bottom: inLang(L, `cardT${c.text}Bottom`),
    date: e.date ? withLang(L, () => fmtDate(e.date)) : '',
    time: e.time || '',
    venue: (e.venue || '').trim(),
    scan: inLang(L, 'cardScan')
  };
}
/* One A6 card as SVG markup (no outer <svg>), viewBox 0 0 420 592. Design "classic": paper, a double gold
   hairline frame, the couple's names in the event's accent colour. */
function cardSVG(c, household) {
  const p = P(),
    w = cardWords(c, household),
    mid = CW / 2,
    serif = 'Noto Serif Display, Noto Serif Georgian, Georgia, serif',
    sans = 'Noto Sans, Noto Sans Georgian, sans-serif',
    txt = (y, s, size, more = '') =>
      s ? `<text x="${mid}" y="${y}" text-anchor="middle" font-size="${size}" ${more}>${esc(s)}</text>` : '',
    diamond = (y, r = 5) =>
      `<path d="M${mid},${y - r} L${mid + r},${y} L${mid},${y + r} L${mid - r},${y} Z" fill="${GOLD}"/>`;
  let s = `<rect width="${CW}" height="${CH}" fill="${PAPER}"/>`;
  s += `<rect x="14" y="14" width="${CW - 28}" height="${CH - 28}" fill="none" stroke="${GOLD}" stroke-width="1.2"/>`;
  s += `<rect x="21" y="21" width="${CW - 42}" height="${CH - 42}" fill="none" stroke="${GOLD}" stroke-width=".5"/>`;
  s += diamond(48);
  s += `<path d="M${mid - 60},48 H${mid - 12} M${mid + 12},48 H${mid + 60}" stroke="${GOLD}" stroke-width=".8"/>`;
  s += `<g font-family="${sans}" fill="${p.ink}">${txt(84, w.forLine, 13, 'letter-spacing=".5" opacity=".75"')}</g>`;
  s += `<g font-family="${serif}" fill="${p.ink}">`;
  s += txt(148, w.top, 19);
  // the names as large as fit in 360 units: Georgian letters are about 0.62 em wide, Latin ones about 0.5 em; at the
  // smallest size a still longer line is squeezed to the width rather than run off the card
  const em = /[Ⴀ-ჿ]/.test(w.couple) ? 0.62 : 0.5,
    want = 360 / (Math.max(8, w.couple.length) * em),
    nameSize = Math.round(Math.max(22, Math.min(42, want)));
  s += txt(
    210,
    w.couple,
    nameSize,
    `fill="${p.accent}"${want < 22 ? ' textLength="360" lengthAdjust="spacingAndGlyphs"' : ''}`
  );
  s += txt(262, w.bottom, 19);
  s += '</g>';
  s +=
    `<path d="M${mid - 70},296 H${mid - 12} M${mid + 12},296 H${mid + 70}" stroke="${GOLD}" stroke-width=".8"/>` +
    diamond(296, 4);
  s += `<g font-family="${serif}" fill="${p.ink}">${txt(340, w.date, 22)}${txt(372, w.time, 18)}</g>`;
  s += `<g font-family="${sans}" fill="${p.ink}">${wrap(w.venue, 34, 2)
    .map((l, i) => txt(404 + i * 20, l, 14))
    .join('')}</g>`;
  // where each household's own answer QR code goes
  s += `<rect x="${mid - 42}" y="448" width="84" height="84" rx="4" fill="none" stroke="${GOLD}" stroke-width="1" stroke-dasharray="4 4"/>`;
  s += `<text x="${mid}" y="495" text-anchor="middle" font-family="${sans}" font-size="13" fill="${GOLD}">QR</text>`;
  s += `<g font-family="${sans}" fill="${p.ink}">${txt(554, w.scan, 11, 'opacity=".75"')}</g>`;
  return s;
}
// The first invitation's household name for the preview, else a sample one.
function sampleHousehold(lang) {
  const first = (INV.list || []).find(i => !i.revoked && i.name);
  return first ? first.name : inLang(lang, 'cardSample');
}

/* ---------- the panel (Invitations tab) ---------- */
function cardPanel() {
  const e = appState.S.event,
    c = cardOf(e),
    hh = sampleHousehold(c.lang),
    w = cardWords(c, hh),
    label = [w.forLine, w.top, w.couple, w.bottom, w.date, w.time, w.venue].filter(Boolean).join('. ');
  let h = `<div class="row"><button type="button" class="btn sm" data-card="back">← ${t('cardBack')}</button></div>`;
  h += `<h3 class="cardh">${t('cardTitle')}</h3><p class="small muted">${t('cardHint')}</p>`;
  if (!e.date || !e.time || !(e.venue || '').trim())
    h += `<p class="notice small">${t('cardNeedInfo')} <button type="button" class="linkbtn" data-panel="event">${t('invOpenEvent')}</button></p>`;
  h += `<figure class="cardprev"><svg viewBox="0 0 ${CW} ${CH}" role="img" aria-label="${esc(t('cardA11y') + ': ' + label)}" xmlns="http://www.w3.org/2000/svg">${cardSVG(c, hh)}</svg></figure>`;
  h += `<div class="field"><span class="lbl" id="card-lang-l">${t('cardLang')}</span>${radios(
    t('cardLang'),
    [
      ['ka', 'ქართული'],
      ['en', 'English']
    ].map(([k, l]) => ({ attr: `data-card-lang="${k}"`, on: c.lang === k, html: l }))
  )}</div>`;
  h += `<div class="field"><span class="lbl">${t('cardWords')}</span>${radios(
    t('cardWords'),
    Array.from({ length: TEXTS }, (_, k) => ({
      attr: `data-card-text="${k}" lang="${c.lang}"`,
      cls: 'chip cardtext',
      on: c.text === k,
      html: `${esc(inLang(c.lang, `cardT${k}Top`))} … ${esc(inLang(c.lang, `cardT${k}Bottom`))}`
    }))
  )}</div>`;
  return h;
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
    setCard({ text: +d.cardText });
    return true;
  }
  return false;
}
export { cardClick, cardOf, cardPanel, cardSVG, cardWords };
