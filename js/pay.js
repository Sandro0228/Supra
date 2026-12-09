/* E1c: paying online from the plans panel (design in docs/PAYMENTS.md). With SUPRA_CONFIG.payments on, each card of
   paywall() gets a Pay button: the Edge Function `checkout` makes the order (the server sets the price) and answers
   the bank's page, where the couple pay; the bank sends them back to /edit/<id>?pay=<order>, and payReturn() asks
   `checkout` for the order's state until the bank has answered. Without the switch, the panel keeps "write to us". */
import { appState, esc, t } from './core.js';
import { loadAccess } from './access.js';
import { renderAll } from './actions.js';
import { modal } from './files.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// how often and how long the planner asks about an order the bank hasn't settled yet (about a minute)
const PAYWAIT = { every: 3000, tries: 20 };
const payOn = () => !!(window.SUPRA_CONFIG || {}).payments;

// a plans-panel card → what checkout sells (migration 030's kinds)
const ORDER = {
  standard: { kind: 'standard' },
  pro: { kind: 'pro_event' },
  photos: { kind: 'photos' },
  extend: { kind: 'photos_extend' },
  more2: { kind: 'photos_more', qty: 2000 },
  more4: { kind: 'photos_more', qty: 4000 }
};

function payButton(k, price, primary, pack) {
  if (!payOn()) return '';
  return `<div class="row"><button type="button" class="btn${primary ? ' primary' : ''}" data-pay="${esc(k)}"${pack ? ` data-pack="${esc(pack.id)}"` : ''}>${esc(t('payBtn', { p: price }))}</button></div>`;
}

const REFUSED = {
  already: 'payAlready',
  needs_date: 'payNeedsDate',
  needs_standard: 'payNeedsStd',
  needs_photos: 'payNeedsPhotos',
  rate_limited: 'payRate',
  off: 'payOff',
  bank: 'payErrBank'
};

async function payStart(b) {
  const msg = document.getElementById('paymsg');
  const say = key => {
    if (!msg) return;
    msg.textContent = t(key);
    // below the cards: bring it into view on a small screen
    if (key) msg.scrollIntoView({ block: 'nearest' });
  };
  const k = b.dataset.pay,
    o = k === 'pack' ? { kind: 'design_pack', item: b.dataset.pack } : ORDER[k];
  if (!o || !appState.SB || !appState.ROW) return;
  const all = [...document.querySelectorAll('[data-pay]')];
  all.forEach(x => (x.disabled = true));
  const label = b.textContent;
  b.textContent = t('payBusy');
  say('');
  let r;
  try {
    r = await appState.SB.functions.invoke('checkout', {
      body: { event: appState.ROW.id, ...o, lang: appState.LANG === 'ka' ? 'ka' : 'en' }
    });
  } catch (e) {
    r = { error: e };
  }
  const d = (r && r.data) || {};
  if (!r.error && d.status === 'ok' && d.redirect) {
    location.assign(d.redirect);
    return;
  }
  all.forEach(x => (x.disabled = false));
  b.textContent = label;
  say(r.error ? 'payErrNet' : REFUSED[d.status] || 'payErrBank');
  if (d.status === 'already') refresh();
}

async function refresh() {
  await loadAccess();
  renderAll();
}

/* Back from the bank: /edit/<id>?pay=<order>. The parameter is dropped at once, so a reload doesn't ask again. */
async function payReturn(qs) {
  const order = qs.get('pay');
  if (!order) return;
  qs.delete('pay');
  history.replaceState(history.state, '', location.pathname + (qs.size ? '?' + qs : ''));
  if (!UUID.test(order) || !appState.SB) return;
  modal(`<h2>${esc(t('payCheckT'))}</h2><p id="paystate" role="status">${esc(t('payChecking'))}</p>`);
  let st = '';
  for (let i = 0; i < PAYWAIT.tries; i++) {
    if (i) await new Promise(r => setTimeout(r, PAYWAIT.every));
    try {
      const r = await appState.SB.functions.invoke('checkout', { body: { check: order } });
      st = (!r.error && r.data && r.data.status) || 'error';
    } catch (e) {
      st = 'error';
    }
    if (st !== 'created' && st !== 'error') break;
    // the dialog was closed: stop asking; the plan still turns on when the bank's message arrives
    if (!document.getElementById('paystate')) return;
  }
  if (!document.getElementById('paystate')) return;
  if (st === 'paid') {
    await refresh();
    modal(`<h2>${esc(t('payPaidT'))}</h2><p role="status">${esc(t('payPaid'))}</p>`);
  } else if (st === 'failed' || st === 'expired') {
    modal(`<h2>${esc(t('payFailT'))}</h2><p role="status">${esc(t('payFail'))}</p>
      <div class="row"><button type="button" class="btn primary" data-getplan="info">${esc(t('payAgain'))}</button></div>`);
  } else if (st === 'not_found' || st === 'bad_request') {
    document.getElementById('modalroot').innerHTML = '';
  } else {
    modal(`<h2>${esc(t('payCheckT'))}</h2><p role="status">${esc(t('payLate'))}</p>`);
  }
}

function payClick(b) {
  if (!b.dataset.pay) return false;
  payStart(b);
  return true;
}

export { PAYWAIT, payButton, payClick, payOn, payReturn };
