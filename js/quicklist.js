/* G2: quick list typing. The "Add guests" box reads more than one name per line:
     # Bride's family          a heading: the group for the names under it, and the side when it says bride or groom
     Nino Beridze              one guest
     Giorgi & Ana Kapanadze    two guests of one household (the surname is shared when only the second name has one)
     Levan Lomidze + wife      the guest and their partner, one household (+1, + husband, + მეუღლე … work too)
   parseQuickList() is pure (no state), so the counts under the box and the guests added are the same thing. */
import { $, esc, guessKind, t, tn } from './core.js';

// the same words the import understands for sides (js/import.js sideOf), plus a heading needs only a mention
const sideOf = v => {
  v = String(v || '').toLowerCase();
  return /bride|პატარძ/.test(v) ? 'bride' : /groom|სიძ|ნეფ/.test(v) ? 'groom' : /both|ორივ/.test(v) ? 'both' : '';
};
const PAIR = /\s*(?:&|\s(?:and|და)\s)\s*/i;
const PLUS = /^(.+?)\s*\+\s*(.*)$/;
const words = s => s.split(/\s+/).filter(Boolean);

/* "+ wife" → a woman, "+ husband" → a man; "+1" or "+ მეუღლე" (spouse) → the other kind than the guest's name
   suggests, which is the usual case and is easy to change on the guest's card. */
function partnerKind(label, name) {
  const l = label.toLowerCase();
  if (/wife|ცოლ|girlfriend/.test(l)) return 'f';
  if (/husband|ქმარ|boyfriend/.test(l)) return 'm';
  const k = guessKind(name);
  return k === 'f' ? 'm' : k === 'm' ? 'f' : undefined;
}

/* G3b: text pasted from WhatsApp or Notes. A WhatsApp line "[02/12/2026, 10:31] Nino: Giorgi Beridze" (or
   "02/12/2026, 10:31 - Nino: …") keeps only the message; WhatsApp's own notices are skipped; bullets, checkboxes and
   numbering from Notes or Word lists are dropped. A "#" heading stays a heading. */
const WA =
  /^\[?\d{1,4}[./-]\d{1,2}[./-]\d{1,4},?\s+\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s?[AaPp]\.?[Mm]\.?)?\]?\s*(?:[-–]\s*)?[^:]{1,60}:\s*/;
const WA_NOTE =
  /end-to-end encrypted|<media omitted>|this message was deleted|missing voice call|missed voice call|created group|added you|changed the subject|ეს შეტყობინება წაიშალა/i;
const BULLET = /^(?:[-–—•·*▪◦●○]|\[[ xX✓]?\]|☐|☑|✓|✔|\d{1,3}[.)])\s+/;
function cleanLine(raw) {
  let line = String(raw || '')
    .replace(/[\u200e\u200f\u202a-\u202e]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (WA.test(line)) {
    if (WA_NOTE.test(line)) return '';
    line = line.replace(WA, '');
  }
  if (WA_NOTE.test(line)) return '';
  for (let k = 0; k < 2 && BULLET.test(line); k++) line = line.replace(BULLET, ''); // "- [ ] Nino"
  return line.trim();
}
function parseQuickList(text) {
  const out = [];
  let group = '',
    side = '',
    hh = 0;
  String(text || '')
    .split(/\r?\n/)
    .forEach(raw => {
      const line = cleanLine(raw);
      if (!line) return;
      if (line.startsWith('#')) {
        group = line.replace(/^#+\s*/, '').trim();
        side = sideOf(group);
        return;
      }
      const one = (name, extra) => out.push(Object.assign({ name, group, side }, extra || {}));
      const plus = line.match(PLUS);
      if (plus && plus[1].trim()) {
        const name = plus[1].trim(),
          label = plus[2].trim() || '1',
          h = ++hh;
        one(name, { hh: h });
        one(t('qlPartner', { name, who: /^1$/.test(label) ? t('qlGuest') : label }), {
          hh: h,
          kind: partnerKind(label, name)
        });
        return;
      }
      const parts = line.split(PAIR).filter(Boolean);
      if (parts.length === 2) {
        let [a, b] = parts.map(s => s.trim());
        // "Giorgi & Ana Kapanadze": the first name borrows the surname
        if (words(a).length === 1 && words(b).length > 1) a += ' ' + words(b).slice(1).join(' ');
        const h = ++hh;
        one(a, { hh: h });
        one(b, { hh: h });
        return;
      }
      one(line);
    });
  return out;
}

// "12 guests · Bride's side 5 · Groom's side 7" and the groups, under the box while typing
function quickCounts(list) {
  if (!list.length) return '';
  const by = k => list.reduce((m, r) => (r[k] && (m[r[k]] = (m[r[k]] || 0) + 1), m), {});
  const sides = by('side'),
    groups = by('group');
  const parts = [esc(tn('qlN', list.length))].concat(
    ['bride', 'groom', 'both'].filter(k => sides[k]).map(k => `${esc(t(k))} ${sides[k]}`)
  );
  const g = Object.entries(groups);
  return `<span>${parts.join(' · ')}</span>${g.length ? `<span>${g.map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}</span>` : ''}`;
}
function renderQuickCounts() {
  const box = $('#bulkinfo');
  if (box) box.innerHTML = quickCounts(parseQuickList($('#bulk')?.value));
}

export { parseQuickList, quickCounts, renderQuickCounts };
