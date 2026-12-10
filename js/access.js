import { appState, esc, guestsOnly, t, tn } from './core.js';
import { modal } from './files.js';
import { PACKS, PACK_PRICE, packOf, packOwned } from './packs.js';
import { payButton, payOn } from './pay.js';
/* Plans (migration 011): a free event seats up to 40 guests; an event pass or Pro removes the limit. The planner
   stops new guests past the limit (commit() in state.js undoes the step and opens the "get the pass" panel); the
   server refuses publishing and invitations for a free event above it. Editing, saving and guests added by RSVP
   answers are never blocked, so nobody loses work. Part of the planner (app.html); see js/README.md. */

const FREE_LIMIT = 40;
// Plans v2 (docs/PLANS_V2.md): paid once per wedding. Keep in step with dash.js, pricing.html and the SQL comments.
const STANDARD_PRICE = 79,
  PRO_PRICE = 99,
  PHOTOS_PRICE = 69,
  // photo wall add-ons (PH4b): keep the album 3 more months, 2,000 or 4,000 more photos
  EXTEND_PRICE = 19,
  MORE2_PRICE = 29,
  MORE4_PRICE = 49;
const PASS_PRICE = STANDARD_PRICE; // 011's event pass is Standard

// appState.ACCESS = {plan: 'free'|'pass'|'pro', limit, guests}. Unknown (older database, network) = no limit.
async function loadAccess() {
  appState.ACCESS = null;
  if (!appState.SB || !appState.ROW) return;
  try {
    const { data, error } = await appState.SB.rpc('event_access', { p_event: appState.ROW.id });
    if (!error && data && data.plan) appState.ACCESS = data;
  } catch (e) {
    /* keep null: no limit */
  }
}
const guestCount = () => (appState.S ? guestsOnly().length : 0); // the couple (hosts) don't count (H1)
const isFree = () => appState.ACCESS?.plan === 'free';
// 018: what this wedding has (supra_event_features). Unknown (older database) = everything, as with the limit.
const feat = k => !appState.ACCESS?.features || !!appState.ACCESS.features[k];
/* P2b card designs: 'basic' (Free: the classic design, with a small Supra mark), 'standard' (the five designs) or
   'all' (Pro). Unknown (older database) = all, no mark. */
const designsOf = () => appState.ACCESS?.features?.designs || 'all';
// X1a: a design from a pack needs that pack (or Pro), whatever the plan
const designOk = k => {
  const pk = packOf(k);
  return pk ? packOwned(pk.id) : designsOf() !== 'basic' || k === 'classic';
};
const cardMark = () => designsOf() === 'basic';
const guestLimit = () => appState.ACCESS?.limit || FREE_LIMIT;
// A step that added guests and ended above the free limit.
const overAfter = before => isFree() && guestCount() > guestLimit() && guestCount() > before;
const needsPass = err => /event pass required/i.test(err?.message || '');

// Guests panel: how much room the free plan has left.
function planMeter() {
  if (!isFree()) return '';
  const n = guestCount(),
    max = guestLimit(),
    full = n >= max;
  return `<div class="planmeter${full ? ' full' : ''}"><div class="pmtop"><span>${esc(t('plFreeCount', { n, max }))}</span><button type="button" class="btn sm${full ? ' primary' : ''}" data-act="getpass">${esc(t('plGetPass'))}</button></div><div class="pmbar" role="progressbar" aria-valuemin="0" aria-valuemax="${max}" aria-valuenow="${Math.min(n, max)}" aria-label="${esc(t('plFreeCount', { n, max }))}"><i style="width:${Math.min(100, Math.round((n / max) * 100))}%"></i></div></div>`;
}

/* P2: one panel to get a plan, opened from the meter, a lock or a refusal. why: 'limit' (adding guests), 'publish'
   (guest page), 'invite' (invitation links), 'replies', 'families', 'designs', 'photos' or 'info'. It shows the plans this wedding
   doesn't have yet, the one that answers `why` first and marked; the photo wall is an add-on on any plan. */
const PLAN_ORDER = { free: 0, standard: 1, pro: 2, business: 3 };
const planNow = () => appState.ACCESS?.features?.plan || (isFree() ? 'free' : appState.ACCESS ? 'standard' : '');
const lockSvg =
  '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
