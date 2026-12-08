"""PH4d: Your events warns 7 days before the couple's album is deleted (30 days after the wedding, 90 more for each
"keep 3 more months"; Tbilisi date), louder on the last two days, while the album has photos."""
import json
from harness import Ctx, test
from test_plans import ev

def ent(kind, event='ev1'):
    return dict(kind=kind, event_id=event, status='active', starts_at='2026-01-01', ends_at=None, qty=None, item=None)

def seed(ents, photos):
    return ("var d=JSON.parse(localStorage.getItem('mockdb'));d.entitlements=%s;d.photos=%s;"
            "localStorage.setItem('mockdb',JSON.stringify(d));") % (json.dumps(ents), json.dumps(photos))

def photo(event='ev1', state='ready', i=0):
    return dict(id='ph%d%s' % (i, event), event_id=event, path='%s/%d.jpg' % (event, i), thumb='%s/%d-t.jpg' % (event, i),
                kind='guest', who_key='d:x', state=state, hidden=False, bytes=1, thumb_bytes=1,
                created_at='2027-06-12T10:00:00Z')

def home(pw, base, at, ents=(ent('photos'),), photos=(photo(),), events=None, lang=None, vp=(1280, 900)):
    evs = events or [dict(ev(plan='pass')[0], event_date='2027-06-12')]
    extra = seed(list(ents), list(photos)) + ("localStorage.setItem('supra.lang','%s');" % lang if lang else '')
    c = Ctx(pw, base, events=evs, extra=extra, viewport=vp)
    c.page.clock.install(time=at)
    p = c.goto('/', '.ev')
    return c, p

def warned(p):
    p.wait_for_timeout(300)
    return p.locator('.alwarn').all_inner_texts()

@test
def a_week_before_the_album_is_deleted_your_events_warns(pw, base):
    # wedding 12 June 2027: kept until 12 July
    c, p = home(pw, base, '2027-07-04T20:00:00Z')   # 5 July, 00:00 in Tbilisi: 7 days left
    p.wait_for_selector('.alwarn')
    w = p.locator('.alwarn')
    assert 'deleted in 7 days (12 July 2027)' in w.inner_text(), w.inner_text()
    assert 'last' not in w.get_attribute('class')
    assert p.get_attribute('.alwarn a', 'href') == '/edit/ev1?panel=photos'
    assert p.locator('.alwarns + .home, .alwarns ~ .home').count() == 1, 'above the next wedding'
    assert not c.errors, c.errors
    c.close()
    c, p = home(pw, base, '2027-07-04T19:00:00Z')   # 4 July, 23:00 in Tbilisi: 8 days left
    assert warned(p) == []
    c.close()

@test
def the_last_two_days_are_louder(pw, base):
    c, p = home(pw, base, '2027-07-11T08:00:00Z')
    p.wait_for_selector('.alwarn.last')
    assert 'deleted tomorrow' in p.inner_text('.alwarn')
    c.close()
    c, p = home(pw, base, '2027-07-12T15:00:00Z')   # 19:00 on the last day
    p.wait_for_selector('.alwarn.last')
    assert 'deleted tonight' in p.inner_text('.alwarn')
    c.close()
    c, p = home(pw, base, '2027-07-12T20:30:00Z')   # 00:30 on 13 July: already gone
    assert warned(p) == []
    c.close()

@test
def no_warning_without_photos_the_add_on_or_when_kept_longer(pw, base):
    at = '2027-07-08T08:00:00Z'
    c, p = home(pw, base, at, photos=[])
    assert warned(p) == [], 'an empty album'
    c.close()
    c, p = home(pw, base, at, photos=[photo(state='pending'), photo(state='deleted', i=1)])
    assert warned(p) == [], 'no finished photos'
    c.close()
    c, p = home(pw, base, at, ents=[])
    assert warned(p) == [], 'no photo wall'
    c.close()
    c, p = home(pw, base, at, ents=[ent('photos'), ent('photos_extend')])
    assert warned(p) == [], 'kept 3 more months'
    c.close()
    c, p = home(pw, base, '2027-10-05T08:00:00Z', ents=[ent('photos'), ent('photos_extend')])
    p.wait_for_selector('.alwarn')
    assert 'deleted in 5 days (10 October 2027)' in p.inner_text('.alwarn')
    c.close()

@test
def each_wedding_gets_its_own_warning_in_georgian_too(pw, base):
    evs = [dict(ev(plan='pass')[0], event_date='2027-06-12', name='Nino & Giorgi'),
           dict(ev(plan='pass')[0], id='ev2', slug='s2', event_date='2027-06-10', name='Ana & Luka'),
           dict(ev(plan='pass')[0], id='ev3', slug='s3', event_date='2027-06-01', name='Mari & Dato')]
    c, p = home(pw, base, '2027-07-08T08:00:00Z', ents=[ent('photos'), ent('photos', 'ev2'), ent('photos', 'ev3')],
                photos=[photo(), photo('ev2'), photo('ev3')], events=evs, lang='ka')
    p.wait_for_function("document.querySelectorAll('.alwarn').length === 2")
    t = p.locator('.alwarn').all_inner_texts()
    assert t[0].startswith('Nino & Giorgi: ალბომი და მისი ფოტოები წაიშლება 4 დღეში'), t
    assert t[1].startswith('Ana & Luka: ალბომი და მისი ფოტოები წაიშლება 2 დღეში'), t
    assert p.get_attribute('.alwarns', 'aria-label') == 'მალე წასაშლელი ფოტოალბომები'
    c.close()
