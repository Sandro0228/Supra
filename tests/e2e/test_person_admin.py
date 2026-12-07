"""GP2c: the couple see each invitation's person links in the planner: make, copy, turn off and on, renew."""
import json
from harness import Ctx, test
from test_invites import event, invite, open_tab, db
from test_rsvp_plan import seat_of

ANS = {'members': {'g01': {'coming': True, 'meal': ''}, 'g09': {'coming': True, 'meal': ''}},
       'extras': [{'name': 'Nika Beridze', 'meal': 'meat'}], 'allergies': '', 'message': ''}

def edit(p):
    p.click('[data-inv-row="i1"] [data-inv="edit"]'); p.wait_for_selector('.invown')
    return p.locator('.invown li')

@test
def couple_make_turn_off_and_renew_person_links(pw, base):
    c, p = open_tab(pw, base, [invite(answer=ANS, state='coming', coming_count=3)])
    rows = edit(p)
    assert rows.count() == 3 and 'Nika Beridze' in rows.nth(2).inner_text()
    assert p.inner_text('#ipl-h') == 'Their own links'
    rows.nth(1).locator('[data-inv="pl-make"]').click()
    p.wait_for_selector('.invown li:nth-child(2) .pill')
    ls = db(p, 'guest_links')
    assert len(ls) == 1 and ls[0]['gid'] == 'g09' and not ls[0]['revoked'], ls
    assert 'On' in rows.nth(1).inner_text() and 'Link made for' in p.inner_text('body')
    # plus-ones by name
    rows.nth(2).locator('[data-inv="pl-make"]').click()
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).guest_links.length === 2")
    assert db(p, 'guest_links')[1]['extra_name'] == 'Nika Beridze'
    # turn off and on again
    rows.nth(1).locator('[data-inv="pl-off"]').click()
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).guest_links[0].revoked === true")
    assert 'Off' in rows.nth(1).inner_text() and rows.nth(1).locator('[data-inv="pl-copy"]').count() == 0
    rows.nth(1).locator('[data-inv="pl-on"]').click()
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).guest_links[0].revoked === false")
    # a new link, after asking
    old = db(p, 'guest_links')[0]['token']
    rows.nth(1).locator('[data-inv="pl-rot"]').click()
    assert 'The old one stops working' in rows.nth(1).locator('.confirm').inner_text()
    rows.nth(1).locator('[data-inv="pl-rot-yes"]').click()
    p.wait_for_function("t => JSON.parse(localStorage.getItem('mockdb')).guest_links[0].token !== t", arg=old)
    assert not c.errors, c.errors
    c.close()

@test
def the_guest_card_says_who_has_their_own_link(pw, base):
    link = dict(id='gl1', event_id='ev1', invite_id='i1', token='personTok123456789012', gid='g09', extra_name=None,
                revoked=False, created_at='2026-12-07T10:00:00Z')
    c, p = open_tab(pw, base, [invite()], extra="(()=>{const d=JSON.parse(localStorage.getItem('mockdb'));d.guest_links=%s;localStorage.setItem('mockdb',JSON.stringify(d))})();" % json.dumps([link]))
    for gid, has in (('g09', True), ('g01', False)):
        t, i = seat_of(p, gid)
        p.locator('.seat[data-t="%s"][data-i="%d"]' % (t, i)).click(); p.wait_for_selector('#right .invg')
        assert ('Has their own link' in p.inner_text('#right .invg')) == has, gid
    c.close()

@test
def free_weddings_see_person_links_locked(pw, base):
    c = Ctx(pw, base, session=True, viewport=(1440, 900), events=[event(plan='free')], invites=[invite()])
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.click('#tab-invites'); p.wait_for_selector('[data-inv-row="i1"]')
    p.click('[data-inv-row="i1"] [data-inv="edit"]'); p.wait_for_selector('.invform')
    box = p.locator('.invform .lockbox[data-lock="people"]')
    assert box.count() == 1 and 'A link for each person' in box.inner_text() and '79 ₾' in box.inner_text()
    box.locator('[data-getplan]').click()
    assert 'A link for each person with Standard' in p.inner_text('.modal, [role=dialog]')
    c.close()
