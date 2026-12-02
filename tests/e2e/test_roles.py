"""Wedding-party roles (H2a): a Role on each guest's card, shown above their name tag and in the list view; the
couple's tags say Bride and Groom; roles never reach the guest page."""
import copy
from harness import Ctx, PLAN, test

def plan(**roles):
    P = copy.deepcopy(PLAN)
    P['guests']['g02']['host'] = 'bride'; P['guests']['g01']['host'] = 'groom'; P['event']['hostsAsked'] = True
    for gid, r in roles.items(): P['guests'][gid]['role'] = r
    return P

def open_plan(pw, base, P, lang='', extra='', wait='#plan .tbody'):
    ev = dict(id='ev1', owner='u1', name='Nino & Giorgi', slug='guestcode1', guest_page=True, data=P, public_data={},
              lookup_mode='prefix', lookup_pin_hash=None, show_tablemates=False, updated_at='seed', share_status='published', show_layout=True)
    c = Ctx(pw, base, events=[ev], extra=("localStorage.setItem('supra.lang','%s');" % lang if lang else '') + extra)
    return c, c.goto('/edit/ev1', wait=wait)

S = lambda p: p.evaluate('window.__supraState()')

@test
def a_role_is_set_on_the_guest_card_and_shown(pw, base):
    c, p = open_plan(pw, base, plan())
    p.click('#plan .seat[data-t="th"][data-i="2"]'); p.wait_for_selector('#g-name')   # g03
    p.evaluate("document.querySelectorAll('#right details').forEach(d=>d.open=true)")
    assert p.input_value('#g-role') == ''
    p.select_option('#g-role', 'bestman')
    assert S(p)['guests']['g03']['role'] == 'bestman'
    tag = p.text_content('#plan .tgrp[data-tg="th"]')
    assert 'Best man' in tag and 'Bride' in tag and 'Groom' in tag, tag   # the couple's tags say who they are
    p.click('#undo'); assert not S(p)['guests']['g03'].get('role')
    c.close()

@test
def the_couple_have_no_role_field(pw, base):
    c, p = open_plan(pw, base, plan())
    p.click('#plan .seat[data-t="th"][data-i="1"]'); p.wait_for_selector('#g-name')   # the bride
    p.evaluate("document.querySelectorAll('#right details').forEach(d=>d.open=true)")
    assert p.locator('#g-role').count() == 0
    c.close()

@test
def roles_show_in_the_list_view(pw, base):
    c, p = open_plan(pw, base, plan(g03='bestman', g05='bridesmaid'), extra="localStorage.setItem('supra.view','list');", wait='#listview .lvname')
    roles = p.eval_on_selector_all('#listview .lvrole', 'xs => xs.map(x => x.textContent)')
    assert {'Groom', 'Bride', 'Best man', 'Bridesmaid'} <= set(roles), roles
    c.close()

@test
def roles_never_reach_the_guest_page(pw, base):
    c, p = open_plan(pw, base, plan(g03='bestman'))
    pub = p.evaluate("window.supabase.createClient('x','y').rpc('public_plan', {p_token: 'guestcode1'}).then(r => JSON.stringify(r.data))")
    assert 'bestman' not in pub and '"role"' not in pub and '"host"' not in pub, pub[:300]
    c.close()

@test
def roles_in_georgian(pw, base):
    c, p = open_plan(pw, base, plan(g03='bestman', g04='maid'), lang='ka')
    tag = p.text_content('#plan .tgrp[data-tg="th"]')
    assert 'სიძის მეჯვარე' in tag and 'პატარძლის მეჯვარე' in tag and 'პატარძალი' in tag, tag
    c.close()

# ---- H2b: seat the wedding party beside the couple ----

def names_at_head(p):
    s = S(p); h = next(t for t in s['tables'] if t['shape'] == 'head')
    return [s['guests'][i]['name'] if i else None for i in h['seats']], h

@test
def the_wedding_party_sits_beside_the_couple(pw, base):
    # fixture head table: g01 groom, g02 bride, g03, g04; party spread over other tables
    P = plan(g05='maid', g06='bridesmaid', g13='bestman', g14='groomsman')
    c, p = open_plan(pw, base, P)
    p.click('#tab-guests'); p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")
    btn = p.locator('[data-act=seatparty]')
    assert btn.inner_text() == 'Seat the wedding party (4) beside the couple'
    btn.click()
    seats, h = names_at_head(p)
    G = S(p)['guests']; n = lambda gid: G[gid]['name']
    b = seats.index(n('g02')); g = seats.index(n('g01'))
    assert g == b + 1 and b == (len(seats) - 2) // 2                     # the couple exactly in the middle
    assert seats[b - 1] == n('g05') and seats[b - 2] == n('g06')        # maid of honour, then bridesmaid
    assert seats[g + 1] == n('g13') and seats[g + 2] == n('g14')        # best man, then groomsman
    assert n('g03') in seats and n('g04') in seats                      # who sat there before keeps a seat, further out
    s = S(p)
    for gid in ('g05', 'g06', 'g13', 'g14'):                            # nobody is in two seats
        assert sum(t['seats'].count(gid) for t in s['tables']) == 1, gid
    assert 'beside the couple' in p.inner_text('body')
    p.click('#undo'); assert names_at_head(p)[0][:2] == [n('g01'), n('g02')]   # one undoable step
    assert not c.errors, c.errors
    c.close()

@test
def no_party_button_without_roles_or_couple(pw, base):
    c, p = open_plan(pw, base, plan())                                   # couple, no roles
    p.click('#tab-guests'); assert p.locator('[data-act=seatparty]').count() == 0
    c.close()
    P = copy.deepcopy(PLAN); P['guests']['g05']['role'] = 'maid'          # roles, no couple
    c, p = open_plan(pw, base, P)
    p.click('#tab-guests'); assert p.locator('[data-act=seatparty]').count() == 0
    c.close()

@test
def party_button_in_the_event_panel_and_georgian(pw, base):
    c, p = open_plan(pw, base, plan(g05='maid'), lang='ka')
    p.click('#tab-event'); p.wait_for_selector('.couple')
    assert 'წყვილის გვერდით' in p.inner_text('.couple [data-act=seatparty]')
    c.close()
