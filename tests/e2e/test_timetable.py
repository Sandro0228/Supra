"""T1 day timetable: the couple list the parts of the day (church, civil registration, reception) in the Event panel;
they are kept in time order in the plan, can be removed and undone, and the invitation cards list them."""
from harness import test
from test_invites import open_tab, last_save
from test_cards import open_cards, card_text, five_invites

def event_tab(pw, base, **kw):
    c, p = open_tab(pw, base, **kw)
    p.click('#tab-event'); p.wait_for_selector('#ev-name')
    return c, p

def add(p, name, time, place=''):
    p.click(f'[data-ttadd="{name}"]'); p.wait_for_timeout(100)
    assert p.evaluate("document.activeElement.dataset.tt") == 'time', 'a suggested part starts at its time'
    p.fill(':focus', time); p.keyboard.press('Tab'); p.wait_for_timeout(100)
    if place:
        sel = f'[data-ti="{p.evaluate("document.activeElement.dataset.ti")}"][data-tt=place]'
        p.fill(sel, place); p.keyboard.press('Tab'); p.wait_for_timeout(100)

NAMES = "[...document.querySelectorAll('.ttpart [data-tt=name]')].map(i => i.value)"

@test
def parts_are_added_kept_in_time_order_and_saved(pw, base):
    c, p = event_tab(pw, base)
    assert p.locator('.ttpart').count() == 0
    add(p, 'Reception', '19:00', 'Restaurant Iveria')
    add(p, 'Church ceremony', '15:00', 'Sameba Cathedral')
    add(p, 'Civil registration', '13:00')
    assert p.evaluate(NAMES) == ['Civil registration', 'Church ceremony', 'Reception']
    # a suggestion already used is not offered again
    assert p.locator('[data-ttadd="Reception"]').count() == 0 and p.locator('[data-ttadd="Photos"]').count() == 1
    saved = last_save(p, 'data')['data']['event']['parts']
    assert [(x['name'], x['time'], x['place']) for x in saved] == [
        ('Civil registration', '13:00', ''), ('Church ceremony', '15:00', 'Sameba Cathedral'), ('Reception', '19:00', 'Restaurant Iveria')]
    # each part is a named group; the remove buttons say which part
    assert p.evaluate("[...document.querySelectorAll('.ttpart')].map(g => g.getAttribute('aria-label'))") == \
        ['Civil registration', 'Church ceremony', 'Reception']
    assert not c.errors, c.errors
    c.close()

@test
def a_blank_part_a_bad_map_link_remove_and_undo(pw, base):
    c, p = event_tab(pw, base)
    p.click('[data-ttadd=""]'); p.wait_for_timeout(100)
    assert p.evaluate("document.activeElement.dataset.tt") == 'name'
    p.fill(':focus', 'Supra at home'); p.keyboard.press('Tab'); p.wait_for_timeout(100)
    tid = p.evaluate("document.querySelector('.ttpart [data-tt=name]').dataset.ti")
    p.fill(f'[data-ti="{tid}"][data-tt=map]', 'javascript:alert(1)'); p.keyboard.press('Tab'); p.wait_for_timeout(100)
    assert p.get_attribute(f'[data-ti="{tid}"][data-tt=map]', 'aria-invalid') == 'true'
    p.click(f'[data-ttdel="{tid}"]'); p.wait_for_timeout(100)
    assert p.locator('.ttpart').count() == 0
    assert p.evaluate("document.activeElement.dataset.ttadd") == '', 'focus goes to Add a part'
    p.keyboard.press('Control+z'); p.wait_for_timeout(150)
    assert p.evaluate(NAMES) == ['Supra at home']
    c.close()

@test
def at_most_six_parts(pw, base):
    c, p = event_tab(pw, base)
    for _ in range(6):
        p.click('[data-ttadd=""]'); p.wait_for_timeout(60)
    assert p.locator('.ttpart').count() == 6
    assert p.locator('[data-ttadd]').count() == 0 and 'Up to 6 parts' in p.inner_text('.ttfield')
    c.close()

