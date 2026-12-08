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

def album(pw, base, rows=(), addons={'photos': True}, vp=(1440, 900), cfg=None, **kw):
    e = ev(plan='pass', **kw)
    for x in e: x['addons'] = addons
    c, p = editor(pw, base, e, extra=seeded(list(rows)), viewport=vp, cfg=cfg)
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

def rows(p):
    return {x['id']: x for x in p.evaluate("JSON.parse(localStorage.getItem('mockdb')).photos")}

@test
def the_couple_hide_and_delete_photos_chosen_in_the_album(pw, base):
    c, p = album(pw, base, photos(6))
    p.wait_for_selector('#left .alth')
    p.click('#left [data-al="pick"]')
    assert p.evaluate("document.activeElement.dataset.al") == 'all'
    assert p.get_attribute('#left .alth >> nth=0', 'aria-pressed') == 'false'
    assert p.locator('#left [data-al="hide"]').is_disabled()
    p.click('#left .alth >> nth=0'); p.click('#left .alth >> nth=1')
    assert p.inner_text('#left .alchosen') == '2 photos chosen'
    assert p.get_attribute('#left .alth >> nth=0', 'aria-pressed') == 'true'
    # hide
    p.click('#left [data-al="hide"]')
    p.wait_for_function("document.querySelector('#left .alnote')?.textContent === '2 photos hidden from guests'")
    r = rows(p)
    assert r['ph0005']['hidden'] and r['ph0004']['hidden'] and not r['ph0003']['hidden']
    assert 'Hidden' in p.inner_text('#left .alth >> nth=0')
    assert 'Hidden (2)' in options(p)
    p.select_option('#al-who', 'hidden')
    p.wait_for_function("document.querySelectorAll('#left .alth').length === 2")
    # show again
    p.click('#left [data-al="show"]')
    p.wait_for_function("document.querySelector('#left .alnote')?.textContent === '2 photos shown to guests again'")
    assert not rows(p)['ph0005']['hidden']
    assert p.input_value('#al-who') == '', 'no hidden photos left: everyone again'
    # delete asks first, "Don't delete" keeps them
    p.click('#left [data-al="del"]')
    assert 'Delete 2 photos for good?' in p.inner_text('#left .alpick .confirm')
    assert p.evaluate("document.activeElement.dataset.al") == 'del-no'
    p.click('#left [data-al="del-no"]')
    assert p.locator('#left .alpick .confirm').count() == 0 and p.evaluate("document.activeElement.dataset.al") == 'del'
    p.click('#left [data-al="del"]'); p.click('#left [data-al="del-yes"]')
    p.wait_for_function("document.querySelector('#left .alnote')?.textContent === '2 photos deleted'")
    assert p.locator('#left .alth').count() == 4 and p.inner_text('#left .alcount') == '4 of 2000 photos'
    assert rows(p)['ph0005']['state'] == 'deleted' and rows(p)['ph0003']['state'] == 'ready'
    assert [x for x in p.evaluate('window.__mockCalls') if x[0] == 'photos_remove'][0][1] == {'p_ids': ['ph0005', 'ph0004']}
    # choose all shown, then done
    p.click('#left [data-al="all"]')
    assert p.inner_text('#left .alchosen') == '4 photos chosen'
    p.click('#left [data-al="done"]')
    assert p.locator('#left .alpick').count() == 0 and p.evaluate("document.activeElement.dataset.al") == 'pick'
    p.click('#left .alth >> nth=0')
    p.wait_for_selector('#left .albig')   # not choosing: a click opens the photo
    assert not c.errors, c.errors
    c.close()

@test
def one_photo_hidden_or_deleted_from_the_viewer(pw, base):
    c, p = album(pw, base, photos(3))
    p.wait_for_selector('#left .alth')
    p.click('#left .alth >> nth=1')
    p.click('#left [data-al="hide1"]')
    p.wait_for_selector('#left [data-al="show1"]')
    assert 'Hidden' in p.inner_text('#left .alwho') and rows(p)['ph0001']['hidden']
    p.click('#left [data-al="del1"]')
    assert 'Delete the photo for good?' in p.inner_text('#left .alview .confirm')
    p.click('#left [data-al="del-yes"]')
    p.wait_for_function("document.querySelector('#left .alnote')?.textContent === '1 photo deleted'")
    # on to the next photo
    assert p.inner_text('#left .alnav .small') == '2 of 2'
    assert rows(p)['ph0001']['state'] == 'deleted'
    p.click('#left [data-al="del1"]'); p.click('#left [data-al="del-yes"]')
    # the last one: back to the one before
    p.wait_for_function("document.querySelector('#left .alnav .small')?.textContent === '1 of 1'")
    assert rows(p)['ph0000']['state'] == 'deleted'
    p.click('#left [data-al="del1"]'); p.click('#left [data-al="del-yes"]')
    p.wait_for_selector('#left .alempty')
    assert not c.errors, c.errors
    c.close()

