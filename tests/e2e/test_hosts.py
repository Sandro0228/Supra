"""The couple as hosts (H1a): new plans start with the bride and groom in the middle of the head table, named from
the event name, in a gown and a tuxedo; they can't be removed or moved off it, and they aren't guests (counts, free
limit, picks, invitations)."""
import copy
from harness import Ctx, PLAN, test

def new_event(name='Nino & Giorgi', **kw):
    e = dict(id='ev1', owner='u1', name=name, slug='guestcode1', guest_page=False, data={}, public_data={},
             lookup_mode='prefix', lookup_pin_hash=None, show_tablemates=False, updated_at='seed', share_status='draft')
    e.update(kw); return e

def open_new(pw, base, name='Nino & Giorgi', lang='', path='/edit/ev1', **kw):
    c = Ctx(pw, base, events=[new_event(name, **kw)], extra="localStorage.setItem('supra.lang','%s');" % lang if lang else '')
    p = c.goto(path, wait='#plan .tbody')
    return c, p

S = lambda p: p.evaluate('window.__supraState()')
hosts = lambda s: {g['host']: g for g in s['guests'].values() if g.get('host')}
head = lambda s: next(t for t in s['tables'] if t['shape'] == 'head')

@test
def a_new_plan_starts_with_the_couple(pw, base):
    c, p = open_new(pw, base)
    s = S(p); h = hosts(s)
    assert (h['bride']['name'], h['groom']['name']) == ('Nino', 'Giorgi')
    assert (h['bride']['look']['outfit'], h['groom']['look']['outfit']) == ('gown', 'tuxedo')
    assert head(s)['seats'][1:3] == [h['bride']['id'], h['groom']['id']]   # the middle of the head table
    p.click('#tab-guests'); p.wait_for_selector('#find')
    assert '0 of 0 guests seated' in p.inner_text('#left .dhead')          # not guests
    assert p.locator('#stats .sides').count() == 0                         # nor in the side counts
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).events[0].data.guests")   # saved with the plan
    assert not c.errors, c.errors
    c.close()

@test
def the_couple_cant_be_removed_or_moved_off(pw, base):
    c, p = open_new(pw, base)
    bid = hosts(S(p))['bride']['id']
    p.click('#plan .seat[data-t="%s"][data-i="1"]' % head(S(p))['id']); p.wait_for_selector('#g-name')
    assert p.locator('[data-act=delguest]').count() == 0 and p.locator('[data-act=unseat]').count() == 0
    assert 'This is the bride' in p.inner_text('.hostnote')
    # any change that moves them away puts them straight back, swapping with whoever took their seat
    p.evaluate("""() => import('/js/state.js').then(st => st.commit(() => {
        const S = window.__supraState(), h = S.tables.find(x => x.shape === 'head'), t = S.tables.find(x => x.shape !== 'head');
        const b = h.seats[1]; h.seats[1] = null; t.seats[0] = b;
    }))""")
    s = S(p); assert head(s)['seats'][1] == bid and bid not in next(t for t in s['tables'] if t['shape'] != 'head')['seats']
    assert not c.errors, c.errors
    c.close()

@test
def couple_names_are_changed_in_the_event_panel(pw, base):
    c, p = open_new(pw, base, path='/edit/ev1?panel=event')
    assert p.input_value('#cp-bride') == 'Nino' and p.input_value('#cp-groom') == 'Giorgi'
    p.fill('#cp-groom', 'Giorgi Kapanadze')
    p.wait_for_function("Object.values(window.__supraState().guests).some(g => g.host === 'groom' && g.name === 'Giorgi Kapanadze')")
    p.wait_for_function("Object.values(JSON.parse(localStorage.getItem('mockdb')).events[0].data.guests).some(g => g.name === 'Giorgi Kapanadze')")
    c.close()

