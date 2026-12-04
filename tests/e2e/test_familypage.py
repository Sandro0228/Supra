"""G6c the family page /f/<token>: relatives paste the guests from their side, send them to the couple, see what their
link sent (waiting, added, not added) and take back names still waiting. Only this link's names, never the plan."""
from harness import Ctx, test
from test_families import seed

LINK = dict(id='fl1', event_id='ev1', token='tokFam', label="Bride's parents", side='bride', group_name='', open=True)
def name(i, n, status='waiting', group='', link='fl1'):
    return dict(id=i, link_id=link, event_id='ev1', name=n, group_name=group, hh='', status=status)

def page(pw, base, links=(LINK,), names=(), token='tokFam', vp=(390, 844), wait='#guest:not([hidden]) h1', **kw):
    c = Ctx(pw, base, session=False, viewport=vp, extra=seed(links, names), **kw)
    p = c.goto('/f/' + token, wait=wait)
    return c, p

def stored(p):
    return p.evaluate("JSON.parse(localStorage.getItem('mockdb')).family_names || []")

@test
def a_family_sees_its_page_and_only_its_names(pw, base):
    other = dict(LINK, id='fl2', token='tokOther', label='Aunt Nana')
    c, p = page(pw, base, links=(LINK, other), names=(name('n1', 'Lela Beridze', 'added', 'Beridze'), name('n2', 'Temo Beridze'),
                                                      name('n3', 'Someone Else', link='fl2')))
    assert p.inner_text('.rhead h1') == 'Nino & Giorgi' and 'For: Bride\'s parents' in p.inner_text('.rhead')
    assert 'Add guests' in p.title()
    body = p.inner_text('body')
    assert 'Lela Beridze' in body and 'Added' in body and 'Temo Beridze' in body and 'Waiting' in body
    assert 'Someone Else' not in body, 'another link\'s names'
    assert 'ლაშა' not in body and 'Neighbour' not in body, 'the couple\'s guests'
    # only waiting names can be taken back
    assert p.locator('[data-fback=n2]').count() == 1 and p.locator('[data-fback=n1]').count() == 0
    assert 'You can send 148 more names' in body
    assert not c.errors, c.errors
    c.close()

@test
def pasting_a_list_and_sending_it(pw, base):
    c, p = page(pw, base)
    p.fill('#fnames', "# Beridze family\n• Giorgi & Ana Beridze\nNino Beridze + husband\n\n# Friends\nLuka Kapanadze")
    assert p.inner_text('#fcount').replace('\n', ' ') == '5 guests Beridze family 4 · Friends 1', p.inner_text('#fcount')
    p.click('[data-fsend]'); p.wait_for_selector('#fsent-h')
    S = stored(p)
    assert [x['name'] for x in S] == ['Giorgi Beridze', 'Ana Beridze', 'Nino Beridze', 'Nino Beridze — husband', 'Luka Kapanadze'], S
    assert [x['group_name'] for x in S] == ['Beridze family'] * 4 + ['Friends']
    assert S[0]['hh'] and S[0]['hh'] == S[1]['hh'] and S[2]['hh'] == S[3]['hh'] != S[0]['hh'] and not S[4]['hh'], 'households'
    assert p.input_value('#fnames') == '' and p.evaluate("document.activeElement.id") == 'fsent-h'
    assert p.inner_text('#fsent-h') == 'You sent 5 names'
    p.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('Sent 5 names'))")
    # sending the same names again adds nothing
    p.fill('#fnames', 'giorgi beridze'); p.click('[data-fsend]')
    p.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('sent already'))")
    assert len(stored(p)) == 5
    assert not c.errors, c.errors
    c.close()

@test
def nothing_typed_and_taking_a_name_back(pw, base):
    c, p = page(pw, base, names=(name('n1', 'Temo Beridze'), name('n2', 'Lela Beridze')))
    p.click('[data-fsend]')
    assert p.inner_text('#ferr') == 'Type at least one name.' and p.evaluate("document.activeElement.id") == 'fnames'
    p.fill('#fnames', 'x'); assert p.inner_text('#ferr') == '', 'the message goes once typing starts'
    p.click('[data-fback=n1]'); p.wait_for_selector('[data-fid=n1]', state='detached')
    assert [x['id'] for x in stored(p)] == ['n2']
    assert p.evaluate("document.activeElement.dataset.fback") == 'n2'
    assert p.input_value('#fnames') == 'x', 'what was typed stays'
    c.close()

@test
def closed_full_and_unavailable_links(pw, base):
    c, p = page(pw, base, links=(dict(LINK, open=False),), names=(name('n1', 'Temo Beridze'),))
    assert 'This list is closed' in p.inner_text('#guest')
    assert p.locator('#fnames').count() == 0 and p.locator('[data-fback]').count() == 0 and 'Temo Beridze' in p.inner_text('#guest')
    c.close()
    full = [name('n%d' % i, 'Guest %d' % i) for i in range(150)]
    c, p = page(pw, base, names=full)
    assert 'You can send 0 more names' in p.inner_text('#guest')
    p.fill('#fnames', 'One more'); p.click('[data-fsend]'); p.wait_for_function("document.querySelector('#ferr').textContent")
    assert 'reached 150 names' in p.inner_text('#ferr') and len(stored(p)) == 150
    c.close()
    c, p = page(pw, base, token='nope', wait='#guest .gnone')
    assert 'This link no longer works' in p.inner_text('#guest')
    c.close()

@test
def sending_too_often_or_offline(pw, base):
    for cfg, msg in (({'fam': 'rate'}, 'Try again in an hour'), ({'fam': 'net'}, "Couldn't send")):
        c, p = page(pw, base, cfg=None)
        p.evaluate("cfg => localStorage.setItem('mockcfg', JSON.stringify(cfg))", cfg)
        p.fill('#fnames', 'Giorgi Beridze'); p.click('[data-fsend]')
        p.wait_for_function("document.querySelector('#ferr') && document.querySelector('#ferr').textContent")
        assert msg in p.inner_text('#ferr') and p.evaluate("document.activeElement.id") == 'ferr'
        assert p.input_value('#fnames') == 'Giorgi Beridze', 'nothing lost'
        c.close()

@test
def the_family_page_in_georgian(pw, base):
    c, p = page(pw, base, names=(name('n1', 'თემო ბერიძე', 'declined'),))
    p.click('[data-glang=ka]'); p.wait_for_timeout(100)
    txt = p.inner_text('#guest')
    for s in ('შენი სტუმრები', 'წყვილისთვის გაგზავნა', 'არ დაემატა', 'ვისთვის:'):
        assert s in txt, s
    assert p.evaluate("document.documentElement.lang") == 'ka'
    small = p.evaluate("[...document.querySelectorAll('#guest button:not([data-glang])')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent)")
    assert not small, small
    c.close()
