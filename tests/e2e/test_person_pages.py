"""GP2b: the household hands each person their own page; a person's page shows one person and answers only for them."""
from harness import test
from test_rsvp import event, invite, rsvp, stored
from test_person_links import call

ANS = {'members': {'g01': {'coming': True, 'meal': ''}, 'g09': {'coming': True, 'meal': ''}},
       'extras': [{'name': 'Nika Beridze', 'meal': 'meat'}], 'allergies': 'nuts', 'message': 'Hi'}

def own(p, key):
    return p.locator('[data-own="%s"]' % key)

@test
def household_hands_out_a_member_link_and_the_person_answers_for_themselves(pw, base):
    c, p = rsvp(pw, base)
    box = p.locator('.rown')
    assert box.locator('h2').inner_text() == 'Their own pages' and box.locator('li').count() == 2
    p.click('[data-oget="m:g09"]')
    url = own(p, 'm:g09').locator('input').input_value()
    assert url.startswith(base + '/r/') and url != base + '/r/tokBeridze', url
    wa = own(p, 'm:g09').locator('a').get_attribute('href')
    assert wa.startswith('https://wa.me/?text=') and 'own%20page' in wa, wa
    p.click('[data-oget="m:g01"]')
    assert own(p, 'm:g09').locator('input').input_value() == url, 'the first link stays'
    p.goto(url); p.wait_for_selector('#rform')
    assert p.inner_text('#rformh') == 'თეონა ბერიძე' and 'Let the couple know if you can come.' in p.inner_text('.rintro')
    assert p.locator('#rall').count() == 0 and p.locator('#rmsg').count() == 0 and p.locator('.rown').count() == 0
    p.locator('[data-mid="g09"] .rc-no').click(); p.click('.rsend'); p.wait_for_selector('#rdone')
    a = stored(p)
    assert a['answer']['members'] == {'g09': {'coming': False, 'meal': ''}} and a['state'] == 'pending', a
    assert not c.errors, c.errors
    c.close()

@test
def household_with_a_partial_answer_is_asked_the_rest(pw, base):
    part = {'members': {'g09': {'coming': True, 'meal': 'fish'}}, 'extras': [], 'allergies': '', 'message': ''}
    c, p = rsvp(pw, base, inv=invite(answer=part))
    assert p.is_visible('#rform') and p.locator('#rdone').count() == 0
    assert p.is_checked('input[name="c-g09"][value="yes"]') and p.input_value('[data-meal=g09]') == 'fish'
    assert not p.is_checked('input[name="c-g01"][value="yes"]') and not p.is_checked('input[name="c-g01"][value="no"]')
    p.locator('[data-mid="g01"] .rc-yes').click(); p.click('.rsend'); p.wait_for_selector('#rdone')
    assert stored(p)['state'] == 'coming'
    c.close()

@test
def a_plus_one_page_shows_they_are_on_the_list(pw, base):
    c, p = rsvp(pw, base, inv=invite(answer=ANS))
    assert own(p, 'x:Nika Beridze').inner_text().startswith('Nika Beridze')
    p.click('[data-oget="x:Nika Beridze"]')
    url = own(p, 'x:Nika Beridze').locator('input').input_value()
    p.goto(url); p.wait_for_selector('#rdone')
    assert p.inner_text('#rdoneh') == 'Nika Beridze'
    txt = p.inner_text('#rdone')
    assert 'Beridze family told the couple you are coming' in txt and 'Meat' in txt and 'ask them' in txt, txt
    assert p.locator('#rform').count() == 0 and p.locator('.rown').count() == 0 and p.locator('[data-rchange]').count() == 0
    assert 'nuts' not in p.inner_text('#guest') and 'ლაშა' not in p.inner_text('#guest')
    p.click('[data-glang=ka]')
    assert 'სიაში ხარ' in p.inner_text('#rdone')
    c.close()

@test
def no_own_pages_on_free_weddings(pw, base):
    c, p = rsvp(pw, base, ev=event(plan='free'))
    assert p.is_visible('.rinvited') and p.locator('.rown').count() == 0
    c.close()

@test
def a_turned_off_link_says_so(pw, base):
    c, p = rsvp(pw, base)
    call(p, 'person_link', p_token='tokBeridze', p_member='g09')
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.guest_links[0].revoked = true; localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    p.click('[data-oget="m:g09"]')
    assert own(p, 'm:g09').locator('.gerr').inner_text() == 'The couple turned this link off.'
    assert own(p, 'm:g09').locator('[data-oget]').is_visible(), 'they can ask again'
    c.close()

@test
def a_plus_ones_link_stays_with_them_when_the_answer_changes(pw, base):
    # Q1: links were kept by the plus-one's place in the list, so removing the first showed their link under the next
    two = dict(ANS, extras=[{'name': 'Nika Beridze', 'meal': 'meat'}, {'name': 'Mari Beridze', 'meal': ''}])
    c, p = rsvp(pw, base, inv=invite(answer=two, extra_allowed=2))
    p.click('[data-oget="x:Nika Beridze"]')
    nika = own(p, 'x:Nika Beridze').locator('input').input_value()
    p.click('[data-rchange]'); p.wait_for_selector('#rform')
    p.click('[data-xdel="0"]'); p.click('.rsend'); p.wait_for_selector('#rdone')
    assert own(p, 'x:Nika Beridze').count() == 0
    mari = own(p, 'x:Mari Beridze')
    assert mari.inner_text().startswith('Mari Beridze') and mari.locator('input').count() == 0, 'Nika\'s link is not shown under Mari'
    assert nika not in p.content()
    assert not c.errors, c.errors
    c.close()
