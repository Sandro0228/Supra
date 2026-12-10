"""E1b: paying through the bank. The Edge Functions' logic (supabase/functions/_shared/pay.js) with a stand-in
database (migration 030's answers) and a stand-in Bank of Georgia (its token, orders, receipts and signed messages)."""
from harness import Ctx, test

EV = '30303030-0000-0000-0000-000000000001'
ORDER = '40404040-0000-0000-0000-000000000001'
USER = '66666666-6666-6666-6666-666666666666'

FAKE = """async (o) => {
  const pay = await import('/supabase/functions/_shared/pay.js');
  const calls = [];
  // the stand-in database: orders, and 030's functions as calls to record
  const orders = o.orders || [];
  const rpcAnswers = Object.assign({
    supra_order_new: {data: {status: 'ok', id: '%(order)s', amount: 79}},
    supra_order_bank: {data: true},
    supra_order_paid: {data: {status: 'ok'}},
    supra_order_failed: {data: true}
  }, o.rpc || {});
  const db = {
    rpc: async (fn, args) => { calls.push(['rpc', fn, args]); return rpcAnswers[fn]; },
    from: t => {
      const f = [];
      const q = {
        select: () => q,
        eq: (k, v) => { f.push([k, v]); return q; },
        maybeSingle: async () => {
          calls.push(['read', t, f]);
          if (o.readFail) return {error: {message: 'down'}};
          return {data: orders.find(r => f.every(([k, v]) => r[k] === v)) || null};
        }
      };
      return q;
    }
  };
  // the stand-in bank
  const keys = await crypto.subtle.generateKey({name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256'}, true, ['sign', 'verify']);
  const spki = new Uint8Array(await crypto.subtle.exportKey('spki', keys.publicKey));
  const pem = '-----BEGIN PUBLIC KEY-----\\n' + btoa(String.fromCharCode(...spki)).replace(/(.{64})/g, '$1\\n') +
    '\\n-----END PUBLIC KEY-----';
  const sign = async raw => btoa(String.fromCharCode(...new Uint8Array(
    await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(raw)))));
  let tokens = 0;
  const fetch = async (url, init = {}) => {
    calls.push(['fetch', url, init.method || 'GET', init.headers || {}, init.body || null]);
    const json = (j, status = 200) => ({ok: status < 300, status, json: async () => j});
    if (url.includes('oauth2')) { tokens++; return json({access_token: 'tok' + tokens, expires_in: 3600}); }
    if (url.endsWith('/ecommerce/orders')) {
      if (o.createFail) return json({}, 500);
      return json({id: 'BOG-1', _links: {redirect: {href: 'https://payment.bog.ge/?order_id=BOG-1'}}});
    }
    if (url.includes('/receipt/')) {
      if (o.receiptFail) return json({}, 503);
      return json(o.receipt || {order_status: {key: 'completed'}, purchase_units: {transfer_amount: '79.00', currency_code: 'GEL'}});
    }
    return json({}, 404);
  };
  const bank = pay.bog({clientId: 'id', clientSecret: 'secret', publicKey: pem, fetch});
  const site = {url: 'https://supra.test/', callback: 'https://x.supabase.co/functions/v1/bank-callback'};
  let out, err = null;
  try {
    if (o.op === 'start') out = await pay.startCheckout(db, bank, o.user, o.body, site);
    else if (o.op === 'check') out = await pay.checkOrder(db, bank, o.user, o.body);
    else if (o.op === 'twice') { await pay.checkOrder(db, bank, o.user, o.body); out = await pay.checkOrder(db, bank, o.user, o.body); }
    else {
      const raw = JSON.stringify(o.msg || {event: 'order_payment', body: {order_id: 'BOG-1', order_status: {key: 'completed'}}});
      const sig = o.sig === 'none' ? null : o.sig === 'bad' ? await sign(raw + ' ') : await sign(raw);
      const h = new Headers(sig ? {'Callback-Signature': sig} : {});
      out = await pay.bankCallback(db, bank, o.tamper ? raw.replace('BOG-1', 'BOG-2') : raw, h);
    }
  } catch (e) { err = String(e); }
  return {out, err, calls};
}""" % {'order': ORDER}

def run(pw, base, **o):
    c = Ctx(pw, base, session=False)
    p = c.goto('/privacy')
    r = p.evaluate(FAKE, o)
    c.close()
    return r

def rpcs(r, fn=None):
    return [c for c in r['calls'] if c[0] == 'rpc' and (fn is None or c[1] == fn)]

def fetches(r, part):
    return [c for c in r['calls'] if c[0] == 'fetch' and part in c[1]]

