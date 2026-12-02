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
