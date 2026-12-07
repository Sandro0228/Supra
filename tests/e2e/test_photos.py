"""PH2b: guests send photos from their invitation page on the wedding day (photo_info, photo_begin/done/delete)."""
import base64, json
from harness import Ctx, test
from test_rsvp import event, invite

PNG1 = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==')

def page(pw, base, at='2027-06-12T08:00:00Z', addons={'photos': True}, cfg=None, lang='en', tok='tokBeridze', **ev):
    c = Ctx(pw, base, session=False, viewport=(390, 844), cfg=cfg, events=[event(addons=addons, **ev)],
            invites=[invite(lang=lang)])
    c.page.clock.install(time=at)
    p = c.goto('/r/' + tok, wait='#guest:not([hidden]) h1')
    return c, p

# Pictures made in the page (3000 x 2000), handed to the file input as if picked on the phone
PICK = """async n => {
  const dt = new DataTransfer();
  for (let i = 0; i < n; i++) {
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
    const g = c.getContext('2d'); g.fillStyle = ['#c33', '#3c3', '#33c'][i % 3]; g.fillRect(0, 0, 3000, 2000);
    g.fillStyle = '#fff'; g.fillRect(100, 100, 400, 300);
    dt.items.add(new File([await new Promise(r => c.toBlob(r, 'image/png'))], 'p' + i + '.png', {type: 'image/png'}));
  }
  const inp = document.querySelector('#phfile');
  inp.files = dt.files;
  inp.dispatchEvent(new Event('change', {bubbles: true}));
}"""

def db(p):
    return p.evaluate("JSON.parse(localStorage.getItem('mockdb'))")

def cfg(p, **kw):
    p.evaluate("kw => localStorage.setItem('mockcfg', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('mockcfg') || '{}'), kw)))", kw)

@test
def a_guest_sends_photos_shrunk_on_the_phone(pw, base):
    c, p = page(pw, base)
    p.wait_for_selector('#rphotos [data-ph="add"]')
    order = p.evaluate("[...document.querySelectorAll('#guest section')].map(s => s.id || s.className)")
    assert order.index('rphotos') == order.index('rnext') + 1, 'on the day, right under what\'s next: %s' % order
    assert p.inner_text('#rphotos .rphcount') == '0 photos sent · You can send 200 more'
    p.evaluate(PICK, 2)
    p.wait_for_function("document.querySelectorAll('#rphotos .rph.is-done').length === 2", timeout=15000)
    assert p.inner_text('#rphotos .rphcount') == '2 photos sent · You can send 198 more'
    d = db(p)
    assert [x['state'] for x in d['photos']] == ['ready', 'ready'] and len(d['photo_files']) == 4, d['photos']
    sizes = p.evaluate("""async () => Promise.all(Object.entries(window.__mockFiles).map(async ([k, b]) => {
      const i = await createImageBitmap(b); return [k.endsWith('-t.jpg') ? 'thumb' : 'photo', i.width, i.height, b.type];
    }))""")
    assert sorted(set(map(tuple, sizes))) == [('photo', 2000, 1333, 'image/jpeg'), ('thumb', 400, 267, 'image/jpeg')], sizes
    assert [x[3] for x in p.evaluate("window.__mockCalls") if x[0] == 'upload'] == ['image/jpeg'] * 4
    assert p.locator('#rphotos img').count() == 2 and p.get_attribute('#rphotos img', 'alt') == 'Photo 1'
    # the guest takes one back
    p.click('[data-phdel="1"]')
    p.wait_for_function("document.querySelectorAll('#rphotos .rph').length === 1")
    assert p.inner_text('#rphotos .rphcount') == '1 photo sent · You can send 199 more'
    assert [x['state'] for x in db(p)['photos']].count('deleted') == 1
    assert p.evaluate("document.activeElement.dataset.ph") == 'add'
    assert not c.errors, c.errors
    c.close()

@test
def the_add_button_opens_the_phones_picker(pw, base):
    c, p = page(pw, base)
    p.wait_for_selector('#rphotos [data-ph="add"]')
    with p.expect_file_chooser() as fc:
        p.click('[data-ph="add"]')
    assert fc.value.is_multiple()
    fc.value.set_files([{'name': 'one.png', 'mimeType': 'image/png', 'buffer': PNG1}])
    p.wait_for_selector('#rphotos .rph.is-done', timeout=15000)
    assert db(p)['photos'][0]['state'] == 'ready'
    c.close()

@test
def photos_go_again_on_a_bad_signal(pw, base):
    c, p = page(pw, base, cfg={'uploadFail': 2})
    p.wait_for_selector('#rphotos [data-ph="add"]')
    p.evaluate(PICK, 1)
    p.wait_for_selector('#rphotos .rph.is-up')
    for _ in range(6):
        p.clock.fast_forward(2000)
        if p.locator('#rphotos .rph.is-done').count(): break
        p.wait_for_timeout(200)
    p.wait_for_selector('#rphotos .rph.is-done')
    c.close()
    # the signal stays bad: after a few tries the photo waits with "Try again"
    c, p = page(pw, base, cfg={'uploadFail': 99})
    p.wait_for_selector('#rphotos [data-ph="add"]')
    p.evaluate(PICK, 1)
    for _ in range(12):
        p.clock.fast_forward(2000)
        if p.locator('#rphotos .rph.is-err').count(): break
        p.wait_for_timeout(200)
    assert p.inner_text('#rphotos .rph .rphst') == 'Not sent'
    cfg(p, uploadFail=0)
    p.click('[data-phretry="1"]')
    p.wait_for_selector('#rphotos .rph.is-done')
    assert [x['state'] for x in db(p)['photos']] == ['ready'], 'the same slot, not a second photo'
    assert not c.errors, c.errors
    c.close()

