"""E1d: payments on the Account page and in the data download (migration 030's payment_orders, owner-read), and the
pricing and terms pages with online payment off and on."""
import json
from harness import CONFIG, Ctx, test
from test_account import account

ORDERS = [
    dict(id='o1', event_id='ev1', kind='standard', qty=None, item=None, amount_gel=79, status='refunded',
         created_at='2026-12-01T10:00:00Z', paid_at='2026-12-01T10:01:00Z', bank='bog', bank_order='BOG-1'),
    dict(id='o2', event_id='ev1', kind='pro_event', qty=None, item=None, amount_gel=20, status='paid',
         created_at='2026-12-05T10:00:00Z', paid_at='2026-12-05T10:01:00Z', bank='bog', bank_order='BOG-2'),
    dict(id='o3', event_id=None, kind='photos_more', qty=2000, item=None, amount_gel=29, status='paid',
         created_at='2026-12-06T10:00:00Z', paid_at='2026-12-06T10:01:00Z', bank='bog', bank_order='BOG-3'),
    dict(id='o4', event_id='ev1', kind='design_pack', qty=None, item='kartuli', amount_gel=19, status='paid',
         created_at='2026-12-07T10:00:00Z', paid_at='2026-12-07T10:01:00Z', bank='bog', bank_order='BOG-4'),
]
SEED = ("var d=JSON.parse(localStorage.getItem('mockdb'));d.payment_orders=%s;"
        "localStorage.setItem('mockdb',JSON.stringify(d));") % json.dumps(ORDERS)

@test
def the_account_page_lists_payments(pw, base):
    c, p = account(pw, base, extra=SEED)
    p.wait_for_selector('#ac-pays')
    rows = p.eval_on_selector_all('.paytbl tbody tr', 'rs => rs.map(r => [...r.cells].map(c => c.textContent))')
    # every paid or refunded payment, with the wedding, what for, the amount and its state
    assert len(rows) == 4, rows
    by = {r[2]: r for r in rows}
    assert by['Standard'][3] == '79 ₾' and by['Standard'][4] == 'Refunded', by['Standard']
    assert by['Pro (from Standard)'][3] == '20 ₾' and by['Pro (from Standard)'][4] == 'Paid'
    assert by['2,000 more photos'][1] == 'A deleted wedding'
    assert 'Design pack “Kartuli”' in by, by
    assert by['Standard'][1] == p.evaluate("JSON.parse(localStorage.getItem('mockdb')).events[0].name")
    assert 'never reach Supra' in p.inner_text('section:has(#ac-pays)')
    assert p.locator('.paytbl th[scope=col]').count() == 5
    c.close()

@test
def no_payments_no_section(pw, base):
    c, p = account(pw, base)
    assert p.locator('#ac-pays').count() == 0
    c.close()

@test
def payments_in_georgian_and_in_the_download(pw, base):
    c, p = account(pw, base, extra=SEED + "localStorage.setItem('supra.lang','ka');")
    p.wait_for_selector('#ac-pays')
    assert p.inner_text('#ac-pays') == 'გადახდები'
    assert 'დაბრუნებულია' in p.inner_text('.paytbl')
    with p.expect_download() as dl:
        p.click('[data-acexport]')
    out = json.load(open(dl.value.path()))
    assert [x['id'] for x in out['payments']] == ['o1', 'o2', 'o3', 'o4'], out.get('payments')
    c.close()

PAYCFG = CONFIG[:-1] + ",payments:true,supportEmail:'hi@example.com'}"

def page(pw, base, path, sel, on):
    c = Ctx(pw, base, session=False)
    if on: c.ctx.route('**/config.js', lambda r: r.fulfill(body=PAYCFG, content_type='text/javascript'))
    else: c.ctx.route('**/config.js', lambda r: r.fulfill(body=CONFIG[:-1] + ",supportEmail:'hi@example.com'}", content_type='text/javascript'))
    return c, c.goto(path, sel)

@test
def pricing_says_how_to_pay_with_payments_off_and_on(pw, base):
    c, p = page(pw, base, '/pricing', '.plans', False)
    assert 'Already on Standard? Pro is 20 ₾ more.' in p.inner_text('.plans')
    p.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
    assert 'write to us' in p.inner_text('.faq') and 'hi@example.com' in p.inner_text('.faq')
    assert p.is_visible('.addon .soon')
    c.close()
    c, p = page(pw, base, '/pricing', '.plans', True)
    p.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
    faq = p.inner_text('.faq')
    assert "pay on the bank's own page" in faq and 'hi@example.com' not in faq, faq
    assert not p.is_visible('.addon .soon')
    c.close()

@test
def terms_say_how_paying_works_off_and_on(pw, base):
    c, p = page(pw, base, '/terms', '#sPay', False)
    t = p.inner_text('[data-t^=trmPay]:not(#sPay)')
    assert 'by writing to us' in t and 'difference in price' in t and 'both payments' in t, t
    c.close()
    c, p = page(pw, base, '/terms', '#sPay', True)
    t = p.inner_text('[data-t^=trmPay]:not(#sPay)')
    assert 'by writing to us' not in t and "on the bank's own page" in t and 'difference in price' in t, t
    c.close()
