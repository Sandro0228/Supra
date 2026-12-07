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
