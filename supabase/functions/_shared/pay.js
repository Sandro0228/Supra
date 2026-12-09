// E1b: paying online through the bank (design in docs/PAYMENTS.md, database in migration 030). Shared by the Edge
// Functions checkout and bank-callback, and kept apart from them so the browser tests can run it with a stand-in
// database and a stand-in bank (tests/e2e/test_pay.py). Plain JavaScript with fetch and WebCrypto: runs in Deno and
// in the browser.
//
//   startCheckout(db, bank, user, body, site)  the couple's Pay button: an order, then the bank's order
//   checkOrder(db, bank, user, body)           the couple came back: the order's state, asking the bank if needed
//   bankCallback(db, bank, raw, headers)       the bank's message: never trusted alone, the bank is always asked
//
// db: a Supabase client made with the service role. bank: an adapter (bog() below) with create, state, verify and
// orderOf. user: the signed-in couple's id, from their session (never from the body). site: {url (the site's address,
// for coming back), callback (the bank-callback function's address)}.

export const KINDS = ['standard', 'pro_event', 'photos', 'photos_more', 'photos_extend', 'design_pack'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  ITEM = /^[a-z0-9_-]{1,40}$/;

// What the bank shows on its page and the statement (short, no names)
const WHAT = {
  'standard': 'Supra Standard',
  'pro_event': 'Supra Pro',
  'photos': 'Supra photo wall',
  'photos_more': 'Supra more photos',
  'photos_extend': 'Supra keep photos',
  'design_pack': 'Supra design pack'
};

// 1. The couple's Pay button -------------------------------------------------------------------------------------
// body: {event, kind, qty?, item?, lang?}. Answers {status: 'ok', order, redirect} or why not: the database's reason
// ('already', 'needs_standard', 'needs_photos', 'needs_date', 'unknown', 'not_found', 'rate_limited'), 'bad_request',
// 'signed_out' or 'bank' (the bank couldn't make the order; nothing was charged).
export async function startCheckout(db, bank, user, body, site) {
  if (!user) return { status: 'signed_out' };
  const b = body || {};
  if (!UUID.test(String(b.event)) || !KINDS.includes(b.kind)) return { status: 'bad_request' };
  const qty = b.kind === 'photos_more' ? Number(b.qty) : null,
    item = b.kind === 'design_pack' ? b.item : null;
  if (b.kind === 'photos_more' && !Number.isInteger(qty)) return { status: 'bad_request' };
  if (b.kind === 'design_pack' && !(typeof item === 'string' && ITEM.test(item))) return { status: 'bad_request' };
  const made = await db.rpc('supra_order_new', {
    'p_owner': user,
    'p_event': b.event,
    'p_kind': b.kind,
    'p_qty': qty,
    'p_item': item,
    'p_bank': bank.name
  });
  if (made.error) throw new Error('supra_order_new: ' + made.error.message);
  const o = made.data || {};
  if (o.status !== 'ok') return { status: o.status || 'unknown' };
  const back = site.url.replace(/\/$/, '') + '/edit/' + b.event + '?pay=' + o.id;
  let r;
  try {
    r = await bank.create({
      id: o.id,
      amount: Number(o.amount),
      what: WHAT[b.kind],
      product: b.kind + (item ? ':' + item : qty ? ':' + qty : ''),
      lang: b.lang === 'ka' ? 'ka' : 'en',
      back,
      callback: site.callback
    });
  } catch (e) {
    console.error('bank create', String(e));
    await db.rpc('supra_order_failed', { 'p_order': o.id, 'p_status': 'failed' });
    return { status: 'bank' };
  }
  const kept = await db.rpc('supra_order_bank', { 'p_order': o.id, 'p_bank_order': r.bankOrder });
  if (kept.error) throw new Error('supra_order_bank: ' + kept.error.message);
  return { status: 'ok', order: o.id, redirect: r.redirect };
}

// 2. The couple came back (?pay=<order>) -----------------------------------------------------------------------------
// body: {order}. Answers {status: 'paid' | 'created' | 'failed' | 'expired' | 'refunded'} for the couple's own order,
// 'not_found' for any other, 'bad_request', 'signed_out'. A 'created' order is checked with the bank once, so a lost
// callback never leaves a paid couple without their plan.
export async function checkOrder(db, bank, user, body) {
  if (!user) return { status: 'signed_out' };
  const id = body && body.order;
  if (!UUID.test(String(id))) return { status: 'bad_request' };
  const got = await db
    .from('payment_orders')
    .select('id, owner, status, bank, bank_order')
    .eq('id', id)
    .eq('owner', user)
    .maybeSingle();
  if (got.error) throw new Error('payment_orders: ' + got.error.message);
  const o = got.data;
  if (!o) return { status: 'not_found' };
  if (o.status !== 'created' || !o.bank_order || o.bank !== bank.name) return { status: o.status };
  return { status: await settle(db, bank, o) };
}

// 3. The bank's message ----------------------------------------------------------------------------------------------
// raw: the body exactly as it came (text); headers: a Headers object. Answers [http status, body]: 401 when a signed
// message's signature is wrong, 200 once handled (also for an order Supra doesn't know, so the bank stops trying);
// throws when the database or the bank can't be reached, so the function answers 500 and the bank tries again.
export async function bankCallback(db, bank, raw, headers) {
  if (!(await bank.verify(raw, headers))) return [401, { status: 'bad_signature' }];
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return [400, { status: 'bad_request' }];
  }
  const bankOrder = bank.orderOf(msg);
  if (!bankOrder) return [400, { status: 'bad_request' }];
  const got = await db
    .from('payment_orders')
    .select('id, owner, status, bank, bank_order')
    .eq('bank_order', bankOrder)
    .eq('bank', bank.name)
    .maybeSingle();
  if (got.error) throw new Error('payment_orders: ' + got.error.message);
  if (!got.data) return [200, { status: 'unknown' }];
  if (got.data.status !== 'created' && got.data.status !== 'failed' && got.data.status !== 'expired')
    return [200, { status: got.data.status }];
  return [200, { status: await settle(db, bank, got.data) }];
}

