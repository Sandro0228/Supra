"""Migration 014 (H1b), mirrored in tests/e2e/mock-supabase.js: the couple (host bride / groom) are not guests on the
server either: not searchable on the guest page, not counted toward the free limit."""
import copy
from harness import Ctx, PLAN, test

def event(data, **kw):
    e = dict(id='ev1', owner='u1', name='Nino & Giorgi', slug='guestcode1', guest_page=True, data=data, public_data={},
             lookup_mode='prefix', lookup_pin_hash=None, show_tablemates=False, updated_at='seed', share_status='published')
    e.update(kw); return e

@test
def guests_cant_search_for_the_couple(pw, base):
    """migration 014 (mirrored in the mock): find_seat skips hosts; other guests with the same name are found"""
    P = copy.deepcopy(PLAN)
    G = P['guests']; h = next(t for t in P['tables'] if t['shape'] == 'head')
    b, g = h['seats'][1], h['seats'][2]
    G[b].update(name='Nino Beridze', host='bride'); G[g].update(name='Giorgi Kapanadze', host='groom')
    other = next(s for t in P['tables'] if t['shape'] != 'head' for s in t['seats'] if s)
    G[other]['name'] = 'Nino Lomidze'
    ev = event(P)
    c = Ctx(pw, base, session=False, events=[ev]); p = c.goto('/e/guestcode1', wait='#gq')
    p.fill('#gq', 'Giorgi Kapanadze'); p.press('#gq', 'Enter'); p.wait_for_timeout(600)
    assert 'Giorgi Kapanadze' not in p.inner_text('#guest')
    p.fill('#gq', 'Nino'); p.press('#gq', 'Enter'); p.wait_for_timeout(600)
    txt = p.inner_text('#guest')
    assert 'Nino Lomidze' in txt and 'Nino Beridze' not in txt, txt[:400]
    assert not c.errors, c.errors
    c.close()

@test
def the_free_limit_count_leaves_the_couple_out(pw, base):
    P = copy.deepcopy(PLAN)
    h = next(t for t in P['tables'] if t['shape'] == 'head')
    P['guests'][h['seats'][1]]['host'] = 'bride'; P['guests'][h['seats'][2]]['host'] = 'groom'
    c = Ctx(pw, base, events=[event(P, plan='free')]); p = c.goto('/edit/ev1', wait='#plan .tbody')
    a = p.evaluate("window.supabase.createClient('x','y').rpc('event_access', {p_event: 'ev1'}).then(r => r.data)")
    assert a['guests'] == len(P['guests']) - 2, a
    c.close()