@test
def the_couple_is_not_counted_picked_or_invited(pw, base):
    c, p = open_new(pw, base, plan='free')
    p.click('#tab-guests'); p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")
    p.fill('#bulk', '\n'.join('Guest %d' % i for i in range(40))); p.click('[data-act=bulk]')
    assert len([g for g in S(p)['guests'].values() if not g.get('host')]) == 40   # 40 guests fit: the couple don't count
    assert '40 of 40' in p.inner_text('.planmeter')
    p.fill('#bulk', 'One more'); p.click('[data-act=bulk]')
    p.wait_for_selector('#modalroot .modal')                                 # the 41st guest asks for the pass
    p.keyboard.press('Escape')
    c.close()
    c, p = open_new(pw, base)
    p.click('[data-view=list]')
    assert p.locator('#listview [data-pick]').count() == 0                  # no checkbox for the couple
    p.click('#tab-invites'); p.wait_for_selector('#left .invstats')
    assert p.locator('[data-inv="groups"]').count() == 0                     # nobody to invite yet
    c.close()

@test
def home_counts_leave_the_couple_out(pw, base):
    c = Ctx(pw, base, events=[new_event()]); p = c.goto('/edit/ev1', wait='#plan .tbody')
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).events[0].data.guests")
    p.goto(base + '/'); p.wait_for_selector('.ev')
    assert 'Start with your guest list' in p.inner_text('.nextstep') and 'No guests yet' in p.inner_text('.ev')
    c.close()

@test
def the_couple_in_georgian(pw, base):
    c, p = open_new(pw, base, name='ნინო და გიორგი', lang='ka', path='/edit/ev1?panel=event')
    h = hosts(S(p))
    assert (h['bride']['name'], h['groom']['name']) == ('ნინო', 'გიორგი')
    assert 'წყვილი' in p.inner_text('.couple legend')
    c.close()

@test
def plan_title_and_card_treat_the_couple_as_hosts(pw, base):
    c, p = open_new(pw, base)
    assert '0 guests' in p.text_content('#plan') and '2 guests' not in p.text_content('#plan')
    p.click('#plan .seat[data-t="%s"][data-i="2"]' % head(S(p))['id']); p.wait_for_selector('#g-name')
    assert p.locator('[data-gside]').count() == 0 and 'This is the groom' in p.inner_text('.hostnote')
    c.close()

# ---- H1c: older plans are offered, once, to make their gown and tuxedo pair the couple ----

def old_plan(pw, base, lang='', path='/edit/ev1?panel=guests'):
    c = Ctx(pw, base, extra="localStorage.setItem('supra.lang','%s');" % lang if lang else '')   # the fixture: no hosts
    p = c.goto(path, wait='#left .dhead')
    return c, p

@test
def an_older_plan_is_asked_about_its_couple(pw, base):
    c, p = old_plan(pw, base)
    box = p.inner_text('.hostoffer')
    assert 'Are ნინო კაპანაძე and ლაშა ბერიძე the bride and groom?' in box, box   # the gown and the tuxedo beside her
    p.click('[data-act=hosts-yes]')
    s = S(p); h = hosts(s)
    assert (h['bride']['id'], h['groom']['id']) == ('g02', 'g01') and s['event']['hostsAsked'] is True
    assert head(s)['seats'][1:3] == ['g02', 'g01']                      # moved to the middle of the head table
    assert p.locator('.hostoffer').count() == 0
    assert '16 guests seated' in p.inner_text('#left .dhead') or 'of 16' in p.inner_text('#left .dhead')
    p.click('#undo')                                                    # one undoable step
    assert not hosts(S(p)) and p.locator('.hostoffer').count() == 1
    assert not c.errors, c.errors
    c.close()

@test
def not_now_is_remembered(pw, base):
    c, p = old_plan(pw, base, path='/edit/ev1?panel=event')
    assert p.locator('#left .hostoffer').count() == 1                   # in the Event panel too
    p.click('[data-act=hosts-no]')
    assert p.locator('.hostoffer').count() == 0 and not hosts(S(p))
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).events[0].data.event.hostsAsked === true")
    p.reload(); p.wait_for_selector('#left .dhead')
    assert p.locator('.hostoffer').count() == 0                         # never asked again
    c.close()

@test
def plans_with_a_couple_or_no_clear_pair_are_not_asked(pw, base):
    c, p = open_new(pw, base, path='/edit/ev1?panel=guests')           # new plans already have the couple
    p.wait_for_selector('#left .dhead'); assert p.locator('.hostoffer').count() == 0
    c.close()
    P = copy.deepcopy(PLAN); P['guests']['g03']['look']['outfit'] = 'gown'   # two gowns: no clear pair
    ev = new_event(data=P)
    c = Ctx(pw, base, events=[ev]); p = c.goto('/edit/ev1?panel=guests', wait='#left .dhead')
    assert p.locator('.hostoffer').count() == 0
    c.close()

