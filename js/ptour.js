/* O3: the planner's guided tour. The first time the planner opens on a device (localStorage supra.ptour), eight short
   steps light up one part at a time: the hall, the layout tools, the Guests, Invitations, Share and Photos tabs, the
   Plan / List switch and the ? button, which brings the tour back (its hint has "Show me around"). A modal <dialog>
   covers the page; a ring with a wide shadow marks the part, the card says what it does. Next / Back, arrow keys,
   Escape or Skip; steps whose part isn't on screen are left out. */
import { $, appState, esc, t } from './core.js';
import { renderTop } from './panels.js';

const STEPS = [
  { k: 1, sel: '#scroller' },
  { k: 2, sel: '#quickadd' },
  { k: 3, sel: '#tab-guests' },
  { k: 4, sel: '#tab-invites' },
  { k: 5, sel: '#tab-share' },
  { k: 6, sel: '#tab-photos' },
  { k: 7, sel: '#viewsw' },
  { k: 8, sel: '#help' }
];
const PT = { i: 0, steps: [] };

function ptourSeen() {
  try {
    return !!localStorage.getItem('supra.ptour');
  } catch (e) {
    return true;
  }
}
function shown(el) {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}
function place() {
  const dlg = $('#ptour'),
    st = PT.steps[PT.i];
  if (!dlg || !st) return;
  const el = document.querySelector(st.sel),
    ring = dlg.querySelector('.ptring'),
    card = dlg.querySelector('.ptcard'),
    W = window.innerWidth,
    H = window.innerHeight,
    r = el.getBoundingClientRect(),
    pad = 6,
    // the plan itself is large: mark the visible part of it
    x0 = Math.max(4, r.left - pad),
    y0 = Math.max(4, r.top - pad),
    x1 = Math.min(W - 4, r.right + pad),
    y1 = Math.min(H - 4, r.bottom + pad);
  Object.assign(ring.style, { left: x0 + 'px', top: y0 + 'px', width: x1 - x0 + 'px', height: y1 - y0 + 'px' });
  const cw = card.offsetWidth,
    ch = card.offsetHeight,
    gap = 12;
  let top;
  if (y1 + gap + ch <= H - 8) top = y1 + gap;
  else if (y0 - gap - ch >= 8) top = y0 - gap - ch;
  else top = Math.max(8, Math.min(H - ch - 8, (y0 + y1) / 2 - ch / 2)); // big parts: the card over their middle
  const left = Math.max(8, Math.min(W - cw - 8, (x0 + x1) / 2 - cw / 2));
  Object.assign(card.style, { left: left + 'px', top: top + 'px' });
}
function draw() {
  const dlg = $('#ptour'),
    st = PT.steps[PT.i],
    n = PT.steps.length,
    last = PT.i === n - 1;
  dlg.innerHTML = `<div class="ptring" aria-hidden="true"></div><div class="ptcard">
  <div class="pttop"><span class="small" id="ptourn">${esc(t('tourStep', { n: PT.i + 1, total: n }))}</span><button type="button" class="linkbtn" data-pt="close">${esc(t('tourSkip'))}</button></div>
  <h2 id="ptourh" tabindex="-1">${esc(t('pt' + st.k + 'H'))}</h2>
  <p>${esc(t('pt' + st.k + 'P'))}</p>
  <div class="ptbtns">${PT.i ? `<button type="button" class="btn" data-pt="back">${esc(t('tourBack'))}</button>` : ''}<button type="button" class="btn primary" data-pt="${last ? 'close' : 'next'}">${esc(t(last ? 'ptDone' : 'tourNext'))}</button></div>
</div>`;
  place();
  $('#ptourh').focus();
}
function startPlannerTour() {
  if ($('#ptour')) return;
  PT.steps = STEPS.filter(s => shown(document.querySelector(s.sel)));
  if (!PT.steps.length) return;
  PT.i = 0;
  try {
    localStorage.setItem('supra.ptour', '1');
    localStorage.setItem('supra.hint', '1'); // the tour says what the one-line hint said
  } catch (e) {}
  appState.hintOpen = false;
  renderTop();
  const dlg = document.createElement('dialog');
  dlg.id = 'ptour';
  dlg.className = 'ptour';
  dlg.setAttribute('aria-labelledby', 'ptourh');
  dlg.setAttribute('aria-describedby', 'ptourn');
  document.body.appendChild(dlg);
  dlg.addEventListener('click', e => {
    const b = e.target.closest('[data-pt]');
    if (!b) return;
    const a = b.dataset.pt;
    if (a === 'close') return dlg.close();
    PT.i = Math.max(0, Math.min(PT.steps.length - 1, PT.i + (a === 'next' ? 1 : -1)));
    draw();
  });
  dlg.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const j = PT.i + (e.key === 'ArrowRight' ? 1 : -1);
    if (j < 0 || j >= PT.steps.length) return;
    e.preventDefault();
    PT.i = j;
    draw();
  });
  dlg.addEventListener('close', () => {
    window.removeEventListener('resize', place);
    dlg.remove();
    $('#help')?.focus();
  });
  window.addEventListener('resize', place);
  dlg.showModal();
  draw();
}

export { ptourSeen, startPlannerTour };