function planCard(k, rec, pack, primary) {
  if (k === 'pack') {
    const name = t('pack_' + pack.id);
    return `<div class="passcard${rec ? ' rec' : ''}" data-plan="pack" data-pack="${esc(pack.id)}"><div class="passhead"><span class="passname">${esc(t('plPack', { name }))}${rec ? ` <span class="chip small">${esc(t('plRec'))}</span>` : ''}</span><span class="passprice">${esc(t('plPrice', { p: PACK_PRICE }))}</span></div>
      <p class="muted small">${esc(t('plOnce'))}</p>
      <ul class="ticks2"><li>${esc(tn('plPack1', pack.designs.length, { list: pack.designs.map(d => t('cardDesign_' + d)).join(', ') }))}</li><li>${esc(t('plPack2'))}</li><li>${esc(t('plPack3'))}</li></ul>${payButton('pack', PACK_PRICE, primary, pack)}</div>`;
  }
  const perks = {
    standard: [1, 2, 3, 4],
    pro: [1, 2, 3, 4],
    photos: [1, 2, 3],
    extend: [1, 2],
    more2: [1],
    more4: [1]
  }[k];
  const key = { standard: 'plStd', pro: 'plProN', photos: 'plPh', extend: 'plExt', more2: 'plMore2', more4: 'plMore4' }[
    k
  ];
  // Standard → Pro on the same wedding costs the difference (owner, 2026-12-09; migration 030's supra_offer)
  const up = k === 'pro' && planNow() === 'standard';
  const price = {
    standard: STANDARD_PRICE,
    pro: up ? PRO_PRICE - STANDARD_PRICE : PRO_PRICE,
    photos: PHOTOS_PRICE,
    extend: EXTEND_PRICE,
    more2: MORE2_PRICE,
    more4: MORE4_PRICE
  }[k];
  const sub = up
    ? 'plUpSub'
    : k === 'photos'
      ? payOn()
        ? 'plPhSubOn'
        : 'plPhSub'
      : k === 'extend' || k.startsWith('more')
        ? 'plAddSub'
        : 'plOnce';
  return `<div class="passcard${rec ? ' rec' : ''}" data-plan="${k}"><div class="passhead"><span class="passname">${esc(t(key))}${rec ? ` <span class="chip small">${esc(t('plRec'))}</span>` : ''}</span><span class="passprice">${esc(t('plPrice', { p: price }))}</span></div>
      <p class="muted small">${esc(t(sub))}</p>
      <ul class="ticks2">${perks.map(i => `<li>${esc(t(key + i))}</li>`).join('')}</ul>${payButton(k, price, primary)}</div>`;
}
function paywall(why) {
  const mail = (window.SUPRA_CONFIG || {}).supportEmail || '';
  const now = PLAN_ORDER[planNow()] ?? -1;
  // X1a: 'pack:<id>' (a locked design from a pack): the pack, after Standard on a free wedding (packs need it), and Pro
  const pack = why.startsWith('pack:') ? PACKS.find(x => x.id === why.slice(5)) || null : null;
  if (pack) why = 'pack';
  // the photo wall's add-ons (PH4b): keeping the album longer, more room
  const cards =
    why === 'keep'
      ? ['extend']
      : why === 'room'
        ? ['more2', 'more4']
        : why === 'intro'
          ? ['pro'].filter(k => now < PLAN_ORDER[k])
          : why === 'pack'
            ? [now < PLAN_ORDER.standard ? 'standard' : '', 'pack', now < PLAN_ORDER.pro ? 'pro' : ''].filter(Boolean)
            : ['standard', 'pro'].filter(k => now < PLAN_ORDER[k]).concat(['photos']);
  const rec = why === 'photos' ? 'photos' : cards[0];
  const title = {
    info: 'plTitleInfo',
    replies: 'plTitleReplies',
    families: 'plTitleFamilies',
    people: 'plTitlePeople',
    looks: 'plTitleLooks',
    designs: 'plTitleDesigns',
    photos: 'plTitlePhotos',
    keep: 'plTitleKeep',
    room: 'plTitleRoom',
    pack: 'plTitlePack',
    intro: 'plTitleIntro'
  }[why];
  const reason = {
    limit: 'plWhyLimit',
    publish: 'plWhyPublish',
    invite: 'plWhyInvite',
    replies: 'plWhyReplies',
    families: 'plWhyFamilies',
    people: 'plWhyPeople',
    looks: 'plWhyLooks',
    designs: 'plWhyDesigns',
    photos: 'plWhyPhotos',
    keep: 'plWhyKeep',
    room: 'plWhyRoom',
    pack: now < PLAN_ORDER.standard ? 'plWhyPackFree' : 'plWhyPack',
    intro: 'plWhyIntro'
  }[why];
  const vars = { max: guestLimit(), name: pack ? t('pack_' + pack.id) : '' };
  modal(`<h2>${esc(t(title || 'plTitle', vars))}</h2>
    ${reason ? `<p>${esc(t(reason, vars))}</p>` : ''}
    <div class="plancards">${cards.map(k => planCard(k, cards.length > 1 && k === rec, pack, k === rec)).join('')}</div>
    ${
      payOn()
        ? `<p class="small muted">${esc(t('payNote'))}</p><p id="paymsg" class="payerr" role="alert"></p>`
        : `<p class="paysoon" role="note">${esc(t('plSoon'))}${mail ? ' ' + t('plWrite', { mail: `<a href="mailto:${esc(mail)}?subject=${encodeURIComponent('Supra ' + rec + (rec === 'pack' ? ' ' + pack.id : '') + ' ' + (appState.ROW?.id || ''))}">${esc(mail)}</a>` }) : ''}</p>`
    }
    <div class="row"><a class="btn" href="/pricing" target="_blank" rel="noopener">${esc(t('plSeePricing'))}</a></div>`);
}
// A locked feature in the planner: what it does, the plan it needs and its price, never hidden (P2).
function lockBox(why, plan = 'standard') {
  const price = plan === 'photos' ? PHOTOS_PRICE : plan === 'pro' ? PRO_PRICE : STANDARD_PRICE;
  const name = t({ standard: 'plStd', pro: 'plProN', photos: 'plPh' }[plan]);
  return `<div class="lockbox" data-lock="${why}"><p class="lockhead">${lockSvg}<b>${esc(t('lock_' + why))}</b><span class="lockplan">${esc(t('lockPlan', { plan: name, p: price }))}</span></p>
    <p class="small muted">${esc(t('plWhy' + why[0].toUpperCase() + why.slice(1)))}</p>
    <div class="row"><button type="button" class="btn sm" data-getplan="${why}">${esc(t('lockSee', { plan: name }))}</button></div></div>`;
}

export {
  FREE_LIMIT,
  PASS_PRICE,
  cardMark,
  designOk,
  PRO_PRICE,
  feat,
  guestLimit,
  isFree,
  lockBox,
  loadAccess,
  needsPass,
  overAfter,
  paywall,
  planMeter
};
