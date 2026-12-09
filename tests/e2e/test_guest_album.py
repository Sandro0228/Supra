"""PH4c: "The couple's album" on the invitation page (/r/<token>) and the find-my-seat page (/e/<token>), once the
couple share it (migration 026, the Edge Function album-photos; here the mock)."""
import json
from harness import Ctx, test
from test_rsvp import event, invite

def photos(n, hidden=()):
    return [dict(id='ph%04d' % i, event_id='ev1', path='ev1/p%04d.jpg' % i, thumb='ev1/p%04d-t.jpg' % i, kind='person',
                 who_key='l:x', by_name='Secret Sender', state='ready', hidden=i in hidden, bytes=1, thumb_bytes=1,
                 created_at='2027-06-12T1%d:%02d:00Z' % (i // 60, i % 60)) for i in range(n)]

def open_album(pw, base, rows, shared=True, addons={'photos': True}, at='2027-06-13T08:00:00Z', path='/r/tokBeridze',
               cfg=None, lang='en', vp=(390, 844)):
    data = event()['data']
    if shared: data = dict(data, event=dict(data['event'], albumShared=True))
    c = Ctx(pw, base, session=False, viewport=vp, cfg=cfg, events=[event(addons=addons, data=data)],
            invites=[invite(lang=lang)],
            extra="var d=JSON.parse(localStorage.getItem('mockdb'));d.photos=%s;localStorage.setItem('mockdb',JSON.stringify(d));" % json.dumps(rows))
    c.page.clock.install(time=at)
    p = c.goto(path, wait='#gq' if path.startswith('/e/') else '#guest:not([hidden]) h1')
    return c, p

def calls(p, name):
    return [x[1] for x in p.evaluate('window.__mockCalls') if x[0] == name]

@test
def guests_see_the_shared_album_page_by_page_without_names(pw, base):
    c, p = open_album(pw, base, photos(66, hidden=(65,)))
    p.wait_for_selector('#ralbum .gath')
    assert p.inner_text('#ralbum h2') == "The couple's album"
    lead = p.inner_text('#ralbum .rnote')
    assert lead.startswith('The couple shared 65 photos from the wedding.') and '2027' in lead, lead
    assert p.locator('#ralbum .gath').count() == 60
    assert 'Secret Sender' not in p.content(), 'guests never see who sent a photo'
    assert p.locator('#guest .btn.primary').count() <= 1, 'the album adds no wine button'
    p.click('[data-ga="more"]')
    p.wait_for_function("document.querySelectorAll('#ralbum .gath').length === 65")
    assert p.locator('[data-ga="more"]').count() == 0
    # one photo at a time: newest first, previous and next, back to the grid with the focus on that photo
    p.click('#ralbum .gath >> nth=0')
    p.wait_for_selector('#ralbum .gaview')
    assert p.inner_text('#ralbum .gaof') == 'Photo 1 of 65'
    assert p.is_disabled('[data-ga="prev"]')
    assert 'p0064.jpg' in p.get_attribute('#ralbum .gabig img', 'src')
    assert p.get_attribute('#ralbum .gaview a.btn', 'target') == '_blank'
    assert p.evaluate("document.activeElement.dataset.ga") == 'back'
    p.click('[data-ga="next"]')
    assert p.inner_text('#ralbum .gaof') == 'Photo 2 of 65'
    assert p.evaluate("document.activeElement.dataset.ga") == 'next'
    p.click('[data-ga="back"]')
    p.wait_for_selector('#ralbum .gagrid')
    assert p.evaluate("document.activeElement.dataset.gaview") == 'ph0063'
    p.click('#ralbum .gath >> nth=64')
    assert p.inner_text('#ralbum .gaof') == 'Photo 65 of 65' and p.is_disabled('[data-ga="next"]')
    assert not c.errors, c.errors
    c.close()

@test
def next_in_the_viewer_loads_the_next_page(pw, base):
    c, p = open_album(pw, base, photos(62))
    p.wait_for_selector('#ralbum .gath')
    p.click('#ralbum .gath >> nth=59')
    assert p.inner_text('#ralbum .gaof') == 'Photo 60 of 62'
    assert not p.is_disabled('[data-ga="next"]'), 'more photos wait on the server'
    p.click('[data-ga="next"]')
    p.wait_for_function("document.querySelector('#ralbum .gaof')?.textContent === 'Photo 61 of 62'")
    assert len(calls(p, 'album-photos')) == 2
    assert 'p0001.jpg' in p.get_attribute('#ralbum .gabig img', 'src')
    p.click('[data-ga="back"]')
    assert p.locator('#ralbum .gath').count() == 62
    c.close()

@test
def nothing_shows_when_the_album_is_not_shared_or_empty(pw, base):
    for kw in ({'shared': False}, {'addons': {}}, {'at': '2027-07-12T21:00:00Z'}):
        c, p = open_album(pw, base, photos(3), **kw)
        p.wait_for_function("window.__mockCalls.some(x => x[0] === 'album_info')")
        p.wait_for_timeout(200)
        assert p.locator('#ralbum').count() == 0, kw
        assert calls(p, 'album-photos') == [], 'no page asked without an album'
        assert 'lock' not in p.inner_text('#guest').lower()
        c.close()
    c, p = open_album(pw, base, photos(2, hidden=(0, 1)))
    p.wait_for_function("window.__mockCalls.some(x => x[0] === 'album_info')")
    p.wait_for_timeout(200)
    assert p.locator('#ralbum').count() == 0, 'only hidden photos: nothing to show'
    c.close()

@test
def the_find_my_seat_page_shows_the_album_under_the_search(pw, base):
    c, p = open_album(pw, base, photos(4), path='/e/guestcode1')
    p.fill('#gq', 'Lasha')
    p.wait_for_selector('#galbum #ralbum .gath')
    assert p.input_value('#gq') == 'Lasha', 'the search form is never redrawn'
    assert p.locator('#ralbum .gath').count() == 4
    assert calls(p, 'album_info') == [{'p_token': 'guestcode1'}]
    p.click('#ralbum .gath >> nth=1')
    assert p.inner_text('#ralbum .gaof') == 'Photo 2 of 4'
    assert p.input_value('#gq') == 'Lasha'
    assert not c.errors, c.errors
    c.close()

@test
def a_failed_page_can_be_tried_again(pw, base):
    c, p = open_album(pw, base, photos(3), cfg={'albumNet': True})
    p.wait_for_selector('#ralbum [data-ga="retry"]')
    assert "didn't load" in p.inner_text('#ralbum .gerr')
    p.evaluate("var g=JSON.parse(localStorage.getItem('mockcfg'));delete g.albumNet;localStorage.setItem('mockcfg',JSON.stringify(g))")
    p.click('[data-ga="retry"]')
    p.wait_for_selector('#ralbum .gath')
    assert p.locator('#ralbum .gath').count() == 3 and p.locator('#ralbum [data-ga="retry"]').count() == 0
    c.close()

@test
def the_album_in_georgian(pw, base):
    c, p = open_album(pw, base, photos(1), lang='ka')
    p.wait_for_selector('#ralbum .gath')
    assert p.inner_text('#ralbum h2') == 'წყვილის ალბომი'
    assert p.inner_text('#ralbum .rnote').startswith('წყვილმა ქორწილის 1 ფოტო გაგიზიარა.')
    p.click('#ralbum .gath')
    assert p.inner_text('#ralbum .gaof') == 'ფოტო 1 / 1'
    c.close()

@test
def links_older_than_50_minutes_are_fetched_again_before_a_photo_opens(pw, base):
    # Q1: the signed links last an hour; opening a photo or moving in the viewer later asked for an expired one
    c, p = open_album(pw, base, photos(5))
    p.wait_for_selector('#ralbum .gath')
    p.click('#ralbum .gath >> nth=1'); p.wait_for_selector('#ralbum .gaview')
    p.clock.fast_forward('51:00')
    p.click('[data-ga="next"]')
    p.wait_for_function("document.querySelector('#ralbum .gaof')?.textContent === 'Photo 3 of 5'")
    assert len(calls(p, 'album-photos')) == 2, 'fresh links first'
    assert p.evaluate("document.activeElement.dataset.ga") in ('next', 'prev')
    p.click('[data-ga="back"]'); p.wait_for_selector('#ralbum .gagrid')
    p.clock.fast_forward('51:00')
    p.click('#ralbum .gath >> nth=0')
    p.wait_for_function("document.querySelector('#ralbum .gaof')?.textContent === 'Photo 1 of 5'")
    assert len(calls(p, 'album-photos')) == 3
    assert p.evaluate("document.activeElement.dataset.ga") == 'back'
    assert not c.errors, c.errors
    c.close()
