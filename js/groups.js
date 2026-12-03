/* G4: groups suggested from shared surnames. After an import or a pasted list, guests without a group who share a
   surname (compared as a Latin skeleton, so "Beridze" and "ბერიძე" are one family) are offered as groups:
   "Beridze · 8 guests: make them a group?". Once made, the same box offers "Seat by groups" straight away.
   Part of the planner (app.html); see js/README.md. */
import { appState, esc, familyOf, guestsOnly, t, tn } from './core.js';

const MIN = 3; // a couple shares a surname too; three or more is a family worth a group
// Russian and similar women's surnames add -a (Ivanov / Ivanova, Petrovskiy / Petrovskaya): one family.
const root = k => k.replace(/(ov|ev|in)a$/, '$1').replace(/skaia$/, 'ski');
// Latin and Cyrillic only: Georgian has no capitals (toUpperCase would turn it into Mtavruli)
const cap = w => (/^[a-zа-яё]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w);
const surname = name => window.SupraNames?.family?.(name) || '';

/* Families among guests without a group, counting only those that include at least one of `fresh` (the guests just
   added). Pure: reads the plan, changes nothing. [{key, name, ids}], biggest first. */
function suggestGroups(S, fresh) {
  const fams = {};
  guestsOnly(S).forEach(g => {
    if (g.group) return;
    const f = familyOf(g.name);
    if (!f) return;
    const k = root(f);
    (fams[k] = fams[k] || []).push(g);
  });
  const isNew = new Set(fresh || []);
  return Object.entries(fams)
    .filter(([, gs]) => gs.length >= MIN && (!fresh || gs.some(g => isNew.has(g.id))))
    .map(([key, gs]) => {
      // the spelling most of them use; the family's form when someone has it (Ivanov, not Ivanova)
      const n = {};
      gs.forEach(g => {
        const s = surname(g.name);
        n[s] = (n[s] || 0) + 1;
      });
      const best = Object.keys(n).sort((a, b) => n[b] - n[a] || a.length - b.length)[0];
      const short = Object.keys(n).find(s => s.length < best.length && best.startsWith(s));
      return { key, name: cap(short || best), ids: gs.map(g => g.id) };
    })
    .sort((a, b) => b.ids.length - a.ids.length || a.name.localeCompare(b.name));
}

/* appState.groupHint: {fresh: [ids]} while offering groups, {made: n} once made (then "Seat by groups" is offered).
   Set by offerGroups() after an import or paste; cleared by "Not now", by seating, or when nothing is left to offer
   (Undo of the import takes the guests away, and the box with them). */
function offerGroups(fresh) {
  appState.groupHint = suggestGroups(appState.S, fresh).length ? { fresh } : null;
}
function groupHintBox() {
  const h = appState.groupHint;
  if (!h || appState.readOnly) return '';
  const no = `<button type="button" class="btn sm" data-act="gs-no">${esc(t('gsNo'))}</button>`;
  if (h.made)
    return `<div class="confirm gshint" role="region" aria-label="${esc(t('gsTitle'))}"><span>${esc(tn('gsMade', h.made))} ${esc(t('gsSeatQ'))}</span><div class="row"><button type="button" class="btn sm primary" data-act="gs-seat">${esc(t('gsSeat'))}</button>${no}</div></div>`;
  const list = suggestGroups(appState.S, h.fresh);
  if (!list.length) return '';
  const rows = list
    .map(
      f =>
        `<label class="gsfam"><input type="checkbox" name="gsfam" value="${esc(f.key)}" checked> ${esc(tn('gsFam', f.ids.length, { name: f.name }))}</label>`
    )
    .join('');
  return `<div class="confirm gshint" role="region" aria-label="${esc(t('gsTitle'))}"><span>${esc(tn('gsQ', list.length))}</span><div class="gsfams">${rows}</div><div class="row"><button type="button" class="btn sm primary" data-act="gs-yes">${esc(t('gsYes'))}</button>${no}</div></div>`;
}
/* Gives each chosen family its surname as the group. Runs inside commit(); returns how many groups were made. */
function makeGroups(keys) {
  const h = appState.groupHint,
    want = new Set(keys);
  let n = 0;
  suggestGroups(appState.S, h && h.fresh).forEach(f => {
    if (!want.has(f.key)) return;
    f.ids.forEach(id => (appState.S.guests[id].group = f.name));
    n++;
  });
  return n;
}

export { groupHintBox, makeGroups, offerGroups, suggestGroups };