@test
def a_guests_share_and_a_full_album(pw, base):
    d = dict(event()['data'], event=dict(event()['data']['event'], photoPer=1))
    c, p = page(pw, base, data=d)
    p.wait_for_selector('#rphotos [data-ph="add"]')
    p.evaluate(PICK, 3)
    p.wait_for_selector('#rphotos .rph.is-done', timeout=15000)
    assert p.locator('#rphotos .rph').count() == 1
    assert 'only the first one will be sent' in p.inner_text('#rphotos .gerr')
    assert p.locator('[data-ph="add"]').count() == 0, 'no more to send'
    assert 'You have sent the 1 photo you can.' in p.inner_text('#rphotos')
    c.close()
    c, p = page(pw, base, addons={'photos': True, 'photosMore': -2000})   # no room at all
    p.wait_for_selector('#rphotos')
    assert "album is full" in p.inner_text('#rphotos') and p.locator('[data-ph="add"]').count() == 0
    c.close()

@test
def before_and_after_the_day_and_without_the_photo_wall(pw, base):
    c, p = page(pw, base, at='2027-06-10T08:00:00Z')
    p.wait_for_selector('#rphotos')
    order = p.evaluate("[...document.querySelectorAll('#guest section')].map(s => s.id || s.className)")
    assert order.index('rphotos') > order.index('rnext') + 1, 'before the day, near the end: %s' % order
    assert 'On the wedding day, from 8 in the morning' in p.inner_text('#rphotos')
    assert p.locator('#rphotos button').count() == 0
    c.close()
    c, p = page(pw, base, at='2027-06-12T23:30:00Z')   # 03:30 the next night
    p.wait_for_selector('#rphotos')
    assert 'closed at 3 at night' in p.inner_text('#rphotos')
    c.close()
    c, p = page(pw, base, addons={})
    p.wait_for_timeout(300)
    assert p.locator('#rphotos').count() == 0, 'guests never see a lock or a price'
    assert [x[0] for x in p.evaluate('window.__mockCalls')].count('photo_info') == 1
    c.close()
    # in Georgian
    c, p = page(pw, base, lang='ka')
    p.wait_for_selector('#rphotos [data-ph="add"]')
    assert p.inner_text('#rphotos-h') == 'შენი ფოტოები' and p.inner_text('[data-ph="add"]') == 'ფოტოების დამატება'
    c.close()

@test
def a_person_link_sends_to_their_own_share(pw, base):
    c, p = page(pw, base)
    tok = p.evaluate("async () => (await window.supabase.createClient('u','k').rpc('person_link', {p_token: 'tokBeridze', p_member: 'g09'})).data.token")
    p.goto(base + '/r/' + tok)
    p.wait_for_selector('#rphotos [data-ph="add"]')
    p.evaluate(PICK, 1)
    p.wait_for_selector('#rphotos .rph.is-done', timeout=15000)
    ph = db(p)['photos'][0]
    assert ph['kind'] == 'person' and ph['who_key'].startswith('l:'), ph
    c.close()

@test
def the_find_my_seat_page_sends_photos_under_the_phones_own_key(pw, base):
    c = Ctx(pw, base, session=False, viewport=(390, 844), cfg={'rpcDelay': 400}, events=[event(addons={'photos': True})])
    c.page.clock.install(time='2027-06-12T08:00:00Z')
    p = c.goto('/e/guestcode1', wait='#gq')
    p.fill('#gq', 'Lasha')   # typing before the photo wall shows up is kept
    p.wait_for_selector('#gphotos #rphotos [data-ph="add"]')
    assert p.input_value('#gq') == 'Lasha'
    assert p.locator('#guest .btn.primary').count() == 1, 'one wine action: Find my seat'
    key = p.evaluate("localStorage.getItem('supra.photoKey')")
    assert len(key) == 24, key
    p.evaluate(PICK, 1)
    p.wait_for_selector('#rphotos .rph.is-done', timeout=15000)
    ph = db(p)['photos'][0]
    assert ph['kind'] == 'guest' and ph['who_key'] == 'd:' + key and ph['by_name'] is None, ph
    # the same phone keeps its key: coming back, its photo still counts
    p.reload()
    p.wait_for_selector('#rphotos .rphcount')
    assert p.inner_text('#rphotos .rphcount') == '1 photo sent · You can send 199 more'
    assert p.evaluate("localStorage.getItem('supra.photoKey')") == key
    # the seat search still works under it
    p.fill('#gq', 'ლაშა')
    p.click('.gfind')
    p.wait_for_selector('#gcard, .ghits')
    assert not c.errors, c.errors
    c.close()
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[event()])
    c.page.clock.install(time='2027-06-12T08:00:00Z')
    p = c.goto('/e/guestcode1', wait='#gq')
    p.wait_for_timeout(300)
    assert p.locator('#rphotos').count() == 0, 'no photo wall: nothing'
    c.close()
