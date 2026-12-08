import { appState } from './core.js';
/* X1a design packs (docs/PLANS_V2.md): a few card designs sold together for one wedding (19 ₾; a `design_pack`
   entitlement whose item is the pack's id), all included in Pro. What a wedding has comes from 018's
   features.packs: a list of pack ids, or 'all'. Unknown (older database) = everything, like the other features.
   Names are i18n keys pack_<id>; each design's name is cardDesign_<design>. Keep the ids in step with the grants
   (supra_grant(event, 'design_pack', …, '<id>')) and the pricing page. */
const PACK_PRICE = 19;
// art: the designs are pictures of the whole card (art/packs/<id>/<design>.webp, X1b, docs/ART.md), else drawn in code
const PACKS = [
  { id: 'kartuli', designs: ['vine', 'ornament', 'pomegranate'] },
  { id: 'saperavi', designs: ['vineyard', 'rtveli', 'balcony'], art: true }
];
const packOf = design => PACKS.find(p => p.designs.includes(design)) || null;
function packOwned(id) {
  const f = appState.ACCESS?.features;
  if (!f) return true;
  return f.packs === 'all' || (Array.isArray(f.packs) && f.packs.includes(id));
}
const packDesigns = () => PACKS.flatMap(p => p.designs);

/* Picture designs (X1b): on screen the card shows the file itself (the browser caches it, and a page holds only its
   short address); a printed card is drawn from an SVG turned into a picture, which can't fetch files, so printing
   embeds the picture as a data URL first (packEmbed). Pictures are fetched only in the card designer and printing. */
const artUrl = design => {
  const pk = packOf(design);
  return pk && pk.art ? `/art/packs/${pk.id}/${design}.webp` : null;
};
const EMBED = {};
async function packEmbed(design) {
  const u = artUrl(design);
  if (!u || EMBED[design]) return;
  const r = await fetch(u);
  if (!r.ok) throw new Error('pack picture ' + r.status);
  const b = await r.blob();
  EMBED[design] = await new Promise((ok, no) => {
    const f = new FileReader();
    f.onload = () => ok(f.result);
    f.onerror = () => no(f.error);
    f.readAsDataURL(b);
  });
}

/* X1a the "Kartuli" pack, drawn in code like F2d: the vine (ვაზი) climbing both edges with grapes,
   the ornament (a borjgali rosette and bands of Georgian lozenges) and pomegranates (ბროწეული) at the corners. They
   keep the same clear middle as the other designs (cards.js); Saperavi wine, leaf green and gold. */
const WINE = '#7B1F3E',
  VINE = '#5E7A4E',
  STEM = '#6B4F3A';
