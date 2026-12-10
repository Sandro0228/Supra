"""E1c: paying from the plans panel. With SUPRA_CONFIG.payments on, each plan card has a Pay button; the mock's
checkout (E1b's Edge Function) makes an order and sends the planner to ?pay=<order>, where the planner asks until the
order is paid, failed or still waiting. Off, the panel keeps "write to us"."""
import json
from harness import CONFIG, test
from test_plans import editor, ev

PAYCFG = CONFIG[:-1] + ",payments:true,supportEmail:'hi@example.com'}"

def payer(pw, base, events, **kw):
    c, p = editor(pw, base, events, **kw)
    c.ctx.route('**/config.js', lambda r: r.fulfill(body=PAYCFG, content_type='text/javascript'))
    p.reload(); p.wait_for_selector('#plan .tbody'); p.wait_for_timeout(250)
    return c, p

def panel(p):
    p.click('#tab-guests'); p.wait_for_selector('.planmeter')
    p.click('.planmeter [data-act=getpass]'); p.wait_for_selector('#modalroot .passcard')

def orders(p):
    return p.evaluate("JSON.parse(localStorage.getItem('mockdb')).payment_orders || []")

@test
def without_payments_the_panel_says_write_to_us(pw, base):
    c, p = editor(pw, base, ev())
    panel(p)
    assert p.locator('#modalroot [data-pay]').count() == 0
    assert p.is_visible('#modalroot .paysoon')
    c.close()

@test
def paying_for_standard_turns_it_on(pw, base):
    c, p = payer(pw, base, ev())
    panel(p)
    assert not p.is_visible('#modalroot .paysoon')
    assert 'never sees your card' in p.inner_text('#modalroot')
    assert 'Coming soon' not in p.inner_text('.passcard[data-plan=photos]')
    # one wine button: the recommended card's
    assert p.locator('#modalroot [data-pay].primary').count() == 1
    assert p.get_attribute('#modalroot .passcard.rec [data-pay]', 'class').endswith('primary')
    assert p.inner_text('.passcard[data-plan=standard] [data-pay]') == 'Pay 79 ₾'
    assert p.inner_text('.passcard[data-plan=pro] [data-pay]') == 'Pay 99 ₾'
    with p.expect_navigation():
        p.click('.passcard[data-plan=standard] [data-pay]')
    p.wait_for_selector('#modalroot h2:has-text("Thank you")')
    assert 'pay=' not in p.url, p.url
    o = orders(p)[0]
    assert o['kind'] == 'standard' and o['event_id'] == 'ev1' and o['lang'] == 'en' and o['status'] == 'paid', o
    # the plan is on without a reload: the meter is gone and Pro is now the 20 ₾ difference
    p.click('[data-close]')
    p.click('#tab-guests')
    assert p.locator('.planmeter').count() == 0
    c.close()

@test
def pro_on_standard_costs_the_difference(pw, base):
    c, p = payer(pw, base, ev(plan='standard'))
    p.click('#tab-invites'); p.wait_for_selector('[data-getplan=intro]')
    p.click('[data-getplan=intro]'); p.wait_for_selector('#modalroot .passcard')
    assert p.inner_text('.passcard[data-plan=pro] .passprice') == '20 ₾', p.inner_text('.passcard[data-plan=pro] .passprice')
    assert 'difference from Standard' in p.inner_text('.passcard[data-plan=pro]')
    assert p.inner_text('.passcard[data-plan=pro] [data-pay]') == 'Pay 20 ₾'
    with p.expect_navigation():
        p.click('.passcard[data-plan=pro] [data-pay]')
    p.wait_for_selector('#modalroot h2:has-text("Thank you")')
    assert orders(p)[0]['amount'] == 20 and orders(p)[0]['kind'] == 'pro_event'
    c.close()