@test
def cards_list_the_parts_instead_of_time_and_venue(pw, base):
    c, p = event_tab(pw, base, invites=five_invites())
    add(p, 'Church ceremony', '15:00', 'Sameba Cathedral')
    add(p, 'Reception', '19:00', 'Restaurant Iveria')
    p.click('#tab-invites'); p.wait_for_selector('#left .invstats')
    open_cards(p)
    p.click('[data-card-lang=en]'); p.wait_for_timeout(150)
    txt = card_text(p)
    assert '15:00  Church ceremony · Sameba Cathedral' in txt and '19:00  Reception · Restaurant Iveria' in txt, txt
    # with a timetable the card doesn't ask for the start time and venue
    assert not p.is_visible('.notice [data-panel=event]')
    assert not c.errors, c.errors
    c.close()

@test
def timetable_in_georgian(pw, base):
    c, p = event_tab(pw, base)
    p.click('[data-lang=ka]'); p.wait_for_timeout(150)
    assert 'დღის განრიგი' in p.inner_text('.ttfield')
    for n in ('ჯვრისწერა', 'ხელის მოწერა', 'სუფრა'):
        assert p.locator(f'[data-ttadd="{n}"]').count() == 1
    add(p, 'ჯვრისწერა', '15:00')
    assert p.evaluate(NAMES) == ['ჯვრისწერა']
    c.close()

@test
def phone_controls_are_44px(pw, base):
    c, p = open_tab(pw, base, vp=(390, 844))
    p.keyboard.press('Escape'); p.wait_for_timeout(200)     # the Invitations sheet is modal on phones
    p.click('#tab-event'); p.wait_for_selector('#ev-name')
    p.click('[data-ttadd=""]'); p.wait_for_timeout(100)
    small = p.evaluate("[...document.querySelectorAll('.ttfield button')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent)")
    assert not small, small
    c.close()

# T2: the test double answers like migration 015 (tests/sql/120_timetable_test.sql checks the real one).
TRICKY = [
    dict(id='p1', name='Civil registration', time='13:00', place='Palace of Rituals', map='https://maps.example/rituals', note='SECRET_NOTE'),
    dict(id='p2', name='  Church ceremony  ', time='25:99', place='', map='javascript:alert(1)'),
    dict(id='p3', name='', time='19:00', place='Restaurant Iveria', map='http://plain.example'),
    dict(id='p4', name='   ', place=' '),
    dict(name='No id', place='Somewhere'),
    'not an object',
    dict(id='p5', name='Photos'),
    dict(id='p6', name='Dinner'),
    dict(id='p7', name='x' * 100, place='y' * 300),
    dict(id='p8', name='Seventh: past the limit of six'),
]
RSVP = "t => window.supabase.createClient().rpc('rsvp_get', {p_token: t}).then(r => r.data)"

@test
def invitation_links_get_a_cleaned_timetable(pw, base):
    from test_invites import plan, event, invite
    P = plan(); P['event']['parts'] = TRICKY
    c, p = open_tab(pw, base, ev=event(data=P), invites=[invite(), invite(id='i2', token='tokFriends', name='Friends', parts=['p3'])])
    j = p.evaluate(RSVP, 'tokFriends')
    assert j['event']['partsWho'] == 'guests'
    parts = j['event']['parts']
    assert [x['id'] for x in parts] == ['p1', 'p2', 'p3', 'p5', 'p6', 'p7'], parts
    assert parts[0] == dict(id='p1', name='Civil registration', time='13:00', place='Palace of Rituals', map='https://maps.example/rituals')
    assert parts[1] == dict(id='p2', name='Church ceremony') and parts[2] == dict(id='p3', time='19:00', place='Restaurant Iveria')
    assert len(parts[5]['name']) == 60 and len(parts[5]['place']) == 200
    assert 'SECRET' not in str(j) and 'javascript' not in str(j) and 'Seventh' not in str(j)
    # the couple decide: each household sees its own parts, every part while none were picked
    P['event']['partsWho'] = 'couple'
    p.evaluate("d => { const db = JSON.parse(localStorage.getItem('mockdb')); db.events[0].data = d; localStorage.setItem('mockdb', JSON.stringify(db)) }", P)
    assert [x['id'] for x in p.evaluate(RSVP, 'tokFriends')['event']['parts']] == ['p3']
    assert len(p.evaluate(RSVP, 'tokBeridze')['event']['parts']) == 6
    c.close()

