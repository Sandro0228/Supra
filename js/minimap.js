import { $, appState, t } from './core.js';
import { geo, withView } from './layout.js';
/* C4 minimap: a small overview of the room in the corner of the planner, shown only while the plan is bigger than
   the view. Tables and floor items are plain shapes; a frame shows the part on screen. Clicking or dragging on it
   moves the view there. A pointer aid only (aria-hidden): keyboard users move with the scroller's arrow keys. */
const MAXW = 180,
  MAXH = 140,
  SHOW = 1.15; // shown when the plan is at least this much larger than the view in either direction
let lastKey = '',
  raf = 0,
  drag = false;
const box = () => $('#minimap');

function shown() {
  const mm = box(),
    svg = $('#plan'),
    sc = $('#scroller');
  if (!mm || !svg || !sc || !svg.dataset.w) return false;
  if (appState.MODE !== 'edit' || appState.guestMode || appState.view === 'list') return false;
  if (matchMedia('(max-width:900px)').matches) return false;
  const b = svg.getBoundingClientRect();
  return b.width > sc.clientWidth * SHOW || b.height > sc.clientHeight * SHOW;
}

/* The room's shapes, rebuilt only when the tables, floor items, selection or viewBox changed. */
function drawMinimap() {
  const mm = box();
  if (!mm) return;
  const on = shown();
  if (mm.hidden === on) mm.hidden = !on;
  if (!on) return;
  const vb = $('#plan').getAttribute('viewBox'),
    S = appState.S,
    sel = appState.sel.kind === 'table' ? appState.sel.t : '';
  const key = withView(
    () =>
      vb +
      '|' +
      t('mmTitle') +
      sel +
      '|' +
      S.tables
        .map(x => [x.id, x.x, x.y, x.rot || 0, x.shape, x.seats.length, x.seats.filter(Boolean).length])
        .join(';') +
      '|' +
      S.venue.map(v => [v.x, v.y, v.w, v.h, v.rot || 0]).join(';')
  );
  if (key !== lastKey) {
    lastKey = key;
    const [x0, y0, W, H] = vb.split(' ').map(Number),
      k = Math.min(MAXW / W, MAXH / H);
    mm.style.width = Math.round(W * k) + 'px';
    mm.style.height = Math.round(H * k) + 'px';
    const body = withView(() => {
      let s = '';
      S.venue.forEach(v => {
        s += `<rect class="mmv" x="${-v.w / 2}" y="${-v.h / 2}" width="${v.w}" height="${v.h}" rx="12" transform="translate(${v.x} ${v.y}) rotate(${v.rot || 0})"/>`;
      });
      S.tables.forEach(x => {
        const g = geo(x),
          full = x.seats.length && x.seats.every(Boolean),
          cls = 'mmt' + (x.id === sel ? ' sel' : full ? ' full' : '');
        if (g.shape.type === 'round') s += `<circle class="${cls}" cx="${x.x}" cy="${x.y}" r="${g.shape.r + 40}"/>`;
        else {
          const w = g.shape.w + 40,
            h = g.shape.h + (x.shape === 'head' ? 40 : 80);
          s += `<rect class="${cls}" x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}" rx="16" transform="translate(${x.x} ${x.y}) rotate(${x.rot || 0})"/>`;
        }
      });
      return s;
    });
    mm.innerHTML = `<svg viewBox="${vb}" preserveAspectRatio="none" aria-hidden="true"><rect class="mmroom" x="${x0}" y="${y0}" width="${W}" height="${H}"/>${body}<rect class="mmview" vector-effect="non-scaling-stroke"/></svg>`;
    mm.title = t('mmTitle');
  }
  placeView();
}

/* The frame around the part of the plan on screen. */
function placeView() {
  const mm = box();
  if (!mm || mm.hidden) return;
  const f = mm.querySelector('.mmview');
  if (!f) return;
  const svg = $('#plan'),
    vb = svg.viewBox.baseVal,
    b = svg.getBoundingClientRect(),
    r = $('#scroller').getBoundingClientRect(),
    u = vb.width / b.width,
    x0 = Math.max(r.left, b.left),
    x1 = Math.min(r.right, b.right),
    y0 = Math.max(r.top, b.top),
    y1 = Math.min(r.bottom, b.bottom);
  f.setAttribute('x', vb.x + (x0 - b.left) * u);
  f.setAttribute('y', vb.y + (y0 - b.top) * u);
  f.setAttribute('width', Math.max(0, x1 - x0) * u);
  f.setAttribute('height', Math.max(0, y1 - y0) * u);
}
/* After a scroll, zoom or window change: show or hide, then move the frame (once per frame). */
function updateMinimap() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const mm = box();
    if (mm && mm.hidden === shown()) drawMinimap();
    else placeView();
  });
}

/* Centres the view on the plan point under the pointer. */
function moveTo(e) {
  const mm = box(),
    m = mm.getBoundingClientRect(),
    svg = $('#plan'),
    vb = svg.viewBox.baseVal,
    b = svg.getBoundingClientRect(),
    sc = $('#scroller'),
    r = sc.getBoundingClientRect(),
    fx = Math.min(1, Math.max(0, (e.clientX - m.left) / m.width)),
    fy = Math.min(1, Math.max(0, (e.clientY - m.top) / m.height));
  if (!vb.width) return;
  sc.scrollLeft += b.left + fx * b.width - (r.left + r.width / 2);
  sc.scrollTop += b.top + fy * b.height - (r.top + r.height / 2);
  placeView();
}
const mmEl = box();
if (mmEl) {
  mmEl.addEventListener('pointerdown', e => {
    if (e.button) return;
    e.preventDefault();
    drag = true;
    mmEl.setPointerCapture?.(e.pointerId);
    mmEl.classList.add('drag');
    moveTo(e);
  });
  mmEl.addEventListener('pointermove', e => drag && moveTo(e));
  const end = () => {
    drag = false;
    mmEl.classList.remove('drag');
  };
  mmEl.addEventListener('pointerup', end);
  mmEl.addEventListener('pointercancel', end);
}
const scEl = $('#scroller');
if (scEl) scEl.addEventListener('scroll', updateMinimap, { passive: true });
window.addEventListener('resize', updateMinimap);

export { drawMinimap, updateMinimap };
