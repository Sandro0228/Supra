"""GP2a (migration 021): a link for each person of a household; it shows that person only and answers only for them."""
import copy, json
from harness import test, PLAN
from test_rsvp import event, invite, rsvp, stored

RPC = "async ([fn, args]) => { const m = await import('/js/core.js'); const r = await m.appState.SB.rpc(fn, args); return r.error ? {error: r.error.message} : r.data; }"

def call(p, fn, **args):
    return p.evaluate(RPC, [fn, args])

@test
def a_member_link_shows_and_answers_for_that_person_only(pw, base):
    c, p = rsvp(pw, base)
    j = call(p, 'person_link', p_token='tokBeridze', p_member='g09')
    assert j['status'] == 'ok' and len(j['token']) >= 16, j
    assert call(p, 'person_link', p_token='tokBeridze', p_member='g09')['token'] == j['token'], 'the same link again'
    assert call(p, 'person_link', p_token='tokBeridze', p_member='g02')['status'] == 'unknown'
    assert 'error' in call(p, 'person_link', p_token='tokBeridze')
    p.goto(base + '/r/' + j['token']); p.wait_for_selector('#guest:not([hidden]) h1')
    assert p.locator('[data-mid]').count() == 1 and p.locator('[data-mid="g09"]').count() == 1
    assert 'ლაშა' not in p.inner_text('#guest') and p.locator('[data-xadd]').count() == 0
    p.locator('[data-mid="g09"] .rc-yes').click(); p.select_option('[data-meal=g09]', 'fish')
    p.click('.rsend'); p.wait_for_selector('#rdone')
    a = stored(p)
    assert a['answer']['members'] == {'g09': {'coming': True, 'meal': 'fish'}} and a['state'] == 'coming', a
    # the household page keeps Teona's answer and asks the rest (GP2b)
    p.goto(base + '/r/tokBeridze'); p.wait_for_selector('#rform')
    assert p.is_checked('input[name="c-g09"][value="yes"]') and not p.is_checked('input[name="c-g01"][value="yes"]')
    assert not c.errors, c.errors
    c.close()

@test
def saying_no_alone_keeps_the_household_pending(pw, base):
    c, p = rsvp(pw, base)
    tok = call(p, 'person_link', p_token='tokBeridze', p_member='g09')['token']
    j = call(p, 'rsvp_answer', p_token=tok, p_answer={'members': {'g09': {'coming': False}, 'g01': {'coming': True}}, 'message': 'x'})
    assert j['status'] == 'ok' and (j['person']['kind'], j['person']['name']) == ('member', 'თეონა ბერიძე'), j
    s = stored(p)
    assert s['state'] == 'pending' and list(s['answer']['members']) == ['g09'] and s['answer']['message'] == '', s
    assert 'error' in call(p, 'rsvp_answer', p_token=tok, p_answer={'members': {'g01': {'coming': True}}})
    c.close()

@test
def a_plus_one_link_works_by_name_and_shows_their_seat_once_in_the_plan(pw, base):
    d = copy.deepcopy(PLAN); d['event']['seatsReady'] = True
    ans = {'members': {'g01': {'coming': True, 'meal': ''}, 'g09': {'coming': True, 'meal': ''}},
           'extras': [{'name': 'Nika Beridze', 'meal': 'meat'}], 'allergies': '', 'message': ''}
    c, p = rsvp(pw, base, ev=event(data=d), inv=invite(answer=ans))
    j = call(p, 'person_link', p_token='tokBeridze', p_extra='  nika  BERIDZE')
    assert j['status'] == 'ok', j
    g = call(p, 'rsvp_get', p_token=j['token'])
    assert (g['person']['kind'], g['person']['name']) == ('extra', 'Nika Beridze') and not g['person']['colors'] and g['invite']['members'] == [] and g['seats'] == [], g
    assert g['invite']['answer']['extras'][0]['meal'] == 'meat' and 'ლაშა' not in json.dumps(g, ensure_ascii=False)
    assert call(p, 'rsvp_answer', p_token=j['token'], p_answer={'members': {}})['status'] == 'readonly'
    # the planner added Nika as g10 (invApply): the link now shows their seat
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.events[0].data.rsvpExtra = {g10: {inv: 'i1', name: 'Nika Beridze'}}; localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    g = call(p, 'rsvp_get', p_token=j['token'])
    assert g['person']['name'] == 'ლევან გელაშვილი' and g['seats'][0]['seat'] == 6, g
    assert call(p, 'page_mark', p_token=j['token']) == 'small'
    c.close()

@test
def person_links_need_standard_and_stop_when_turned_off(pw, base):
    c, p = rsvp(pw, base, ev=event(plan='free'))
    assert call(p, 'person_link', p_token='tokBeridze', p_member='g09')['status'] == 'locked'
    c.close()
    c, p = rsvp(pw, base)
    tok = call(p, 'person_link', p_token='tokBeridze', p_member='g09')['token']
    p.evaluate("""() => { const db = JSON.parse(localStorage.getItem('mockdb'));
      db.guest_links[0].revoked = true; localStorage.setItem('mockdb', JSON.stringify(db)); }""")
    assert call(p, 'rsvp_get', p_token=tok)['status'] == 'unavailable'
    assert call(p, 'person_link', p_token='tokBeridze', p_member='g09')['status'] == 'off'
    assert call(p, 'page_mark', p_token=tok) is None
    c.close()