def order(status='created', bank_order='BOG-1', owner=USER):
    return {'id': ORDER, 'owner': owner, 'status': status, 'bank': 'bog', 'bank_order': bank_order}

@test
def pay_starts_an_order_then_the_banks_order(pw, base):
    r = run(pw, base, op='start', user=USER, body={'event': EV, 'kind': 'standard', 'lang': 'ka'})
    assert r['err'] is None, r['err']
    assert r['out'] == {'status': 'ok', 'order': ORDER, 'redirect': 'https://payment.bog.ge/?order_id=BOG-1'}, r['out']
    new = rpcs(r, 'supra_order_new')[0][2]
    assert new == {'p_owner': USER, 'p_event': EV, 'p_kind': 'standard', 'p_qty': None, 'p_item': None, 'p_bank': 'bog'}, new
    tok = fetches(r, 'oauth2')[0]
    assert tok[2] == 'POST' and tok[3]['Authorization'] == 'Basic aWQ6c2VjcmV0' and tok[4] == 'grant_type=client_credentials'
    make = fetches(r, '/ecommerce/orders')[0]
    h = make[3]
    assert h['Authorization'] == 'Bearer tok1' and h['Idempotency-Key'] == ORDER and h['Accept-Language'] == 'ka', h
    import json
    b = json.loads(make[4])
    # the amount comes from the database's order, never from the page
    assert b['purchase_units']['total_amount'] == 79 and b['purchase_units']['currency'] == 'GEL', b
    assert b['purchase_units']['basket'] == [{'product_id': 'standard', 'description': 'Supra Standard', 'quantity': 1, 'unit_price': 79}]
    assert b['external_order_id'] == ORDER and b['ttl'] == 15
    assert b['callback_url'] == 'https://x.supabase.co/functions/v1/bank-callback'
    back = 'https://supra.test/edit/%s?pay=%s' % (EV, ORDER)
    assert b['redirect_urls'] == {'success': back, 'fail': back}, b['redirect_urls']
    assert b['payment_method'] == ['card', 'google_pay', 'apple_pay']
    assert rpcs(r, 'supra_order_bank')[0][2] == {'p_order': ORDER, 'p_bank_order': 'BOG-1'}

@test
def pay_refuses_what_the_database_refuses_and_bad_requests(pw, base):
    r = run(pw, base, op='start', user=USER, body={'event': EV, 'kind': 'standard'},
            rpc={'supra_order_new': {'data': {'status': 'already'}}})
    assert r['out'] == {'status': 'already'} and not fetches(r, '/ecommerce'), r
    r = run(pw, base, op='start', user=None, body={'event': EV, 'kind': 'standard'})
    assert r['out'] == {'status': 'signed_out'} and not rpcs(r)
    for body in [{'event': 'x', 'kind': 'standard'}, {'event': EV, 'kind': 'event_pass'}, {'event': EV, 'kind': 'photos_more'},
                 {'event': EV, 'kind': 'design_pack', 'item': 'Bad Pack!'}, None]:
        r = run(pw, base, op='start', user=USER, body=body)
        assert r['out'] == {'status': 'bad_request'} and not rpcs(r), (body, r['out'])
    # who pays is the session's user, whatever the body says
    r = run(pw, base, op='start', user=USER, body={'event': EV, 'kind': 'design_pack', 'item': 'kartuli', 'owner': 'x'})
    assert rpcs(r, 'supra_order_new')[0][2]['p_owner'] == USER
    assert rpcs(r, 'supra_order_new')[0][2]['p_item'] == 'kartuli'

@test
def pay_marks_the_order_failed_when_the_bank_cant_make_it(pw, base):
    r = run(pw, base, op='start', user=USER, body={'event': EV, 'kind': 'standard'}, createFail=True)
    assert r['out'] == {'status': 'bank'}, r
    assert rpcs(r, 'supra_order_failed')[0][2] == {'p_order': ORDER, 'p_status': 'failed'}
    assert not rpcs(r, 'supra_order_bank')

