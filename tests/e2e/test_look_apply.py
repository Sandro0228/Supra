"""GP3c: the planner brings the colours guests chose on their own page into the plan, once, in one undoable step."""
import json, copy
from harness import Ctx, test, PLAN
from test_invites import event, invite, open_tab, db

def looks(*rows):
    rs = [dict(id='lk-' + gid, event_id='ev1', gid=gid, look=look, updated_at='2026-12-07T10:00:00.000Z', applied_at=at)
          for gid, look, at in rows]
    return "(()=>{const d=JSON.parse(localStorage.getItem('mockdb'));d.guest_looks=%s;localStorage.setItem('mockdb',JSON.stringify(d))})();" % json.dumps(rs)

def planner(pw, base, rows, ev=None, **kw):
    c = Ctx(pw, base, session=True, viewport=(1440, 900), events=[ev or event()], invites=[invite()], extra=looks(*rows), **kw)
    p = c.goto('/edit/ev1', wait='#plan .tbody')
    return c, p

def S(p):
    return p.evaluate("JSON.parse(JSON.stringify(window.__supraState()))")

def wait_applied(p):
    p.wait_for_function("()=>(JSON.parse(localStorage.getItem('mockdb')).guest_looks||[]).every(x=>x.applied_at)", timeout=8000)

@test
def guest_colours_come_into_the_plan_once_and_undo(pw, base):
    c, p = planner(pw, base, [('g05', {'hairColor': '#9C6430', 'outfitColor': '#3D7EA6'}, None),
                               ('g07', {'hairColor': '#9C6430'}, '2026-12-07T11:00:00Z'),
                               ('gone', {'hairColor': '#9C6430'}, None)])
    p.wait_for_function("()=>window.__supraState().guests.g05.look.hairColor==='#9C6430'", timeout=8000)
    before = PLAN['guests']['g05']['look']
    L = S(p)['guests']['g05']['look']
    assert L['outfitColor'] == ('#3D7EA6' if before['outfit'] not in ('gown', 'tuxedo') else before['outfitColor']), L
    assert L['guest'] is True and L['hand'] is True and L['skin'] == before['skin'], L
    assert S(p)['guests']['g07']['look'] == PLAN['guests']['g07']['look'], 'already applied: left alone'
    assert '1 guest chose new colours' in p.inner_text('body')
    p.wait_for_function("()=>JSON.parse(localStorage.getItem('mockdb')).guest_looks[0].applied_at", timeout=8000)
    assert db(p, 'guest_looks')[2]['applied_at'] is None, 'a guest no longer in the plan stays pending'
    p.click('#undo')
    assert S(p)['guests']['g05']['look'] == before, 'undo takes the colours back out'
    p.wait_for_timeout(1800)
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(800)
    assert S(p)['guests']['g05']['look'] == before, 'applied once: an undone choice does not come back'
    assert 'chose new colours' not in p.inner_text('body')
    assert not c.errors, c.errors
    c.close()

@test
def guest_card_says_the_colours_are_the_guests(pw, base):
    c, p = planner(pw, base, [('g05', {'hairColor': '#9C6430'}, None)])
    p.wait_for_function("()=>window.__supraState().guests.g05.look.guest", timeout=8000)
    p.focus('.seat[data-t=t1][data-i="0"]'); p.keyboard.press('Enter'); p.wait_for_selector('#g-name')
    if p.locator('details[data-sec="look"]:not([open])').count(): p.click('details[data-sec="look"] summary')
    assert p.inner_text('.lkby') == 'Colours chosen by the guest'
    p.click('[data-look="hairColor"][data-v="#1E1916"]')
    assert p.locator('.lkby').count() == 0 and 'guest' not in S(p)['guests']['g05']['look'], 'changed by hand'
    c.close()

@test
def couple_turn_colour_choice_off_and_free_shows_the_lock(pw, base):
    c, p = open_tab(pw, base, [invite()])
    assert p.is_checked('#rs-looks')
    p.uncheck('#rs-looks')
    assert S(p)['event']['looksOff'] is True
    p.check('#rs-looks')
    assert 'looksOff' not in S(p)['event']
    c.close()
    c = Ctx(pw, base, session=True, viewport=(1440, 900), events=[event(plan='free')], invites=[invite()])
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(200)
    p.click('#tab-invites'); p.wait_for_selector('[data-lock="looks"]')
    assert p.locator('#rs-looks').count() == 0
    box = p.locator('[data-lock="looks"]')
    assert 'Guests choose their colours' in box.inner_text()
    box.locator('[data-getplan]').click()
    assert 'Guests choose their colours with Standard' in p.inner_text('.modal, dialog, [role=dialog]')
    c.close()
