"""PH2a: the mock's photo wall (photo_info, photo_begin/done/mine/delete, uploads) behaves like migrations 023 and 025,
so the camera on the guest pages (PH2b, PH2c) can be tested against it."""
from harness import Ctx, test
from test_rsvp import event, invite

DEV = 'dev_0123456789abcdef'

def page(pw, base, at='2027-06-12T08:00:00Z', addons={'photos': True}, cfg=None, **ev):
    c = Ctx(pw, base, session=False, viewport=(390, 844), cfg=cfg, events=[event(addons=addons, **ev)],
            invites=[invite(), invite(id='i2', token='tokOther', name='Other family', members=['g02'])])
    c.page.clock.install(time=at)
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    return c, p

CALL = """async ([fn, args]) => (await window.supabase.createClient('u', 'k').rpc(fn, args)).data"""
UPLOAD = """async ([name, size]) => (await window.supabase.createClient('u', 'k').storage.from('photos')
  .upload(name, new Blob([new Uint8Array(size)], {type: 'image/jpeg'}), {contentType: 'image/jpeg'})).error"""

def rpc(p, fn, **args):
    return p.evaluate(CALL, [fn, args])

def send(p, tok, dev=None):
    """One photo the whole way: a slot, both files, done."""
    s = rpc(p, 'photo_begin', p_token=tok, p_bytes=1000, p_thumb_bytes=100, p_type='image/jpeg', p_device=dev)
    assert s['status'] == 'ok', s
    assert p.evaluate(UPLOAD, [s['path'], 900]) is None and p.evaluate(UPLOAD, [s['thumb'], 90]) is None
    assert rpc(p, 'photo_done', p_token=tok, p_id=s['id'], p_device=dev) == {'status': 'ok'}
    return s

@test
def mock_photo_info_follows_the_wedding_day(pw, base):
    c, p = page(pw, base, at='2027-06-12T03:59:00Z')   # 07:59 in Tbilisi
    i = rpc(p, 'photo_info', p_token='tokBeridze')
    assert i['status'] == 'soon' and i['opens'].startswith('2027-06-12T04:00') and i['closes'].startswith('2027-06-12T23:00'), i
    p.clock.set_system_time('2027-06-12T04:00:00Z')
    i = rpc(p, 'photo_info', p_token='tokBeridze')
    assert {k: i[k] for k in ('status', 'sent', 'limit', 'left', 'full')} == \
        {'status': 'open', 'sent': 0, 'limit': 200, 'left': 200, 'full': False}, i
    p.clock.set_system_time('2027-06-12T23:00:00Z')   # 03:00 the next night
    assert rpc(p, 'photo_info', p_token='tokBeridze')['status'] == 'closed'
    assert rpc(p, 'photo_info', p_token='nope-nope-nope') == {'status': 'unavailable'}
    assert not c.errors, c.errors
    c.close()
    c, p = page(pw, base, addons={})
    assert rpc(p, 'photo_info', p_token='tokBeridze') == {'status': 'none'}, 'no photo wall: nothing to show'
    assert rpc(p, 'photo_begin', p_token='tokBeridze', p_bytes=1, p_thumb_bytes=1, p_type='image/jpeg')['status'] == 'locked'
    c.close()

@test
def mock_photos_go_into_their_slot_and_count_against_a_share(pw, base):
    c, p = page(pw, base)
    s = send(p, 'tokBeridze')
    assert p.evaluate(UPLOAD, [s['path'], 900])['statusCode'] == '403', 'a ready photo\'s slot is closed'
    assert p.evaluate(UPLOAD, ['ev1/elsewhere.jpg', 900])['statusCode'] == '403', 'only into a slot'
    t = rpc(p, 'photo_begin', p_token='tokBeridze', p_bytes=1000, p_thumb_bytes=100, p_type='image/jpeg')
    assert p.evaluate(UPLOAD, [t['path'], 900]) is None
    assert p.evaluate(UPLOAD, [t['path'], 900])['statusCode'] == '409', 'a file goes in once'
    i = rpc(p, 'photo_info', p_token='tokBeridze')
    assert (i['sent'], i['left']) == (1, 198), i
    assert rpc(p, 'photo_info', p_token='tokOther')['left'] == 200, 'each household its own share'
    mine = rpc(p, 'photo_mine', p_token='tokBeridze')['photos']
    assert [m['id'] for m in mine] == [s['id']]
    assert rpc(p, 'photo_delete', p_token='tokOther', p_id=s['id']) == {'status': 'unavailable'}, 'not theirs'
    assert rpc(p, 'photo_delete', p_token='tokBeridze', p_id=s['id']) == {'status': 'ok'}
    assert rpc(p, 'photo_mine', p_token='tokBeridze')['photos'] == []
    # the guest page needs the phone's device key
    assert rpc(p, 'photo_info', p_token='guestcode1') == {'status': 'unavailable'}
    send(p, 'guestcode1', DEV)
    assert rpc(p, 'photo_info', p_token='guestcode1', p_device=DEV)['sent'] == 1
    assert not c.errors, c.errors
    c.close()

@test
def mock_photo_limits_and_failures(pw, base):
    c, p = page(pw, base, data=dict(event()['data'], event=dict(event()['data']['event'], photoPer=1)))
    send(p, 'tokBeridze')
    assert rpc(p, 'photo_info', p_token='tokBeridze')['left'] == 0
    r = rpc(p, 'photo_begin', p_token='tokBeridze', p_bytes=1000, p_thumb_bytes=100, p_type='image/jpeg')
    assert r == {'status': 'limit', 'limit': 1}, r
    s = rpc(p, 'photo_begin', p_token='tokOther', p_bytes=1000, p_thumb_bytes=100, p_type='image/jpeg')
    assert rpc(p, 'photo_done', p_token='tokOther', p_id=s['id']) == {'status': 'missing'}, 'files not there yet'
    p.evaluate(UPLOAD, [s['path'], 6000000]); p.evaluate(UPLOAD, [s['thumb'], 90])
    assert rpc(p, 'photo_done', p_token='tokOther', p_id=s['id']) == {'status': 'too_large'}
    c.close()
    c, p = page(pw, base, cfg={'uploadFail': 2})
    s = rpc(p, 'photo_begin', p_token='tokBeridze', p_bytes=1000, p_thumb_bytes=100, p_type='image/jpeg')
    assert p.evaluate(UPLOAD, [s['path'], 900])['message'] == 'Failed to fetch'
    assert p.evaluate(UPLOAD, [s['path'], 900])['message'] == 'Failed to fetch'
    assert p.evaluate(UPLOAD, [s['path'], 900]) is None, 'the third try goes through'
    c.close()