# T3: the RSVP page shows the household's timetable.
DAY = [dict(id='p1', name='Civil registration', time='13:00', place='Palace of Rituals', map='https://maps.example/rituals'),
       dict(id='p2', name='Church ceremony', time='15:00', place='Sameba Cathedral', map='javascript:alert(1)'),
       dict(id='p3', name='Reception', time='19:00', place='Restaurant Iveria', map='https://maps.example/iveria')]

def rsvp_with(pw, base, who='guests', parts_of=None, vp=(390, 844)):
    import copy
    from harness import PLAN
    import test_rsvp as R
    P = copy.deepcopy(PLAN); P['event']['parts'] = DAY
    if who == 'couple': P['event']['partsWho'] = 'couple'
    inv = R.invite(parts=parts_of) if parts_of is not None else R.invite()
    return R.rsvp(pw, base, inv=inv, ev=R.event(data=P), vp=vp)

ROWS = "[...document.querySelectorAll('.rtt li')].map(li => li.innerText.replace(/\\s+/g, ' ').trim())"

@test
def the_rsvp_page_shows_the_day(pw, base):
    c, p = rsvp_with(pw, base)
    assert p.inner_text('#rtt-h') == 'The day'
    rows = p.evaluate(ROWS)
    assert len(rows) == 3 and rows[0].startswith('13:00 Civil registration Palace of Rituals'), rows
    # map links: only https ones, each named after its part for screen readers
    links = p.evaluate("[...document.querySelectorAll('.rtt a')].map(a => [a.getAttribute('href'), a.textContent, a.target, a.rel])")
    assert links == [['https://maps.example/rituals', 'Open map: Civil registration', '_blank', 'noopener noreferrer'],
                     ['https://maps.example/iveria', 'Open map: Reception', '_blank', 'noopener noreferrer']], links
    # the timetable says where and when: the header keeps the date only, without the single venue line
    head = p.inner_text('.rhead')
    assert '12 June 2027' in head and '18:00' not in head and p.locator('.rvenue').count() == 0, head
    # it stays after answering
    for gid in ('g01', 'g09'):
        p.locator('[data-mid="%s"] .rc-yes' % gid).click()
    p.click('.rsend'); p.wait_for_selector('#rdone')
    assert len(p.evaluate(ROWS)) == 3
    assert p.evaluate("[...document.querySelectorAll('.rtt a')].every(a => a.getBoundingClientRect().height >= 44)")
    assert not c.errors, c.errors
    c.close()

@test
def a_household_sees_only_its_parts_when_the_couple_decide(pw, base):
    c, p = rsvp_with(pw, base, who='couple', parts_of=['p3'])
    rows = p.evaluate(ROWS)
    assert len(rows) == 1 and 'Reception' in rows[0] and 'Church' not in p.inner_text('body'), rows
    c.close()

@test
def without_a_timetable_the_page_is_as_before(pw, base):
    import test_rsvp as R
    c, p = R.rsvp(pw, base)
    assert p.locator('.rtt').count() == 0 and p.locator('.rvenue').count() == 1
    assert '18:00' in p.inner_text('.rhead')
    c.close()

@test
def the_day_in_georgian(pw, base):
    c, p = rsvp_with(pw, base)
    p.click('[data-glang=ka]'); p.wait_for_timeout(100)
    assert p.inner_text('#rtt-h') == 'დღის განრიგი'
    assert 'რუკაზე ნახვა' in p.inner_text('.rtt')
    c.close()