// Ask the bank and write down what it says. A late 'paid' after 'failed' or 'expired' still counts (030).
async function settle(db, bank, o) {
  const st = await bank.state(o.bank_order);
  if (st.status === 'paid') {
    const r = await db.rpc('supra_order_paid', {
      'p_order': o.id,
      'p_bank_order': o.bank_order,
      'p_amount': st.amount,
      'p_currency': st.currency
    });
    if (r.error) throw new Error('supra_order_paid: ' + r.error.message);
    const s = (r.data || {}).status;
    if (s === 'mismatch') console.error('payment mismatch', o.id);
    return s === 'ok' || s === 'no_event' ? 'paid' : o.status;
  }
  if (st.status === 'failed' || st.status === 'expired') {
    if (o.status === 'created') {
      const r = await db.rpc('supra_order_failed', { 'p_order': o.id, 'p_status': st.status });
      if (r.error) throw new Error('supra_order_failed: ' + r.error.message);
    }
    return o.status === 'created' ? st.status : o.status;
  }
  return o.status;
}

// 4. Bank of Georgia (api.bog.ge/docs/en/payments) -------------------------------------------------------------------
// cfg: {clientId, clientSecret, publicKey (PEM, from the bank's docs page), fetch?, api?, auth?}
export function bog(cfg) {
  const f = cfg.fetch || fetch,
    api = cfg.api || 'https://api.bog.ge/payments/v1',
    auth = cfg.auth || 'https://oauth2.bog.ge/auth/realms/bog/protocol/openid-connect/token';
  let tok = null,
    until = 0,
    key = null;

  async function token() {
    if (tok && Date.now() < until) return tok;
    const res = await f(auth, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Authorization': 'Basic ' + btoa(cfg.clientId + ':' + cfg.clientSecret)
      },
      body: 'grant_type=client_credentials'
    });
    if (!res.ok) throw new Error('bog token ' + res.status);
    const j = await res.json();
    tok = j.access_token;
    // a minute early, whatever the bank says the token lasts
    until = Date.now() + Math.max(0, (Number(j.expires_in) || 0) - 60) * 1000;
    return tok;
  }

  return {
    name: 'bog',
    async create(o) {
      const res = await f(api + '/ecommerce/orders', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept-Language': o.lang,
          'Authorization': 'Bearer ' + (await token()),
          'Idempotency-Key': o.id
        },
        body: JSON.stringify({
          'callback_url': o.callback,
          'external_order_id': o.id,
          'purchase_units': {
            'currency': 'GEL',
            'total_amount': o.amount,
            'basket': [{ 'product_id': o.product, 'description': o.what, 'quantity': 1, 'unit_price': o.amount }]
          },
          'redirect_urls': { 'success': o.back, 'fail': o.back },
          'ttl': 15,
          'payment_method': ['card', 'google_pay', 'apple_pay']
        })
      });
      if (!res.ok) throw new Error('bog create ' + res.status);
      const j = await res.json();
      const redirect = j._links && j._links.redirect && j._links.redirect.href;
      if (!j.id || !redirect) throw new Error('bog create: no order');
      return { bankOrder: String(j.id), redirect };
    },
    // {status: 'paid' | 'failed' | 'pending', amount, currency}
    async state(bankOrder) {
      const res = await f(api + '/receipt/' + encodeURIComponent(bankOrder), {
        headers: { 'Authorization': 'Bearer ' + (await token()), 'Accept-Language': 'en' }
      });
      if (!res.ok) throw new Error('bog receipt ' + res.status);
      return bogState(await res.json());
    },
    async verify(raw, headers) {
      const sig = headers.get('Callback-Signature');
      if (!sig || !cfg.publicKey) return false;
      key = key || (await rsaKey(cfg.publicKey));
      let bytes;
      try {
        bytes = Uint8Array.from(atob(sig.trim()), c => c.charCodeAt(0));
      } catch {
        return false;
      }
      return crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, bytes, new TextEncoder().encode(raw));
    },
    orderOf(msg) {
      const b = msg && msg.body;
      return b && b.order_id ? String(b.order_id) : null;
    }
  };
}

