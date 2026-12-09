"""G6d the couple review the names families sent: "From the families · n new" in the Guests tab, names already in the
plan unticked, Add (into Unseated guests with the link's side and group, households kept, one undoable change, free
limit as usual) or Don't add (asked first); the family page then shows Added / Not added."""
from harness import Ctx, test
from test_families import seed
from test_plans import ev

SEC = 'details[data-sec=families]'
L1 = dict(id='fl1', event_id='ev1', token='t1', label="Bride's parents", side='bride', group_name='', open=True)
L2 = dict(id='fl2', event_id='ev1', token='t2', label='Aunt Nana', side='groom', group_name='Nana', open=True)
def nm(i, n, link='fl1', group='', hh='', status='waiting'):
    return dict(id=i, link_id=link, event_id='ev1', name=n, group_name=group, hh=hh, status=status, sent_at='2026-12-04T10:%02d' % int(i[1:]))
NAMES = [nm('n1', 'Giorgi Beridze', group='Beridze family', hh='a'), nm('n2', 'Ana Beridze', group='Beridze family', hh='a'),
         nm('n3', 'Temo Beridze', group='Beridze family'), nm('n4', 'ლაშა ბერიძე'),          # already in the plan
         nm('n5', 'Keti Lomidze', link='fl2'), nm('n6', 'Keti Lomidze', link='fl2'),          # sent twice
         nm('n7', 'Old Name', status='added')]

def planner(pw, base, names=NAMES, links=(L1, L2), **kw):
    c = Ctx(pw, base, session=True, viewport=kw.pop('vp', (1440, 900)), extra=seed(links, names), **kw)
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(200)
    p.click('#tab-guests'); p.wait_for_selector(SEC + ' .famreview')
    return c, p

def statuses(p):
    return {x['id']: x['status'] for x in p.evaluate("JSON.parse(localStorage.getItem('mockdb')).family_names")}

def guest(p, name):
    return p.evaluate("n => Object.values(window.__supraState().guests).find(g => g.name === n)", name)

@test
def waiting_names_show_in_the_guests_tab(pw, base):
    c, p = planner(pw, base)
    assert p.evaluate("document.querySelector('%s').open" % SEC), 'opened by itself when names wait'
    assert '6 new' in p.inner_text(SEC + ' summary')
    box = p.inner_text('.famreview')
    assert 'From the families · 6 new' in box and "Bride's parents · Bride's side" in box and "Aunt Nana · Groom's side · Nana" in box, box
    assert 'Old Name' not in box, 'only waiting names'
    ticked = p.evaluate("[...document.querySelectorAll('[data-famck]')].map(x => x.dataset.famck + (x.checked ? '+' : '-'))")
    assert ticked == ['n1+', 'n2+', 'n3+', 'n4-', 'n5+', 'n6-'], ticked
    assert 'Already in the plan' in p.inner_text('#famck-n4 >> xpath=..') and 'Sent twice' in p.inner_text('#famck-n6 >> xpath=..')
    assert p.inner_text('[data-fam=add]') == 'Add 4 guests' and p.inner_text('[data-fam=decline]') == "Don't add 4"
    p.click('#famck-n5')
    assert p.inner_text('[data-fam=add]') == 'Add 3 guests' and p.evaluate("document.activeElement.id") == 'famck-n5'
    assert not c.errors, c.errors
    c.close()

@test
def adding_puts_them_in_unseated_with_side_group_and_household(pw, base):
    c, p = planner(pw, base)
    n0 = p.evaluate("Object.keys(window.__supraState().guests).length")
    p.click('[data-fam=add]')
    p.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('4 guests added'))")
    S = p.evaluate("window.__supraState()")
    assert len(S['guests']) == n0 + 4
    g1, g2, g3, k = guest(p, 'Giorgi Beridze'), guest(p, 'Ana Beridze'), guest(p, 'Temo Beridze'), guest(p, 'Keti Lomidze')
    assert g1['side'] == 'bride' and g1['group'] == 'Beridze family' and k['side'] == 'groom' and k['group'] == 'Nana'
    assert g1['hh'] and g1['hh'] == g2['hh'] and not g3.get('hh'), 'households kept'
    assert all(x['id'] in S['waiting'] for x in (g1, g2, g3, k)), 'into Unseated guests'
    st = statuses(p)
    assert [st[i] for i in ('n1', 'n2', 'n3', 'n4', 'n5', 'n6')] == ['added'] * 3 + ['waiting', 'added', 'waiting'], st
    # what is left: the name already in the plan and the second Keti
    assert p.locator('[data-famck]').count() == 2 and '2 new' in p.inner_text(SEC + ' summary')
    # undo takes the guests out of the plan (the family's list keeps "Added")
    p.click('#undo'); p.wait_for_timeout(100)
    assert len(p.evaluate("window.__supraState()")['guests']) == n0
    assert not c.errors, c.errors
    c.close()