@test
def coming_back_asks_the_bank_once_and_grants(pw, base):
    r = run(pw, base, op='check', user=USER, body={'order': ORDER}, orders=[order()])
    assert r['out'] == {'status': 'paid'}, r
    assert rpcs(r, 'supra_order_paid')[0][2] == {'p_order': ORDER, 'p_bank_order': 'BOG-1', 'p_amount': 79, 'p_currency': 'GEL'}
    assert fetches(r, '/receipt/BOG-1')
    # only the couple's own order
    r = run(pw, base, op='check', user='77777777-7777-7777-7777-777777777777', body={'order': ORDER}, orders=[order()])
    assert r['out'] == {'status': 'not_found'} and not fetches(r, '/receipt/')
    # a settled order isn't asked about again
    r = run(pw, base, op='check', user=USER, body={'order': ORDER}, orders=[order('paid')])
    assert r['out'] == {'status': 'paid'} and not fetches(r, '/receipt/')
    # still being paid: nothing written
    r = run(pw, base, op='check', user=USER, body={'order': ORDER}, orders=[order()],
            receipt={'order_status': {'key': 'processing'}, 'purchase_units': {}})
    assert r['out'] == {'status': 'created'} and not rpcs(r)
    # refused by the bank
    r = run(pw, base, op='check', user=USER, body={'order': ORDER}, orders=[order()],
            receipt={'order_status': {'key': 'rejected'}, 'purchase_units': {}})
    assert r['out'] == {'status': 'failed'} and rpcs(r, 'supra_order_failed')[0][2]['p_status'] == 'failed'
    # the token is reused while it lasts
    r = run(pw, base, op='twice', user=USER, body={'order': ORDER}, orders=[order()])
    assert len(fetches(r, 'oauth2')) == 1 and len(fetches(r, '/receipt/')) == 2, r['calls']

@test
def a_wrong_amount_from_the_bank_grants_nothing(pw, base):
    r = run(pw, base, op='check', user=USER, body={'order': ORDER}, orders=[order()],
            receipt={'order_status': {'key': 'completed'}, 'purchase_units': {'transfer_amount': '1.00', 'currency_code': 'GEL'}},
            rpc={'supra_order_paid': {'data': {'status': 'mismatch'}}})
    assert r['out'] == {'status': 'created'}, r
    assert rpcs(r, 'supra_order_paid')[0][2]['p_amount'] == 1

@test
def the_banks_message_is_checked_then_the_bank_is_asked(pw, base):
    r = run(pw, base, op='callback', orders=[order()])
    assert r['out'] == [200, {'status': 'paid'}], r
    assert fetches(r, '/receipt/BOG-1') and rpcs(r, 'supra_order_paid')
    for bad in [dict(sig='bad'), dict(sig='none'), dict(tamper=True)]:
        r = run(pw, base, op='callback', orders=[order()], **bad)
        assert r['out'] == [401, {'status': 'bad_signature'}] and not rpcs(r) and not fetches(r, '/receipt/'), (bad, r['out'])
    # the message says paid, the bank says not yet: nothing is granted
    r = run(pw, base, op='callback', orders=[order()], receipt={'order_status': {'key': 'processing'}, 'purchase_units': {}})
    assert r['out'] == [200, {'status': 'created'}] and not rpcs(r, 'supra_order_paid')
    # an order Supra doesn't know: 200 so the bank stops
    r = run(pw, base, op='callback', orders=[])
    assert r['out'] == [200, {'status': 'unknown'}] and not fetches(r, '/receipt/')
    # paid after it expired still counts; paid twice isn't asked again
    r = run(pw, base, op='callback', orders=[order('expired')])
    assert r['out'] == [200, {'status': 'paid'}] and rpcs(r, 'supra_order_paid')
    r = run(pw, base, op='callback', orders=[order('paid')])
    assert r['out'] == [200, {'status': 'paid'}] and not fetches(r, '/receipt/')
    # the bank or the database down: an error, so the function answers 500 and the bank tries again
    r = run(pw, base, op='callback', orders=[order()], receiptFail=True)
    assert r['err'] and 'receipt 503' in r['err'], r
    r = run(pw, base, op='callback', orders=[order()], readFail=True)
    assert r['err'] and 'payment_orders' in r['err'], r

@test
def payments_stay_off_without_the_banks_secrets(pw, base):
    c = Ctx(pw, base, session=False)
    p = c.goto('/privacy')
    r = p.evaluate("""async () => {
      const pay = await import('/supabase/functions/_shared/pay.js');
      const env = o => k => o[k] || '';
      return [pay.bankFromEnv(env({})), pay.bankFromEnv(env({PAY_BANK: 'bog', BOG_CLIENT_ID: 'a'})),
              (pay.bankFromEnv(env({PAY_BANK: 'bog', BOG_CLIENT_ID: 'a', BOG_CLIENT_SECRET: 'b', BOG_PUBLIC_KEY: 'c'})) || {}).name,
              pay.bogState({order_status: {key: 'refunded'}, purchase_units: {request_amount: '79', currency_code: 'GEL'}})];
    }""")
    c.close()
    assert r[0] is None and r[1] is None and r[2] == 'bog', r
    assert r[3] == {'status': 'pending', 'amount': 79, 'currency': 'GEL'}, r[3]
