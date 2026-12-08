"""PH3a: the Photos tab, the couple's album: locked without the photo wall, then the album through signed URLs."""
import json
from harness import Ctx, test
from test_plans import ev, editor

def photos(n, start=0):
    who = [('household', 'i:inv1', 'Beridze family'), ('person', 'l:gl1', 'ლაშა ბერიძე'), ('guest', 'd:phone1', None)]
    out = []
    for i in range(start, start + n):
        kind, key, name = who[i % 3]
        out.append(dict(id='ph%04d' % i, event_id='ev1', path='ev1/p%04d.jpg' % i, thumb='ev1/p%04d-t.jpg' % i,
                        kind=kind, who_key=key, by_name=name, state='ready', hidden=False, bytes=1000, thumb_bytes=100,
                        created_at='2027-06-12T%02d:%02d:%02dZ' % (8 + i // 3600 % 12, i // 60 % 60, i % 60)))
    return out

def seeded(rows):
    return ("var d=JSON.parse(localStorage.getItem('mockdb'));d.photos=%s;"
            "localStorage.setItem('mockdb',JSON.stringify(d));" % json.dumps(rows))

def options(p):
    # every option's text (inner_text of a <select> is only the chosen option in Firefox)
    return p.evaluate("[...document.querySelectorAll('#al-who option')].map(o => o.textContent).join('\\n')")

def album(pw, base, rows=(), addons={'photos': True}, vp=(1440, 900), **kw):
    e = ev(plan='pass', **kw)
    for x in e: x['addons'] = addons
    c, p = editor(pw, base, e, extra=seeded(list(rows)), viewport=vp)
    p.click('#tab-photos')
    return c, p

@test
def without_the_photo_wall_the_tab_says_what_it_does_and_its_price(pw, base):
    c, p = album(pw, base, addons={})
    p.wait_for_selector('#left .lockbox[data-lock="photos"]')
    assert '69 ₾' in p.inner_text('#left .lockbox')
    assert p.get_attribute('#left', 'role') == 'tabpanel' and p.get_attribute('#left', 'aria-labelledby') == 'tab-photos'
    p.click('#left [data-getplan="photos"]')
    p.wait_for_selector('.plancards')
    assert 'The photo wall' in p.inner_text('.plancards') or 'Photo wall' in p.inner_text('.plancards')
    assert not c.errors, c.errors
    c.close()

@test
def the_album_shows_every_photo_newest_first_through_signed_urls(pw, base):
    c, p = album(pw, base, photos(70))
    p.wait_for_selector('#left .algrid .alth img')
    assert p.inner_text('#left .alcount') == '70 of 2000 photos'
    assert 'Kept until 12 July 2027' in p.inner_text('#left .alstat')
    assert p.locator('#left .alth').count() == 60
    first = p.get_attribute('#left .alth >> nth=0', 'data-alview')
    assert first == 'ph0069', 'newest first: ' + first
    p.wait_for_function("[...document.querySelectorAll('#left .alth img')].length === 60")
    calls = [x for x in p.evaluate('window.__mockCalls') if x[0] == 'createSignedUrls']
    assert calls and calls[0][2] == 60 and calls[0][3] == 3600, calls
    p.click('#left [data-al="more"]')
    p.wait_for_function("document.querySelectorAll('#left .alth').length === 70")
    # who sent it
    p.select_option('#al-who', 'page')
    p.wait_for_function("document.querySelectorAll('#left .alth').length === 23")
    assert 'Find-my-seat page (23)' in options(p)
    assert 'ლაშა ბერიძე (23)' in options(p) and 'Beridze family (24)' in options(p)
    # one photo, full size, and back
    p.click('#left .alth >> nth=1')
    p.wait_for_selector('#left .albig img')
    assert p.evaluate("document.activeElement.dataset.al") == 'back'
    assert 'Find-my-seat page' in p.inner_text('#left .alwho') and p.inner_text('#left .alnav .small') == '2 of 23'
    p.click('#left [data-al="next"]')
    assert p.inner_text('#left .alnav .small') == '3 of 23'
    assert p.get_attribute('#left .alview a', 'href').startswith('data:image/svg+xml')
    p.click('#left [data-al="back"]')
    p.wait_for_selector('#left .algrid')
    assert p.evaluate("document.activeElement.dataset.alview") == p.get_attribute('#left .alth >> nth=2', 'data-alview')
    assert not c.errors, c.errors
    c.close()

@test
def a_big_album_loads_past_a_thousand_rows(pw, base):
    c, p = album(pw, base, photos(1005))
    p.wait_for_selector('#left .alcount', timeout=15000)
    assert p.inner_text('#left .alcount') == '1005 of 2000 photos'
    c.close()

@test
def the_couple_set_how_many_photos_each_guest_can_send(pw, base):
    c, p = album(pw, base)
    p.wait_for_selector('#left .alempty')
    assert 'No photos yet' in p.inner_text('#left .alempty')
    assert p.input_value('#al-per') == '200'
    p.fill('#al-per', '50'); p.press('#al-per', 'Tab')
    assert p.evaluate("window.__supraState().event.photoPer") == 50
    p.fill('#al-per', '5000'); p.press('#al-per', 'Tab')
    assert p.evaluate("window.__supraState().event.photoPer") == 50 and p.input_value('#al-per') == '50', 'out of range'
    p.fill('#al-per', '200'); p.press('#al-per', 'Tab')
    assert 'photoPer' not in p.evaluate("window.__supraState().event")
    c.close()

@test
def photos_tab_on_a_phone_and_in_georgian(pw, base):
    c, p = album(pw, base, photos(5), vp=(390, 844))
    assert p.evaluate("(() => { const n = document.querySelector('#nav'); return n.scrollWidth <= n.clientWidth + 1; })()"), \
        'five tabs fit on a phone'
    p.wait_for_selector('#left .alth img')
    assert p.locator('#left .alth').count() == 5
    c.close()
    c, p = album(pw, base, photos(3))
    p.click('#lang [data-lang="ka"]')
    p.wait_for_selector('#left .alcount')
    assert p.inner_text('#tab-photos') == 'ფოტოები' and p.inner_text('#left .alcount') == '3 / 2000 ფოტო'
    assert 'ადგილის საძებნი გვერდი' in options(p)
    c.close()