// The bank's receipt → what Supra needs. Only 'completed' is paid; 'rejected' is failed (the bank uses it for expired
// orders too); everything else (created, processing, refunds, holds, partial) waits.
export function bogState(r) {
  const key = r && r.order_status && r.order_status.key;
  const pu = (r && r.purchase_units) || {};
  const amount = Number(pu.transfer_amount != null ? pu.transfer_amount : pu.request_amount);
  return {
    status: key === 'completed' ? 'paid' : key === 'rejected' ? 'failed' : 'pending',
    amount: isNaN(amount) ? null : amount,
    currency: pu.currency_code || pu.currency || null
  };
}

async function rsaKey(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  return crypto.subtle.importKey('spki', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

// The bank from the functions' secrets: PAY_BANK=bog with BOG_CLIENT_ID, BOG_CLIENT_SECRET, BOG_PUBLIC_KEY. null
// when payments aren't set up, and the functions then answer 'off'.
export function bankFromEnv(get) {
  if (get('PAY_BANK') === 'bog' && get('BOG_CLIENT_ID') && get('BOG_CLIENT_SECRET') && get('BOG_PUBLIC_KEY'))
    return bog({
      clientId: get('BOG_CLIENT_ID'),
      clientSecret: get('BOG_CLIENT_SECRET'),
      publicKey: get('BOG_PUBLIC_KEY'),
      api: get('BOG_API') || undefined,
      auth: get('BOG_AUTH') || undefined
    });
  return null;
}
