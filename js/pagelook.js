import { appState, esc, t } from './core.js';
import { P, commit } from './state.js';
import { designOk } from './access.js';
import { packOf } from './packs.js';
import { cardArt, cardOf } from './cards.js';
/* X1c: the guests' pages (the invitation page /r and the find-my-seat page /e) wear the invitation card's design
   from a design pack: the top of the card, with its corners, behind the date and the couple's names. The couple
   turn it on under the card designs (S.event.pageLook); guests learn it from page_look(token) (migration 027,
   appState.PLOOK), which answers only while the wedding owns the pack, so a guest never sees a lock. The organiser's
   preview follows the plan and the plan's own access. */
const CW = 420,
  CH = 592;

// The look the plan asks for, if the wedding has its pack (the planner, and the organiser's preview).
function planLook(e) {
  const d = e && cardOf(e).design;
  return e?.pageLook === true && packOf(d) && designOk(d) ? d : null;
}
// The design to wear on this page, or null.
function pageDesign() {
  if (appState.MODE === 'edit') return planLook(appState.S?.event);
  const d = appState.PLOOK;
  return typeof d === 'string' && packOf(d) ? d : null;
}
// The card's picture as a CSS url(): a painted design's file, or a drawn one as SVG data
function lookUrl(d) {
  const pk = packOf(d);
  if (pk.art) return `url("/art/packs/${pk.id}/${d}.webp")`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${CW} ${CH}" width="${CW}" height="${CH}">${cardArt(d, P())}</svg>`;
  return `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
}
/* The page's heading (date, names, …) on the card's top when the wedding has a look, else as it was. */
function lookHead(inner) {
  const d = pageDesign();
  if (!d) return inner;
  return `<div class="plook" data-look="${esc(d)}" style="--look:${esc(lookUrl(d))}">${inner}</div>`;
}

/* Under the card designs: use this design on the guests' pages too (only for a pack design the wedding has). */
function lookField(c) {
  if (!packOf(c.design) || !designOk(c.design)) return '';
  const on = appState.S.event.pageLook === true;
  return `<div class="field lookfield"><label class="check"><input type="checkbox" id="card-pagelook"${on ? ' checked' : ''} aria-describedby="card-pagelook-hint"> ${esc(t('lookUse', { name: t('cardDesign_' + c.design) }))}</label>
    <p class="small muted" id="card-pagelook-hint">${esc(t('lookHint'))}</p></div>`;
}
function lookInput(e) {
  if (e.target.id !== 'card-pagelook' || e.type !== 'change') return false;
  const on = e.target.checked;
  commit(() => {
    if (on) appState.S.event.pageLook = true;
    else delete appState.S.event.pageLook;
  });
  return true;
}

export { lookField, lookHead, lookInput, pageDesign, planLook };
