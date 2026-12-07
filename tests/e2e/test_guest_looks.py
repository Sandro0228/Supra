"""GP3a (migration 022): a guest chooses the colours of their character through their own link (mock mirrors the server)."""
import copy
from harness import test, PLAN
from test_rsvp import event, invite, rsvp
from test_person_links import call

def link(p, gid='g09'):
    return call(p, 'person_link', p_token='tokBeridze', p_member=gid)['token']

def db(p, k):
    return p.evaluate("k => JSON.parse(localStorage.getItem('mockdb'))[k] || []", k)

@test
def a_guest_chooses_palette_colours_and_is_drawn_with_them(pw, base):
    d = copy.deepcopy(PLAN); d['guests']['g01']['look']['outfit'] = 'suit'
    c, p = rsvp(pw, base, ev=event(data=d))
    tok = link(p)
    assert call(p, 'rsvp_get', p_token=tok)['person']['colors'] is True
    # g09 wears a tuxedo in the fixture: hair and beard change, the clothes colour is dropped
    j = call(p, 'look_set', p_token=tok, p_look={'hairColor': '#d2ae6b', 'outfitColor': '#3D7EA6'})
    assert j == {'status': 'ok', 'look': {'hairColor': '#D2AE6B'}}, j
    m = call(p, 'rsvp_get', p_token=tok)['invite']['members'][0]['look']
    assert m['hairColor'] == '#D2AE6B' and m['outfitColor'] == '#6F8F72' and 'skin' in m, m
    hh = call(p, 'rsvp_get', p_token='tokBeridze')['invite']['members'][1]['look']
    assert hh['hairColor'] == '#D2AE6B', 'the household page draws it too'
    t1 = link(p, 'g01')
    assert call(p, 'look_set', p_token=t1, p_look={'outfitColor': '#3d7ea6'})['look'] == {'outfitColor': '#3D7EA6'}
    for bad in ({'skin': '#FDCB9F'}, {'hairColor': '#123456'}, {'outfit': 'gown'}):
        assert 'error' in call(p, 'look_set', p_token=tok, p_look=bad), bad
    assert call(p, 'look_set', p_token=tok, p_look={})['look'] == {}
    assert [x['gid'] for x in db(p, 'guest_looks')] == ['g01'], 'an empty look takes the choice back'
    assert call(p, 'look_set', p_token='tokBeridze', p_look={'hairColor': '#1E1916'})['status'] == 'unavailable'
    c.close()

@test
def colours_are_closed_on_free_when_off_and_for_the_couple(pw, base):
    c, p = rsvp(pw, base, ev=event(plan='free'))
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.guest_links = [{id: 'gl1', event_id: 'ev1', invite_id: 'i1', token: 'personTok1234567', gid: 'g09', extra_name: null, revoked: false}];
      localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    assert call(p, 'look_set', p_token='personTok1234567', p_look={'hairColor': '#1E1916'})['status'] == 'locked'
    assert call(p, 'rsvp_get', p_token='personTok1234567')['person']['colors'] is False
    c.close()
    d = copy.deepcopy(PLAN); d['event']['looksOff'] = True
    c, p = rsvp(pw, base, ev=event(data=d))
    tok = link(p)
    assert call(p, 'look_set', p_token=tok, p_look={'hairColor': '#1E1916'})['status'] == 'off'
    assert call(p, 'rsvp_get', p_token=tok)['person']['colors'] is False
    c.close()
    d = copy.deepcopy(PLAN); d['guests']['g09']['host'] = 'bride'
    c, p = rsvp(pw, base, ev=event(data=d))
    assert call(p, 'look_set', p_token=link(p), p_look={'hairColor': '#1E1916'})['status'] == 'off', 'never the couple'
    c.close()

@test
def a_plus_one_chooses_once_the_planner_added_them(pw, base):
    ans = {'members': {'g01': {'coming': True, 'meal': ''}, 'g09': {'coming': True, 'meal': ''}},
           'extras': [{'name': 'Nika Beridze', 'meal': ''}], 'allergies': '', 'message': ''}
    c, p = rsvp(pw, base, inv=invite(answer=ans))
    tok = call(p, 'person_link', p_token='tokBeridze', p_extra='Nika Beridze')['token']
    assert call(p, 'look_set', p_token=tok, p_look={'outfitColor': '#9C3F3A'})['status'] == 'later'
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.events[0].data.rsvpExtra = {g10: {inv: 'i1', name: 'Nika Beridze'}}; localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    assert call(p, 'look_set', p_token=tok, p_look={'outfitColor': '#9C3F3A'})['status'] == 'ok'
    assert db(p, 'guest_looks')[0]['gid'] == 'g10'
    c.close()

# GP3b: the person's own page

def own_page(pw, base, gid='g01', ev=None, **kw):
    d = copy.deepcopy(PLAN); d['guests']['g01']['look']['outfit'] = 'suit'
    c, p = rsvp(pw, base, ev=ev or event(data=d), **kw)
    p.goto(base + '/r/' + link(p, gid)); p.wait_for_selector('#guest h1')
    return c, p