const r1 = v => Math.round(v * 10) / 10;
function leaf(x, y, size, ang, fill) {
  // a vine leaf: three rounded lobes and a vein, pointing at `ang` degrees
  const s = size / 10;
  return `<g transform="translate(${r1(x)} ${r1(y)}) rotate(${r1(ang)}) scale(${r1(s * 10) / 10})"><path d="M0,0 C3,-2 6,-7 4,-11 C7,-11 10,-8 9,-5 C12,-6 14,-2 11,1 C13,3 12,7 8,6 C9,9 6,12 3,10 C2,7 1,3 0,0 Z" fill="${fill}"/><path d="M0,0 L8,-3 M3,-1 L5,-8 M5,0 L10,2" stroke="#FFFDF9" stroke-opacity=".55" stroke-width=".5" fill="none"/></g>`;
}
function grapes(x, y, r, n = 3) {
  // a bunch hanging down from (x, y): rows of n, n-1 … berries
  let s = `<path d="M${x},${y - r * 1.6} q${r * 0.6},-${r} ${r * 1.4},-${r * 1.2}" stroke="${STEM}" stroke-width="1" fill="none"/>`;
  for (let row = 0; row < n; row++)
    for (let i = 0; i < n - row; i++) {
      const cx = x + (i - (n - row - 1) / 2) * r * 1.7,
        cy = y + row * r * 1.5;
      s += `<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r}" fill="${WINE}" fill-opacity="${row % 2 ? 0.85 : 1}"/><circle cx="${r1(cx - r * 0.35)}" cy="${r1(cy - r * 0.35)}" r="${r1(r * 0.28)}" fill="#FFFDF9" fill-opacity=".45"/>`;
    }
  return s;
}
function borjgali(cx, cy, r, fill) {
  // seven arms turning around the middle
  let s = '';
  for (let i = 0; i < 7; i++) {
    const a = (i * 2 * Math.PI) / 7,
      pt = (rr, da) => `${r1(cx + rr * Math.cos(a + da))},${r1(cy + rr * Math.sin(a + da))}`;
    s += `<path d="M${pt(r * 0.18, 0)} Q${pt(r * 0.7, 0.15)} ${pt(r, 0.9)} Q${pt(r * 0.55, 0.55)} ${pt(r * 0.18, 0.9)} Z" fill="${fill}"/>`;
  }
  return s + `<circle cx="${cx}" cy="${cy}" r="${r1(r * 0.2)}" fill="${fill}"/>`;
}
function lozenges(y, from, to, h, col) {
  // a band of linked lozenges with a dot in each, as on Georgian stone carving
  const n = Math.max(2, Math.round((to - from) / (h * 1.6))),
    w = (to - from) / n;
  let s = `<path d="M${from},${y - h / 2 - 3} H${to} M${from},${y + h / 2 + 3} H${to}" stroke="${col}" stroke-width=".6"/>`;
  for (let i = 0; i < n; i++) {
    const x = from + w * i + w / 2;
    s += `<path d="M${r1(x - w / 2)},${y} L${r1(x)},${y - h / 2} L${r1(x + w / 2)},${y} L${r1(x)},${y + h / 2} Z" fill="none" stroke="${col}" stroke-width=".9"/><circle cx="${r1(x)}" cy="${y}" r="1.4" fill="${col}"/>`;
  }
  return s;
}
function pomegranate(x, y, r, flip = 1) {
  // a round fruit with a crown, a light on it and two leaves
  const c = `M${r1(x - r * 0.35)},${r1(y - r * 0.85)} l${r1(r * 0.12)},-${r1(r * 0.4)} l${r1(r * 0.12)},${r1(r * 0.25)} l${r1(r * 0.11)},-${r1(r * 0.3)} l${r1(r * 0.11)},${r1(r * 0.3)} l${r1(r * 0.12)},-${r1(r * 0.25)} l${r1(r * 0.12)},${r1(r * 0.4)} Z`;
  // pomegranate leaves are slim: a pointed oval with a middle vein
  const slim = (lx, ly, len, ang) =>
    `<g transform="translate(${r1(lx)} ${r1(ly)}) rotate(${ang})"><path d="M0,0 Q${r1(len / 2)},-${r1(len / 4)} ${r1(len)},0 Q${r1(len / 2)},${r1(len / 4)} 0,0 Z" fill="${VINE}"/><path d="M1,0 H${r1(len - 2)}" stroke="#FFFDF9" stroke-opacity=".5" stroke-width=".5"/></g>`;
  return (
    slim(x + flip * r * 0.1, y - r * 0.95, r * 1.3, flip > 0 ? -40 : 220) +
    slim(x - flip * r * 0.1, y - r * 0.95, r * 1.1, flip > 0 ? 200 : -20) +
    `<path d="${c}" fill="#8E2433"/><circle cx="${x}" cy="${y}" r="${r}" fill="#A3303A"/><ellipse cx="${r1(x - r * 0.35)}" cy="${r1(y - r * 0.35)}" rx="${r1(r * 0.28)}" ry="${r1(r * 0.18)}" fill="#FFFDF9" fill-opacity=".35" transform="rotate(-35 ${r1(x - r * 0.35)} ${r1(y - r * 0.35)})"/>`
  );
}
/* The picture of a pack's design (cards.js cardArt passes the card's size and its own helpers). */
function packArt(design, { CW, CH, GOLD, mid, diamond, rule, frame }, embed) {
  let s = '';
  const u = artUrl(design);
  if (u) {
    const src = embed ? EMBED[design] : u;
    return src ? `<image href="${src}" x="0" y="0" width="${CW}" height="${CH}" preserveAspectRatio="none"/>` : '';
  }
  if (design === 'vine') {
    // a stem winding up each edge, leaves turning out, grapes at the top corners and between the words
    const side = (x0, dir) => {
      let d = `M${x0},${CH - 30}`,
        out = '';
      for (let y = CH - 30, i = 0; y > 40; y -= 46, i++) {
        const sway = (i % 2 ? 8 : -8) * dir;
        d += ` Q${x0 + sway},${y - 23} ${x0},${y - 46}`;
        out += leaf(x0 + sway * 0.6, y - 23, 13, dir > 0 ? (i % 2 ? -40 : 220) : i % 2 ? 140 : -40, VINE);
      }
      return `<path d="${d}" stroke="${STEM}" stroke-width="1.3" fill="none"/>` + out;
    };
    s += side(20, 1) + side(CW - 20, -1);
    s += grapes(38, 30, 4.2) + grapes(CW - 38, 30, 4.2);
    s += leaf(mid - 26, 44, 15, 200, VINE) + leaf(mid + 26, 44, 15, -20, VINE) + grapes(mid, 50, 3.4, 3);
    s += rule(296, 58, 14, VINE) + leaf(mid - 8, 296, 9, 180, VINE) + leaf(mid + 8, 296, 9, 0, VINE);
  } else if (design === 'ornament') {
    // a borjgali above the words, bands of lozenges at the top and bottom, a fine double frame
    s += frame(12, GOLD, 1) + frame(17, WINE, 0.5);
    s += lozenges(30, 30, mid - 34, 10, GOLD) + lozenges(30, mid + 34, CW - 30, 10, GOLD);
    s += borjgali(mid, 32, 17, WINE);
    s += lozenges(CH - 28, 30, 120, 8, GOLD) + lozenges(CH - 28, CW - 120, CW - 30, 8, GOLD);
    s += rule(296, 62, 14) + borjgali(mid, 296, 7, GOLD);
  } else {
    // pomegranates at the four corners, a wine and gold frame, a wine diamond between the words
    s += frame(16, WINE, 0.9) + frame(21, GOLD, 0.5);
    s += pomegranate(46, 50, 17, 1) + pomegranate(CW - 46, 50, 17, -1);
    s += pomegranate(46, CH - 40, 12, 1) + pomegranate(CW - 46, CH - 40, 12, -1);
    s += rule(296, 64, 16, WINE) + diamond(296, 3.5, WINE);
  }
  return s;
}

export { PACKS, PACK_PRICE, packArt, packDesigns, packEmbed, packOf, packOwned };
