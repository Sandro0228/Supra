"""PH4a: the shared album for guests. The Edge Function's logic (supabase/functions/album-photos/album.js) with a
stand-in Supabase client, and the mock's album_info / functions.invoke('album-photos'), as migration 026 answers."""
import json
from harness import Ctx, test
from test_rsvp import event, invite

FAKE = """async ({page, fail, body, missing}) => {
  const m = await import('/supabase/functions/album-photos/album.js');
  const calls = [];
  const db = {
    rpc: async (fn, args) => {
      calls.push([fn, args]);
      if (fail === fn) return {error: {message: 'boom'}};
      return {data: page};
    },
    storage: {from: b => ({createSignedUrls: async (names, life) => {
      calls.push(['sign', b, names, life]);
      if (fail === 'sign') return {error: {message: 'storage down'}};
      return {data: names.map(n => ({path: n, signedUrl: (missing || []).includes(n) ? null : 'https://s/' + n}))};
    }})}
  };
  let out, err = null;
  try { out = await m.albumPage(db, body); } catch (e) { err = String(e); }
  return {out, err, calls};
}"""

def run(pw, base, page=None, fail=None, body=None, missing=None):
    c = Ctx(pw, base, session=False)
    p = c.goto('/privacy')
    r = p.evaluate(FAKE, {'page': page, 'fail': fail, 'body': body if body is not None else {'token': 'tokBeridze'},
                          'missing': missing})
    c.close()
    return r

PHOTOS = [dict(id='00000000-0000-0000-0000-00000000000%d' % i, at='2027-06-12T1%d:00:00+04:00' % i,
               path='ev1/%d.jpg' % i, thumb='ev1/%d-t.jpg' % i) for i in (3, 2, 1)]

@test
def the_function_signs_one_page_of_the_shared_album(pw, base):
    r = run(pw, base, page={'status': 'ok', 'photos': PHOTOS, 'more': True})
    assert r['err'] is None, r['err']
    assert r['calls'][0] == ['album_page', {'p_token': 'tokBeridze', 'p_before_at': None, 'p_before_id': None, 'p_n': 60}]
    assert r['calls'][1] == ['sign', 'photos', ['ev1/3-t.jpg', 'ev1/3.jpg', 'ev1/2-t.jpg', 'ev1/2.jpg', 'ev1/1-t.jpg', 'ev1/1.jpg'], 3600]
    o = r['out']
    assert o['status'] == 'ok' and o['more'] is True and o['next'] == {'at': PHOTOS[2]['at'], 'id': PHOTOS[2]['id']}
    assert o['photos'][0] == {'id': PHOTOS[0]['id'], 'at': PHOTOS[0]['at'], 'thumb': 'https://s/ev1/3-t.jpg', 'url': 'https://s/ev1/3.jpg'}
    assert all(set(x) == {'id', 'at', 'thumb', 'url'} for x in o['photos']), 'never paths or names'
    # the next page starts after the last photo of this one, even if its file is missing
    r = run(pw, base, page={'status': 'ok', 'photos': PHOTOS, 'more': True}, missing=['ev1/1.jpg'],
            body={'token': 'tokBeridze', 'before': {'at': '2027-06-12T15:00:00+04:00', 'id': PHOTOS[0]['id']}})
    assert r['calls'][0][1]['p_before_id'] == PHOTOS[0]['id']
    assert [x['id'] for x in r['out']['photos']] == [PHOTOS[0]['id'], PHOTOS[1]['id']] and r['out']['next']['id'] == PHOTOS[2]['id']

