"""P1 Plans v2 (migration 018, mirrored by the mock): what each plan gives a wedding. Free: one wedding per account,
invitations that show the day but take no replies, no family links. Standard and up: replies and family links."""
from harness import Ctx, test
from test_plans import ev, editor
from test_rsvp import event, invite
from test_families import seed, SEC
from test_familypage import LINK

def access(p):
    return p.evaluate("import('/js/core.js').then(m => m.appState.ACCESS)")

@test
def event_access_lists_the_features_of_the_plan(pw, base):
    c, p = editor(pw, base, ev(plan='free'))
    f = access(p)['features']
    assert f['plan'] == 'free' and not f['replies'] and not f['families'] and not f['photos'], f
    assert f['designs'] == 'basic' and f['mark'] == 'full', f
    c.close()
    c, p = editor(pw, base, ev(plan='pass'))
    f = access(p)['features']
    assert f['plan'] == 'standard' and f['replies'] and f['families'] and f['designs'] == 'standard', f
    c.close()

@test
def a_free_invitation_shows_the_day_and_asks_nothing(pw, base):
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[event(plan='free')], invites=[invite()])
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    p.wait_for_selector('.rinvited')
    assert 'Beridze family, you are invited.' in p.inner_text('.rinvited')
    assert p.locator('[data-mid]').count() == 0 and p.locator('.rinvited [data-rics]').count() == 1
    assert 'Restaurant Iveria' in p.inner_text('#guest')
    assert not c.errors, c.errors
    c.close()
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[event(plan='free')], invites=[invite(lang='ka')])
    p = c.goto('/r/tokBeridze', wait='.rinvited')
    assert 'გეპატიჟებით' in p.inner_text('.rinvited')
    c.close()

@test
def a_family_link_closes_without_standard(pw, base):
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=ev(plan='free'), extra=seed([LINK]))
    p = c.goto('/f/tokFam', wait='#guest:not([hidden]) h1')
    assert 'This list is closed' in p.inner_text('#guest') and p.locator('#fnames').count() == 0
    c.close()

@test
def making_a_family_link_on_a_free_wedding_shows_the_plans(pw, base):
    c, p = editor(pw, base, ev(plan='free'))
    p.click('#tab-guests'); p.wait_for_selector('#find')
    if not p.evaluate("document.querySelector('%s').open" % SEC): p.click(SEC + ' summary')
    p.fill('#fam-label', 'Aunt Nana'); p.click('[data-fam=make]')
    p.wait_for_selector('#modalroot .modal .passcard')
    assert p.locator('.famrow').count() == 0
    assert not p.evaluate("(JSON.parse(localStorage.getItem('mockdb')).family_links || []).length")
    c.close()

@test
def one_free_wedding_per_account(pw, base):
    c = Ctx(pw, base, events=ev(plan='free')); p = c.goto('/', '.dashhead')
    p.click('[data-newopen]'); p.wait_for_selector('#nform')
    p.fill('#nname', 'Second wedding'); p.click('#nform [type=submit]')
    p.wait_for_selector('#nerr')
    assert 'The free plan has one wedding' in p.inner_text('#nerr'), p.inner_text('#nerr')
    assert p.evaluate("JSON.parse(localStorage.getItem('mockdb')).events.length") == 1
    p.fill('#nname', 'Second wedding again'); assert p.locator('#nerr').count() == 0     # typing clears it
    c.close()
    # a Standard wedding leaves the free one open
    c = Ctx(pw, base, events=ev(plan='pass')); p = c.goto('/', '.dashhead')
    p.click('[data-newopen]'); p.fill('#nname', 'Second wedding'); p.click('#nform [type=submit]')
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).events.length == 2")
    c.close()