@test
def couple_offer_in_georgian(pw, base):
    c, p = old_plan(pw, base, lang='ka')
    assert 'ნინო კაპანაძე და ლაშა ბერიძე პატარძალი და სიძე არიან?' in p.inner_text('.hostoffer')
    assert p.inner_text('[data-act=hosts-yes]') == 'დიახ, ისინი წყვილი არიან'
    c.close()

# ---- H1d: marking the couple by hand on a guest's card, when H1c can't tell ----

def no_pair(pw, base, lang='', path='/edit/ev1'):
    P = copy.deepcopy(PLAN); P['guests']['g03']['look']['outfit'] = 'gown'          # two gowns: H1c can't tell
    P['guests']['g01']['role'] = 'bestman'
    c = Ctx(pw, base, events=[new_event(data=P)], extra="localStorage.setItem('supra.lang','%s');" % lang if lang else '')
    p = c.goto(path, wait='#plan .tbody')
    return c, p

def open_card(p, i):
    p.click('#plan .seat[data-t="th"][data-i="%d"]' % i); p.wait_for_selector('#g-name')
    p.evaluate("document.querySelectorAll('#right details').forEach(d=>d.open=true)")

@test
def the_couple_can_be_marked_by_hand(pw, base):
    c, p = no_pair(pw, base, path='/edit/ev1?panel=event')
    p.wait_for_selector('#left .dhead')
    assert p.locator('.hostoffer').count() == 0
    assert 'Open the seat of either of them' in p.inner_text('#left .mhhint')       # the Event panel says where
    seats0 = head(S(p))['seats'][:]
    open_card(p, 3)                                                                 # ანა ხუციშვილი, at the end
    gid = seats0[3]
    assert [p.inner_text(x) for x in ['[data-act=mkhost-bride]', '[data-act=mkhost-groom]']] == ['This is the bride', 'This is the groom']
    p.click('[data-act=mkhost-bride]')
    s = S(p); g = s['guests'][gid]
    assert (g['host'], g['side'], g['look']['outfit']) == ('bride', 'bride', 'gown')
    assert head(s)['seats'][1] == gid                                               # the middle of the head table (bride first)
    assert p.input_value('#g-name') == g['name'] and p.evaluate("document.activeElement.id") == 'g-name'   # still her card
    assert p.locator('[data-act^=mkhost]').count() == 0                             # nothing to mark on a host's card
    assert 'is the bride now' in p.inner_text('body')
    # the groom: only that choice is left; his role goes, he moves beside her
    open_card(p, 0); gid2 = head(S(p))['seats'][0]
    assert p.locator('[data-act=mkhost-bride]').count() == 0
    p.click('[data-act=mkhost-groom]')
    s = S(p); h = hosts(s)
    assert (h['bride']['id'], h['groom']['id']) == (gid, gid2) and head(s)['seats'][1:3] == [gid, gid2]
    assert 'role' not in h['groom'] and s['event']['hostsAsked'] is True
    open_card(p, 0); assert p.locator('[data-act^=mkhost]').count() == 0            # both there: no more choices
    p.click('#tab-event'); p.wait_for_selector('#cp-bride')
    assert p.locator('.mhhint').count() == 0 and p.input_value('#cp-groom') == h['groom']['name']
    p.click('#undo'); assert set(hosts(S(p))) == {'bride'}                          # one Undo each
    p.click('#undo'); assert not hosts(S(p)) and head(S(p))['seats'] == seats0
    assert not c.errors, c.errors
    c.close()

@test
def marking_the_couple_in_georgian(pw, base):
    c, p = no_pair(pw, base, lang='ka', path='/edit/ev1?panel=event')
    p.wait_for_selector('#left .mhhint')
    assert '„ეს პატარძალია“' in p.inner_text('#left .mhhint')
    open_card(p, 3)
    assert p.inner_text('[data-act=mkhost-groom]') == 'ეს სიძეა'
    p.click('[data-act=mkhost-groom]')
    assert 'ახლა სიძეა' in p.inner_text('body')
    assert not c.errors, c.errors
    c.close()
