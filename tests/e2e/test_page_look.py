"""X1c: the guests' pages wear the invitation card's design from a design pack (S.event.pageLook, migration 027's
page_look(token)), only while the wedding owns the pack; guests never see a lock."""
import copy
from harness import Ctx, PLAN, test
from test_rsvp import event, invite
from test_plans import ev, editor
from test_plans_v2 import card_designer

def looked(design, on=True, **kw):
    d = copy.deepcopy(PLAN); d['event']['card'] = {'design': design}
    if on: d['event']['pageLook'] = True
    return event(data=d, **kw)

def page(pw, base, path, e, **kw):
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[e], invites=[invite()], **kw)
    p = c.goto(path, wait='#guest:not([hidden]) h1')
    return c, p

@test
def the_invitation_and_guest_page_wear_an_owned_painted_design(pw, base):
    for path in ['/r/tokBeridze', '/e/guestcode1']:
        c, p = page(pw, base, path, looked('vineyard', addons={'packs': ['saperavi']}))
        p.wait_for_selector('.plook')
        assert p.get_attribute('.plook', 'data-look') == 'vineyard'
        assert '/art/packs/saperavi/vineyard.webp' in p.get_attribute('.plook', 'style')
        assert p.locator('.plook h1').count() == 1, 'the names sit on the card'
        bg = p.evaluate("getComputedStyle(document.querySelector('.plook')).backgroundImage")
        assert 'vineyard.webp' in bg, bg
        assert not c.errors, c.errors
        c.close()

@test
def a_drawn_design_comes_as_svg(pw, base):
    c, p = page(pw, base, '/r/tokBeridze', looked('ornament', addons={'packs': 'all'}))
    p.wait_for_selector('.plook')
    assert 'data:image/svg+xml' in p.get_attribute('.plook', 'style')
    c.close()

@test
def no_pack_no_switch_or_an_error_shows_the_plain_page(pw, base):
    cases = [(looked('vineyard', addons={'packs': ['kartuli']}), {}),  # pack not owned
             (looked('vineyard', on=False, addons={'packs': ['saperavi']}), {}),  # switch off
             (looked('garden', addons={'packs': 'all'}), {}),  # not a pack design
             (looked('vineyard', addons={'packs': ['saperavi']}), {'lookFail': True})]  # network
    for e, cfg in cases:
        c, p = page(pw, base, '/r/tokBeridze', e, cfg=cfg)
        p.wait_for_timeout(300)
        assert p.locator('.plook').count() == 0
        assert 'lock' not in p.inner_text('#guest').lower() and '₾' not in p.inner_text('#guest')
        assert p.locator('#guest h1').count() == 1
        c.close()

@test
def the_card_designer_offers_the_switch_for_an_owned_pack_design(pw, base):
    c, p = card_designer(pw, base, 'pass', addons={'packs': ['saperavi']})
    assert p.locator('#card-pagelook').count() == 0, 'classic: no switch'
    p.click('[data-card-design=rtveli]'); p.wait_for_selector('#card-pagelook')
    assert p.inner_text('.lookfield label').strip() == 'Use “Rtveli” at the top of the guests’ pages too'
    assert p.get_attribute('#card-pagelook', 'aria-describedby') == 'card-pagelook-hint'
    p.check('#card-pagelook'); p.wait_for_function("window.__supraState().event.pageLook === true")
    p.uncheck('#card-pagelook'); p.wait_for_function("window.__supraState().event.pageLook === undefined")
    p.locator('#card-pagelook').evaluate('e => e.blur()')
    p.keyboard.press('Control+z'); p.wait_for_function("window.__supraState().event.pageLook === true")
    # a locked design has no switch
    p.click('[data-card-design=vine]'); p.wait_for_selector('#modalroot .passcard')
    p.keyboard.press('Escape'); p.wait_for_selector('#modalroot .passcard', state='detached')
    assert p.get_attribute('[data-card-design=rtveli]', 'aria-checked') == 'true'
    assert not c.errors, c.errors
    c.close()

@test
def the_organisers_preview_follows_the_plan(pw, base):
    d = copy.deepcopy(PLAN); d['event']['card'] = {'design': 'balcony'}; d['event']['pageLook'] = True
    c, p = editor(pw, base, ev(plan='pass', data=d, addons={'packs': ['saperavi']}))
    pv = c.ctx.new_page(); pv.goto(base + '/edit/ev1?preview=1'); pv.wait_for_selector('.gpreview')
    pv.wait_for_selector('.plook')
    assert pv.get_attribute('.plook', 'data-look') == 'balcony'
    c.close()
    c, p = editor(pw, base, ev(plan='pass', data=d))
    pv = c.ctx.new_page(); pv.goto(base + '/edit/ev1?preview=1'); pv.wait_for_selector('.gpreview')
    pv.wait_for_timeout(300)
    assert pv.locator('.plook').count() == 0, 'without the pack the preview is plain, as guests see it'
    c.close()

@test
def georgian_switch_and_page(pw, base):
    c, p = card_designer(pw, base, 'pass', addons={'packs': ['saperavi']})
    p.click('[data-card-design=balcony]'); p.wait_for_selector('#card-pagelook')
    p.click('[data-lang=ka]'); p.wait_for_selector('#card-pagelook')
    assert '„ძველი თბილისი“' in p.inner_text('.lookfield label')
    c.close()
    e = looked('balcony', addons={'packs': ['saperavi']})
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[e], invites=[invite(lang='ka')])
    p = c.goto('/r/tokBeridze', wait='.plook h1')
    assert p.evaluate('document.documentElement.lang') == 'ka'
    assert not c.errors, c.errors
    c.close()