@test
def a_failed_payment_says_nothing_was_charged(pw, base):
    c, p = payer(pw, base, ev(), cfg={'pay': 'failed'})
    panel(p)
    with p.expect_navigation():
        p.click('.passcard[data-plan=standard] [data-pay]')
    p.wait_for_selector('#modalroot h2:has-text("didn\'t go through")')
    assert 'Nothing was charged' in p.inner_text('#modalroot')
    p.click('#modalroot [data-getplan=info]')
    p.wait_for_selector('#modalroot .passcard[data-plan=standard] [data-pay]')
    c.close()

@test
def a_slow_bank_is_waited_for_then_explained(pw, base):
    # the planner asks every 3 s: the bank answers on the third check
    c, p = payer(pw, base, ev(), cfg={'payLate': 2})
    panel(p)
    with p.expect_navigation():
        p.click('.passcard[data-plan=standard] [data-pay]')
    p.wait_for_selector('#paystate')
    assert 'Waiting for the bank' in p.inner_text('#paystate')
    p.wait_for_selector('#modalroot h2:has-text("Thank you")', timeout=15000)
    assert orders(p)[0]['checks'] == 3
    c.close()
    # closing the dialog stops the asking; the plan still turns on when the bank's message arrives
    c, p = payer(pw, base, ev(), cfg={'payLate': 99})
    panel(p)
    with p.expect_navigation():
        p.click('.passcard[data-plan=standard] [data-pay]')
    p.wait_for_selector('#paystate')
    p.click('#modalroot [data-close]')
    p.wait_for_timeout(4000)
    assert orders(p)[0]['checks'] <= 2, orders(p)
    assert p.locator('#modalroot .modal').count() == 0
    c.close()
    # out of tries: it says the bank hasn't confirmed yet
    c, p = payer(pw, base, ev(), cfg={'payLate': 99})
    p.evaluate("Object.assign(window.__supra.PAYWAIT, {every: 10, tries: 2})")
    p.evaluate("""async () => {
      const r = await window.supabase.createClient().functions.invoke('checkout', {body: {event: 'ev1', kind: 'standard'}});
      window.__supra.payReturn(new URLSearchParams('pay=' + r.data.order));
    }""")
    p.wait_for_selector('#modalroot :text("hasn\'t confirmed")')
    assert 'turns on by itself' in p.inner_text('#modalroot')
    c.close()

@test
def refusals_and_network_errors_stay_in_the_panel(pw, base):
    for cfg, text in [({'payStart': 'bank'}, "couldn't start the payment"), ({'payNet': True}, "Couldn't reach Supra"),
                      ({'payStart': 'rate_limited'}, 'Too many tries')]:
        c, p = payer(pw, base, ev(), cfg=cfg)
        panel(p)
        p.click('.passcard[data-plan=standard] [data-pay]')
        p.wait_for_selector('#paymsg:not(:empty)')
        assert text in p.inner_text('#paymsg'), (cfg, p.inner_text('#paymsg'))
        assert p.get_attribute('#paymsg', 'role') == 'alert'
        assert p.is_enabled('.passcard[data-plan=standard] [data-pay]') and 'pay=' not in p.url
        c.close()

@test
def paying_in_georgian(pw, base):
    c, p = payer(pw, base, ev(), extra="localStorage.setItem('supra.lang','ka');")
    panel(p)
    assert p.inner_text('.passcard[data-plan=standard] [data-pay]') == 'გადაიხადე 79 ₾'
    assert 'ბანკის საკუთარ გვერდზე' in p.inner_text('#modalroot')
    with p.expect_navigation():
        p.click('.passcard[data-plan=standard] [data-pay]')
    p.wait_for_selector('#modalroot h2:has-text("გმადლობთ")')
    assert orders(p)[0]['lang'] == 'ka'
    c.close()

@test
def someone_elses_or_a_broken_order_in_the_address_is_ignored(pw, base):
    c, p = payer(pw, base, ev())
    for q in ['?pay=not-an-order', '?pay=00000000-0000-4000-8000-000000000000']:
        p.goto(base + '/edit/ev1' + q); p.wait_for_selector('#plan .tbody'); p.wait_for_timeout(400)
        assert p.locator('#modalroot .modal').count() == 0, q
        assert 'pay=' not in p.url
    c.close()
