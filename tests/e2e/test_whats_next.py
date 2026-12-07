"""GP4a: the invitation page says what's next: a countdown before the day, now and next on it, thanks afterwards."""
import copy
from harness import Ctx, test, PLAN
from test_rsvp import event, invite

PARTS = [{'id': 'p1', 'name': 'Church', 'time': '14:00', 'place': 'Sameba Cathedral', 'map': 'https://maps.example/sameba'},
         {'id': 'p2', 'name': 'Reception', 'time': '18:00', 'place': 'Restaurant Iveria', 'map': ''}]

def page(pw, base, at, parts=None, date='2027-06-12', vp=(390, 844), ev=None, **kw):
    d = copy.deepcopy(PLAN); d['event']['date'] = date
    if parts: d['event']['parts'] = parts
    c = Ctx(pw, base, session=False, viewport=vp, events=[event(data=d, **(ev or {}))], invites=[invite()], **kw)
    c.page.clock.install(time=at)
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    return c, p

def card(p):
    return p.locator('#rnext')

def rows(p):
    return [' '.join(r.evaluate("e => [...e.querySelectorAll('.rnl, b, .rtplace, a')].map(x => x.matches('a') ? 'map' : x.textContent).join(' ')").split()) for r in p.locator('#rnext li').all()]

@test
def before_the_day_a_countdown_and_how_it_starts(pw, base):
    c, p = page(pw, base, '2027-06-01T08:00:00Z')
    assert p.inner_text('#rnext-h') == 'In 11 days'
    assert rows(p) == [], 'without a timetable the header says when and where'
    assert p.evaluate("[...document.querySelectorAll('#guest section, #guest header')].map(e=>e.className)")[:2] == ['rhead', 'rnext']
    assert not c.errors, c.errors
    c.close()
    c, p = page(pw, base, '2027-06-11T19:30:00Z')   # 23:30 in Tbilisi
    assert p.inner_text('#rnext-h') == 'Tomorrow'
    c.close()
    c, p = page(pw, base, '2027-06-12T15:00:00Z')   # 19:00 on the day: the start time and venue are what's on
    assert rows(p) == ['Now 18:00 Restaurant Iveria map'], rows(p)
    assert card(p).locator('a').get_attribute('href') == 'https://maps.example/iveria'
    c.close()
    c, p = page(pw, base, '2027-06-11T20:30:00Z', parts=PARTS)   # 00:30 on the day in Tbilisi
    assert p.inner_text('#rnext-h') == 'Today is the day' and rows(p)[0].startswith('Next 14:00 Church'), rows(p)
    c.close()

@test
def on_the_day_now_and_next_follow_the_clock(pw, base):
    c, p = page(pw, base, '2027-06-12T09:59:00Z', parts=PARTS)   # 13:59
    assert rows(p) == ['Next 14:00 Church Sameba Cathedral map'], rows(p)
    p.clock.run_for(120000)
    p.wait_for_function("document.querySelectorAll('#rnext li').length === 2")
    assert rows(p) == ['Now 14:00 Church Sameba Cathedral map', 'Next 18:00 Reception Restaurant Iveria'], rows(p)
    p.clock.run_for(4 * 3600000)
    p.wait_for_function("document.querySelectorAll('#rnext li').length === 1")
    assert rows(p) == ['Now 18:00 Reception Restaurant Iveria'], rows(p)
    c.close()
    c, p = page(pw, base, '2027-06-12T22:30:00Z', parts=PARTS)   # 02:30 the next night: the party goes on
    assert p.inner_text('#rnext-h') == 'Today is the day' and rows(p) == ['Now 18:00 Reception Restaurant Iveria']
    c.close()

@test
def the_minute_tick_leaves_the_reply_form_alone(pw, base):
    c, p = page(pw, base, '2027-06-12T09:59:00Z', parts=PARTS, ev={'rsvp_no_deadline': True})
    p.locator('[data-mid="g01"] .rc-yes').click()
    p.fill('#rall', 'nuts'); p.focus('#rall')
    p.clock.run_for(120000)
    p.wait_for_function("document.querySelectorAll('#rnext li').length === 2")
    assert p.input_value('#rall') == 'nuts' and p.evaluate("document.activeElement.id") == 'rall'
    c.close()

@test
def after_the_day_a_thank_you_and_no_date_no_card(pw, base):
    c, p = page(pw, base, '2027-06-13T02:00:00Z')   # 06:00 the next morning
    assert p.inner_text('#rnext-h') == 'Thank you for celebrating with us' and p.locator('#rnext li').count() == 0
    c.close()
    d = copy.deepcopy(PLAN); d['event'].pop('date', None)
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[event(starts_at=None, data=d)], invites=[invite()])
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    assert p.locator('#rnext').count() == 0
    c.close()

@test
def whats_next_in_georgian_on_a_small_phone(pw, base):
    c, p = page(pw, base, '2027-06-01T08:00:00Z', parts=PARTS, vp=(320, 700), is_mobile=True, has_touch=True)
    p.click('[data-glang=ka]')
    assert p.inner_text('#rnext-h') == '11 დღეში' and rows(p)[0].startswith('დასაწყისი 14:00 Church')
    assert p.evaluate("document.documentElement.scrollWidth") <= 320
    assert card(p).locator('a').evaluate("a => a.getBoundingClientRect().height") >= 44
    c.close()