@test
def a_failed_hide_or_delete_says_so_and_changes_nothing(pw, base):
    c, p = album(pw, base, photos(2), cfg={'photoEditFail': True})
    p.wait_for_selector('#left .alth')
    p.click('#left .alth >> nth=0')
    p.click('#left [data-al="hide1"]')
    p.wait_for_function("document.querySelector('#left .alnote')?.textContent.startsWith(\"That didn't work\")")
    assert p.locator('#left [data-al="hide1"]').count() == 1 and not rows(p)['ph0001']['hidden']
    p.click('#left [data-al="del1"]'); p.click('#left [data-al="del-yes"]')
    p.wait_for_function("document.querySelector('#left .alnote')?.textContent.startsWith(\"That didn't work\")")
    assert rows(p)['ph0001']['state'] == 'ready' and p.locator('#left .albig').count() == 1
    c.close()

def zipped(p, click, timeout=30000):
    import zipfile, io
    with p.expect_download(timeout=timeout) as d:
        p.click(click)
    data = open(d.value.path(), 'rb').read()
    z = zipfile.ZipFile(io.BytesIO(data))
    assert z.testzip() is None, 'every CRC checks out'
    # WebKit under Playwright reports spaces in the suggested name as underscores
    return d.value.suggested_filename.replace('_', ' '), z

@test
def the_album_downloads_as_a_zip_file(pw, base):
    c, p = album(pw, base, photos(5))
    p.wait_for_selector('#left .aldl')
    assert p.inner_text('#left .aldl h3') == 'Download the photos'
    name, z = zipped(p, '#left [data-dl="1"]')
    assert name == 'Nino & Giorgi photos.zip', name
    names = z.namelist()
    assert names == ['2027-06-12 12-00-04 ლაშა ბერიძე.jpg', '2027-06-12 12-00-03 Beridze family.jpg',
                     '2027-06-12 12-00-02 Find-my-seat page.jpg', '2027-06-12 12-00-01 ლაშა ბერიძე.jpg',
                     '2027-06-12 12-00-00 Beridze family.jpg'], names
    info = z.getinfo(names[0])
    assert info.date_time == (2027, 6, 12, 12, 0, 4) and info.compress_type == 0 and info.flag_bits & 0x800
    assert z.read(names[4]).startswith(b'<svg') and b'p0000.jpg' in z.read(names[4])
    p.wait_for_function("document.querySelector('#left .aldl [role=status]')?.textContent.startsWith('Saved 5 photos')")
    assert 'Nino & Giorgi photos.zip' in p.inner_text('#left .aldl')
    assert p.evaluate("document.activeElement.dataset.dl") == '1'
    assert not c.errors, c.errors
    c.close()

@test
def a_big_album_downloads_in_parts_and_follows_sent_by(pw, base):
    c, p = album(pw, base, photos(450))
    p.wait_for_selector('#left .aldlparts')
    assert p.locator('#left .aldlparts button').all_inner_texts() == [
        'Part 1: photos 1–200', 'Part 2: photos 201–400', 'Part 3: photos 401–450']
    name, z = zipped(p, '#left [data-dl="3"]')
    assert name == 'Nino & Giorgi photos, part 3 of 3.zip' and len(z.namelist()) == 50, (name, len(z.namelist()))
    assert z.namelist()[0] == '2027-06-12 12-00-49 ლაშა ბერიძე.jpg', z.namelist()[0]
    p.wait_for_selector('#left [data-dl="3"]:has-text("(saved)")')
    signs = [x for x in p.evaluate('window.__mockCalls') if x[0] == 'createSignedUrls' and x[3] == 600]
    assert signs and all(x[2] <= 100 for x in signs), signs
    # only what "Sent by" shows
    p.select_option('#al-who', 'page')
    p.wait_for_selector('#left [data-dl="1"]')
    assert p.inner_text('#left [data-dl="1"]') == 'Download 150 photos'
    assert 'Only the photos chosen under "Sent by"' in p.inner_text('#left .aldl')
    name, z = zipped(p, '#left [data-dl="1"]')
    assert len(z.namelist()) == 150 and all(n.endswith('Find-my-seat page.jpg') for n in z.namelist())
    assert not c.errors, c.errors
    c.close()

@test
def photos_that_cant_be_fetched_are_counted_and_the_rest_saved(pw, base):
    c, p = album(pw, base, photos(4), cfg={'signMissing': ['ev1/p0002.jpg']})
    p.wait_for_selector('#left [data-dl="1"]')
    name, z = zipped(p, '#left [data-dl="1"]')
    assert len(z.namelist()) == 3
    p.wait_for_function("document.querySelector('#left .aldl .gerr')?.textContent.includes(\"1 photo couldn't be fetched\")")
    c.close()
    c, p = album(pw, base, photos(2), cfg={'signFail': True})
    p.wait_for_selector('#left [data-dl="1"]')
    p.click('#left [data-dl="1"]')
    assert p.locator('#left #al-dl-bar').count() == 1
    p.wait_for_selector('#left .aldl .gerr', timeout=15000)
    assert "couldn't be fetched" in p.inner_text('#left .aldl .gerr')
    c.close()