@test
def a_guest_chooses_their_colours_on_their_own_page(pw, base):
    c, p = own_page(pw, base)
    box = p.locator('.rlook')
    assert box.locator('h2').inner_text() == 'Your colours'
    p.click('[data-lkopen]')
    assert [x.inner_text() for x in box.locator('.rlookl').all()] == ['Hair colour', 'Beard colour', 'Outfit colour']
    assert box.locator('[data-lk=hairColor][aria-checked=true]').get_attribute('data-v') == '#1E1916', 'starts from their drawing'
    before = box.locator('.rlookface').inner_html()
    p.click('[data-lk=hairColor][data-v="#B4472C"]')
    assert box.locator('.rlookface').inner_html() != before, 'the drawing shows the colour at once'
    p.focus('[data-lk=outfitColor][aria-checked=true]'); p.keyboard.press('ArrowRight')
    on = box.locator('[data-lk=outfitColor][aria-checked=true]')
    assert on.get_attribute('data-v') == '#8E7CC3' and p.evaluate("document.activeElement.dataset.v") == '#8E7CC3'
    assert db(p, 'guest_looks') == [], 'nothing is saved before Save'
    p.click('[data-lksave]'); p.wait_for_selector('[data-lkopen]')
    assert 'The couple will see your colours.' in box.inner_text()
    look = db(p, 'guest_looks')[0]['look']
    assert look == {'hairColor': '#B4472C', 'beardColor': '#1E1916', 'outfitColor': '#8E7CC3'}, look
    p.click('[data-lkopen]')
    assert box.locator('[data-lk=hairColor][aria-checked=true]').get_attribute('data-v') == '#B4472C'
    p.click('[data-lkcancel]')
    p.reload(); p.wait_for_selector('.rlook')
    p.click('[data-lkopen]')
    assert box.locator('[data-lk=hairColor][aria-checked=true]').get_attribute('data-v') == '#B4472C', 'kept after reload'
    p.click('[data-lkreset]'); p.wait_for_selector('[data-lkopen]')
    assert db(p, 'guest_looks') == [] and "couple's colours again" in box.inner_text()
    p.click('[data-lkopen]')
    assert box.locator('[data-lk=hairColor][aria-checked=true]').get_attribute('data-v') == '#1E1916'
    assert not c.errors, c.errors
    c.close()

@test
def colours_show_only_where_the_server_allows_them(pw, base):
    c, p = rsvp(pw, base)
    assert p.locator('.rlook').count() == 0, 'not on the household page'
    p.goto(base + '/r/' + link(p)); p.wait_for_selector('.rlook')
    p.click('[data-lkopen]')
    assert [x.inner_text() for x in p.locator('.rlookl').all()] == ['Hair colour'], 'no beard; a tuxedo keeps its colour'
    c.close()
    d = copy.deepcopy(PLAN); d['event']['looksOff'] = True
    c, p = own_page(pw, base, ev=event(data=d))
    assert p.locator('.rlook').count() == 0, 'turned off'
    c.close()
    c, p = rsvp(pw, base, ev=event(plan='free'))
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.guest_links = [{id: 'gl1', event_id: 'ev1', invite_id: 'i1', token: 'personTok1234567', gid: 'g01', extra_name: null, revoked: false}];
      localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    p.goto(base + '/r/personTok1234567'); p.wait_for_selector('#guest h1')
    assert p.locator('.rlook').count() == 0, 'free wedding'
    c.close()

@test
def colours_turned_off_meanwhile_close_the_section(pw, base):
    c, p = own_page(pw, base)
    p.click('[data-lkopen]'); p.click('[data-lk=hairColor][data-v="#D2AE6B"]')
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.events[0].data.event.looksOff = true; localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    p.click('[data-lksave]'); p.wait_for_selector('.rlook', state='detached')
    assert db(p, 'guest_looks') == []
    c.close()

@test
def colours_fit_phones_in_georgian(pw, base):
    c, p = own_page(pw, base, vp=(320, 700), is_mobile=True, has_touch=True)
    p.click('[data-glang=ka]'); p.click('[data-lkopen]')
    assert p.locator('.rlook h2').inner_text() == 'შენი ფერები'
    assert p.evaluate("document.documentElement.scrollWidth") <= 320
    assert p.evaluate("Math.min(...[...document.querySelectorAll('.rsw')].map(e=>e.getBoundingClientRect().width))") >= 44
    assert p.locator('.rlook [role=radiogroup][aria-labelledby]').count() == 3
    bad = p.evaluate("""[...document.querySelectorAll('button')].filter(b=>!b.getAttribute('type')||!(b.getAttribute('aria-label')||b.textContent.trim())).map(b=>b.outerHTML.slice(0,80))""")
    assert not bad, bad
    c.close()

@test
def choosing_colours_does_not_replay_the_thank_you(pw, base):
    from test_rsvp import invite
    ans = {'members': {'g01': {'coming': True, 'meal': ''}, 'g09': {'coming': True, 'meal': ''}},
           'extras': [], 'allergies': '', 'message': ''}
    c, p = own_page(pw, base, inv=invite(answer=ans))
    assert 'rseen' not in p.get_attribute('#rdone', 'class'), 'the first view plays it'
    p.click('[data-lkopen]'); p.click('[data-lk=hairColor][data-v="#9C6430"]')
    assert 'rseen' in p.get_attribute('#rdone', 'class')
    p.click('[data-lksave]'); p.wait_for_selector('[data-lkopen]')
    assert 'rseen' in p.get_attribute('#rdone', 'class')
    c.close()
