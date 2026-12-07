"""G6b family links: in the Guests tab the couple make links for relatives (label, side, group), send them (copy,
WhatsApp, QR), turn them off or make a new one, and see how many names each link sent."""
import json, urllib.parse
from harness import Ctx, test

SEC = 'details[data-sec=families]'

def seed(links=(), names=()):
    return ("const d = JSON.parse(localStorage.getItem('mockdb')); d.family_links = %s; d.family_names = %s;"
            "localStorage.setItem('mockdb', JSON.stringify(d));") % (json.dumps(list(links)), json.dumps(list(names)))

def guests_tab(pw, base, vp=(1440, 900), **kw):
    c = Ctx(pw, base, session=True, viewport=vp, **kw)
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(200)
    p.click('#tab-guests'); p.wait_for_selector('#find')
    if not p.evaluate("document.querySelector('%s').open" % SEC): p.click(SEC + ' summary')
    p.wait_for_selector(SEC + ' #fam-label, ' + SEC + ' .famlist')
    return c, p

def links(p):
    return p.evaluate("JSON.parse(localStorage.getItem('mockdb')).family_links || []")

def wa_link(p, lid):
    href = p.get_attribute('[data-fam-row="%s"] a[href^="https://wa.me/"]' % lid, 'href')
    return urllib.parse.unquote(href.split('text=')[1])

@test
def the_couple_make_a_link_and_send_it(pw, base):
    c, p = guests_tab(pw, base)
    assert 'Send a link to relatives' in p.inner_text(SEC)
    p.fill('#fam-label', "  Bride's   parents ")
    p.select_option('#fam-side', 'bride')
    p.fill('#fam-group', 'Beridze family')
    p.click('[data-fam=make]'); p.wait_for_selector('.famrow')
    L = links(p)
    assert len(L) == 1 and L[0]['label'] == "Bride's parents" and L[0]['side'] == 'bride' and L[0]['group_name'] == 'Beridze family', L
    assert L[0]['token'] and L[0]['open'], 'server-made token, on'
    row = p.inner_text('.famrow')
    assert "Bride's parents" in row and "Bride's side · Beridze family · No names yet" in row, row
    assert p.evaluate("document.activeElement.dataset.fam") == 'copy', 'ready to send'
    assert p.input_value('#fam-label') == '', 'the form is empty again'
    msg = wa_link(p, L[0]['id'])
    assert msg.startswith('Hello! For the wedding of Nino & Giorgi') and msg.endswith('/f/' + L[0]['token']), msg
    # copying: the link itself (or, without clipboard access, a message with it)
    p.click('[data-fam=copy]')
    p.wait_for_function("tok => [...document.querySelectorAll('.toast')].some(x => x.textContent.includes('Link copied') || x.textContent.includes(tok))", arg=L[0]['token'])
    assert not c.errors, c.errors
    c.close()

@test
def turn_off_turn_on_and_a_new_link(pw, base):
    c, p = guests_tab(pw, base, extra=seed([dict(id='fl1', event_id='ev1', token='tokOld', label='Aunt Nana', side='groom', group_name='', open=True)]))
    p.click('[data-fam=off][data-id=fl1]'); p.wait_for_selector('.famrow.off')
    assert links(p)[0]['open'] is False and 'Turned off' in p.inner_text('.famrow')
    assert p.locator('[data-fam=copy]').count() == 0, 'no sending while off'
    assert p.evaluate("document.activeElement.dataset.fam") == 'on'
    p.click('[data-fam=on][data-id=fl1]'); p.wait_for_selector('.famrow:not(.off)')
    assert links(p)[0]['open'] is True
    # a new link: asked first, then the old one stops
    p.click('[data-fam=rotate][data-id=fl1]')
    assert 'The old one stops working at once' in p.inner_text('.famrow .confirm')
    p.click('[data-fam=nope]'); assert p.locator('.famrow .confirm').count() == 0
    p.click('[data-fam=rotate][data-id=fl1]'); p.click('[data-fam=rotate-yes]'); p.wait_for_timeout(200)
    tok = links(p)[0]['token']
    assert tok != 'tokOld' and wa_link(p, 'fl1').endswith('/f/' + tok)
    assert not c.errors, c.errors
    c.close()