@test
def not_adding_is_asked_first(pw, base):
    c, p = planner(pw, base)
    p.click('#famck-n1'); p.click('#famck-n2'); p.click('#famck-n5')   # only Temo is left ticked
    p.click('[data-fam=decline]')
    assert "Don't add 1 name? The family will see" in p.inner_text('.famreview .confirm')
    assert p.evaluate("document.activeElement.dataset.fam") == 'decline-yes'
    p.click('[data-fam=decline-no]'); assert p.locator('.famreview .confirm').count() == 0
    p.click('[data-fam=decline]'); p.click('[data-fam=decline-yes]')
    p.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes('1 name not added'))")
    assert statuses(p)['n3'] == 'declined' and statuses(p)['n1'] == 'waiting'
    assert guest(p, 'Temo Beridze') is None, 'nothing joins the plan'
    assert p.locator('#famck-n3').count() == 0 and p.evaluate("document.activeElement.id") == 'famrev-h'
    c.close()

@test
def the_free_limit_applies_and_nothing_is_marked(pw, base):
    names = [nm('n%d' % (i + 1), 'Family Guest %d' % i) for i in range(5)]
    c, p = planner(pw, base, names=names, events=ev(plan='free', guests=38))
    n0 = len(p.evaluate("window.__supraState()")['guests'])
    p.click('[data-fam=add]'); p.wait_for_timeout(300)
    p.wait_for_selector('.passcard')
    assert len(p.evaluate("window.__supraState()")['guests']) == n0, 'nothing added'
    assert set(statuses(p).values()) == {'waiting'}
    c.close()

@test
def a_failed_save_says_so(pw, base):
    c, p = planner(pw, base, names=NAMES[:3])
    p.evaluate("localStorage.setItem('mockcfg', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('mockcfg') || '{}'), {famFail: true})))")
    p.click('[data-fam=decline]'); p.click('[data-fam=decline-yes]')
    p.wait_for_function("[...document.querySelectorAll('.toast')].some(t => t.textContent.includes(\"Couldn't update the families\"))")
    assert set(statuses(p).values()) == {'waiting'} and p.locator('[data-famck]').count() == 3
    c.close()

@test
def a_family_of_three_is_offered_as_a_group(pw, base):
    names = [nm('n1', 'Giorgi Kapanadze'), nm('n2', 'Ana Kapanadze'), nm('n3', 'Luka Kapanadze')]
    c, p = planner(pw, base, names=names)
    p.click('[data-fam=add]'); p.wait_for_selector('.gshint')
    assert 'Kapanadze' in p.inner_text('#left')
    c.close()

@test
def the_review_in_georgian_on_a_phone(pw, base):
    c = Ctx(pw, base, session=True, viewport=(390, 844), extra=seed((L1, L2), NAMES))
    p = c.goto('/edit/ev1', wait='#plan .tbody')
    p.evaluate("localStorage.setItem('supra.lang', 'ka')"); p.reload(); p.wait_for_selector('#tab-guests')
    p.click('#tab-guests'); p.wait_for_selector(SEC + ' .famreview')
    txt = p.inner_text('.famreview')
    for s in ('ნათესავებისგან · 6 ახალი', 'უკვე გეგმაშია', 'ორჯერ გამოიგზავნა', '4 სტუმრის დამატება'):
        assert s in txt, s
    small = p.evaluate("[...document.querySelectorAll('.famreview button, .famnames label')].filter(b => b.getBoundingClientRect().height < 44).map(b => b.textContent)")
    assert not small, small
    c.close()

@test
def declining_hundreds_of_names_goes_in_batches(pw, base):
    # Q1: every id goes into the address; the server refuses more than about 100 (the mock answers 414)
    many = [nm('n%d' % i, 'Zurab %d' % i, link='fl1' if i % 2 else 'fl2') for i in range(1, 260)]
    c, p = planner(pw, base, names=many)
    on = p.evaluate("[...document.querySelectorAll('[data-famck]')].filter(x => x.checked).map(x => x.dataset.famck)")
    assert len(on) > 100, len(on)
    p.click('[data-fam=decline]'); p.click('[data-fam=decline-yes]')
    p.wait_for_function("n => [...document.querySelectorAll('.toast')].some(t => t.textContent === n + ' names not added')", arg=len(on))
    st = statuses(p)
    assert all(st[i] == 'declined' for i in on)
    assert not c.errors, c.errors
    c.close()