@test
def the_function_passes_on_what_the_database_says_and_refuses_bad_requests(pw, base):
    for st in ('none', 'unavailable', 'rate_limited'):
        r = run(pw, base, page={'status': st})
        assert r['out'] == {'status': st} and len(r['calls']) == 1, r
    r = run(pw, base, page={'status': 'ok', 'photos': [], 'more': False})
    assert r['out'] == {'status': 'ok', 'photos': [], 'more': False} and len(r['calls']) == 1
    for body in ({}, {'token': 'x'}, {'token': 'a b c d e f g h'}, {'token': 'tokBeridze', 'before': {'at': 'never', 'id': PHOTOS[0]['id']}},
                 {'token': 'tokBeridze', 'before': {'at': PHOTOS[0]['at'], 'id': 'nope'}}):
        r = run(pw, base, page={'status': 'ok'}, body=body)
        assert r['out'] == {'status': 'bad_request'} and r['calls'] == [], (body, r)
    r = run(pw, base, page=None, fail='album_page')
    assert 'album_page: boom' in r['err']
    r = run(pw, base, page={'status': 'ok', 'photos': PHOTOS, 'more': False}, fail='sign')
    assert 'storage down' in r['err']

# The mock (tests/e2e/mock-supabase.js) answers like migration 026 and the Edge Function
MOCK = """async ({tok, before}) => {
  const sb = window.supabase.createClient('u', 'k');
  const info = (await sb.rpc('album_info', {p_token: tok})).data;
  const page = await sb.functions.invoke('album-photos', {body: before ? {token: tok, before} : {token: tok}});
  return {info, page: page.data, error: page.error && page.error.message};
}"""

def photos(n, hidden=(), state='ready'):
    return [dict(id='ph%04d' % i, event_id='ev1', path='ev1/p%04d.jpg' % i, thumb='ev1/p%04d-t.jpg' % i, kind='guest',
                 who_key='d:x', by_name=None, state=state, hidden=i in hidden, bytes=1, thumb_bytes=1,
                 created_at='2027-06-12T10:%02d:00Z' % i) for i in range(n)]

def mock(pw, base, rows, shared=True, addons={'photos': True}, at='2027-06-13T08:00:00Z', **ev):
    data = event()['data']
    if shared: data = dict(data, event=dict(data['event'], albumShared=True))
    c = Ctx(pw, base, session=False, events=[event(addons=addons, data=data, **ev)], invites=[invite()],
            extra="var d=JSON.parse(localStorage.getItem('mockdb'));d.photos=%s;localStorage.setItem('mockdb',JSON.stringify(d));" % json.dumps(rows))
    c.page.clock.install(time=at)
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    return c, p

@test
def the_mock_shares_the_album_like_migration_026(pw, base):
    c, p = mock(pw, base, photos(65, hidden=(64,)))
    r = p.evaluate(MOCK, {'tok': 'tokBeridze'})
    assert r['info'] == {'status': 'ok', 'count': 64, 'until': '2027-07-12'}, r['info']
    pg = r['page']
    assert pg['status'] == 'ok' and pg['more'] and len(pg['photos']) == 60, pg
    assert pg['photos'][0]['id'] == 'ph0063' and set(pg['photos'][0]) == {'id', 'at', 'thumb', 'url'}
    r = p.evaluate(MOCK, {'tok': 'tokBeridze', 'before': pg['next']})
    assert [x['id'] for x in r['page']['photos']] == ['ph0003', 'ph0002', 'ph0001', 'ph0000'] and not r['page']['more']
    assert p.evaluate(MOCK, {'tok': 'guestcode1'})['info']['count'] == 64, 'the find-my-seat page too'
    assert p.evaluate(MOCK, {'tok': 'nope-nope'})['info'] == {'status': 'unavailable'}
    c.close()
    c, p = mock(pw, base, photos(3), shared=False)
    r = p.evaluate(MOCK, {'tok': 'tokBeridze'})
    assert r['info'] == {'status': 'none'} and r['page'] == {'status': 'none'}, r
    c.close()
    c, p = mock(pw, base, photos(3), addons={})
    assert p.evaluate(MOCK, {'tok': 'tokBeridze'})['info'] == {'status': 'none'}, 'no photo wall'
    c.close()
    c, p = mock(pw, base, photos(3), at='2027-07-12T21:00:00Z')   # 01:00 on 13 July in Tbilisi
    assert p.evaluate(MOCK, {'tok': 'tokBeridze'})['info'] == {'status': 'none'}, 'past the keeping date'
    c.close()