@test
def each_link_says_how_many_names_it_sent(pw, base):
    L = [dict(id='fl1', event_id='ev1', token='t1', label='Bride\'s parents', side='bride', group_name='', open=True),
         dict(id='fl2', event_id='ev1', token='t2', label='Aunt Nana', side='', group_name='', open=True)]
    N = [dict(link_id='fl1', event_id='ev1', status='waiting')] * 3 + [dict(link_id='fl1', event_id='ev1', status='added')] * 5 + \
        [dict(link_id='fl1', event_id='ev1', status='declined')]
    c, p = guests_tab(pw, base, extra=seed(L, N))
    assert '3 waiting · 5 added' in p.inner_text('[data-fam-row=fl1]')
    assert 'Any side · No names yet' in p.inner_text('[data-fam-row=fl2]')
    c.close()

@test
def the_qr_code_opens_in_a_dialog(pw, base):
    c, p = guests_tab(pw, base, extra=seed([dict(id='fl1', event_id='ev1', token='tokQ', label='Aunt Nana', side='', group_name='', open=True)]))
    p.click('[data-fam=qr]'); p.wait_for_selector('.modal #famqr')
    assert p.inner_text('#mtitle') == 'Aunt Nana'
    # the QR library comes from a CDN the tests block: the link itself is shown instead
    p.wait_for_function("document.querySelector('#famqr').textContent.includes('/f/tokQ') || document.querySelector('#famqr canvas')")
    p.keyboard.press('Escape'); p.wait_for_selector('.modal', state='detached')
    c.close()

@test
def family_links_in_georgian_and_on_a_phone(pw, base):
    c, p = guests_tab(pw, base, vp=(390, 844), extra=seed([dict(id='fl1', event_id='ev1', token='t1', label='დეიდა ნანა', side='groom', group_name='', open=True)]))
    p.evaluate("localStorage.setItem('supra.lang', 'ka')"); p.reload(); p.wait_for_selector('#tab-guests')
    p.click('#tab-guests'); p.wait_for_selector('#find'); p.click(SEC + ' summary'); p.wait_for_selector('.famrow')
    txt = p.inner_text(SEC)
    assert 'ნათესავების ჩართვა' in txt and 'სიძის მხარე' in txt and 'ბმულის კოპირება' in txt, txt
    assert wa_link(p, 'fl1').startswith('გამარჯობა!')
    small = p.evaluate("[...document.querySelectorAll('%s button, %s a.btn')].filter(b => b.getBoundingClientRect().height < 24).map(b => b.textContent)" % (SEC, SEC))
    assert not small, small
    c.close()

@test
def loading_the_links_leaves_the_rest_of_the_tab_alone(pw, base):
    c = Ctx(pw, base, session=True, viewport=(1440, 900), cfg={'dbDelay': 300},
            extra=seed([dict(id='fl1', event_id='ev1', token='t1', label='Aunt Nana', side='', group_name='', open=True)]))
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(200)
    p.click('#tab-guests'); p.wait_for_selector('#find')
    p.click('details[data-sec=add] summary'); p.fill('#bulk', 'Giorgi Beridze')
    p.click(SEC + ' summary')
    p.focus('#bulk'); p.keyboard.type('\nAna Beridze')       # still typing while the links arrive
    p.wait_for_selector('.famrow')
    assert p.input_value('#bulk') == 'Giorgi Beridze\nAna Beridze', p.input_value('#bulk')
    assert p.evaluate("document.querySelector('details[data-sec=add]').open") and p.evaluate("document.activeElement.id") == 'bulk'
    c.close()

@test
def a_redraw_keeps_the_empty_add_guests_box_focused(pw, base):
    c = Ctx(pw, base, session=True, viewport=(1440, 900))
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(200)
    p.click('#tab-guests'); p.wait_for_selector('#find')
    p.click('details[data-sec=add] summary'); p.focus('#bulk')
    p.evaluate("import('/js/panels.js').then(m => m.renderLeft())")   # e.g. invitations arriving
    p.keyboard.type('Nino Beridze')
    assert p.input_value('#bulk') == 'Nino Beridze', p.input_value('#bulk')
    c.close()
