"""X2b the animated invitation (js/intro.js): the couple play it from the Invitations tab on Pro; Skip, Escape and a
tap end it, it ends by itself, reduce motion shows it still, and missing pictures leave it out."""
import copy
from harness import Ctx, PLAN, test
from test_plans import ev

def invites(pw, base, plan='pro', data=None, **kw):
    c = Ctx(pw, base, events=ev(plan=plan, **({'data': data} if data else {})), **kw)
    p = c.goto('/edit/ev1?panel=invites', wait='#tab-invites[aria-selected=true]')
    p.wait_for_timeout(200)
    return c, p

@test
def pro_plays_the_opening_and_skip_ends_it(pw, base):
    c, p = invites(pw, base)
    assert 'Clouds part over a vineyard at dawn' in p.inner_text('.introfield')
    p.click('[data-inv=intro-play]'); p.wait_for_selector('#intro')
    assert p.get_attribute('#intro', 'role') == 'dialog' and p.get_attribute('#intro', 'aria-modal') == 'true'
    assert p.get_attribute('#intro', 'aria-label') == 'The opening of the invitation: Nino & Giorgi'
    assert p.evaluate('document.activeElement.dataset.intro') == 'skip'
    p.keyboard.press('Tab'); p.keyboard.press('Shift+Tab')
    assert p.evaluate('document.activeElement.dataset.intro') == 'skip', 'Tab stays in the opening'
    assert p.locator('#intro .il').count() == 7, 'five layers and two clouds'
    assert p.inner_text('#intro .inames') == 'Nino & Giorgi' and p.inner_text('#intro .idate') == '12 June 2027'
    srcs = p.evaluate("[...document.querySelectorAll('#intro .il')].map(i => i.getAttribute('src'))")
    assert all(s.startswith('/art/intro/dawn/') and s.endswith('.webp') for s in srcs), srcs
    p.keyboard.press('Escape'); p.wait_for_selector('#intro', state='detached', timeout=3000)
    assert p.evaluate('document.activeElement.dataset.inv') == 'intro-play', 'focus goes back'
    # a tap anywhere ends it too
    p.click('[data-inv=intro-play]'); p.wait_for_selector('#intro')
    p.mouse.click(200, 500); p.wait_for_selector('#intro', state='detached', timeout=3000)
    assert not c.errors, c.errors
    c.close()

@test
def the_opening_ends_by_itself(pw, base):
    c, p = invites(pw, base, viewport=(390, 844))
    p.click('[data-inv=intro-play]'); p.wait_for_selector('#intro')
    p.wait_for_timeout(2500)
    assert p.locator('#intro').count() == 1, 'still playing'
    p.wait_for_selector('#intro', state='detached', timeout=6000)
    assert not c.errors, c.errors
    c.close()

@test
def under_reduce_motion_it_stands_still_until_asked(pw, base):
    c, p = invites(pw, base, reduced_motion='reduce')
    p.click('[data-inv=intro-play]'); p.wait_for_selector('#intro.still')
    assert p.locator('#intro [data-l^=cloud]').count() == 0, 'no clouds to part'
    assert p.evaluate("document.getAnimations().filter(a => a.effect && document.getElementById('intro').contains(a.effect.target)).length") == 0
    assert p.evaluate('document.activeElement.dataset.intro') == 'go' and p.inner_text('[data-intro=go]') == 'See the invitation'
    p.wait_for_timeout(5000)
    assert p.locator('#intro').count() == 1, 'never closes by itself'
    p.click('[data-intro=go]'); p.wait_for_selector('#intro', state='detached', timeout=1000)
    c.close()

@test
def missing_pictures_leave_it_out(pw, base):
    c, p = invites(pw, base)
    c.ctx.route('**/art/intro/**', lambda r: r.abort())
    p.click('[data-inv=intro-play]')
    p.wait_for_selector('.toast:has-text("didn’t load")', timeout=5000)
    assert p.locator('#intro').count() == 0
    c.close()

@test
def only_pro_has_it_for_now(pw, base):
    for plan in ('free', 'pass'):
        c, p = invites(pw, base, plan=plan)
        assert p.locator('[data-inv=intro-play]').count() == 0, plan
        c.close()

@test
def in_georgian_the_words_follow_the_cards_language(pw, base):
    d = copy.deepcopy(PLAN); d['event']['card'] = {'lang': 'ka'}; d['event']['name'] = 'ნინო და გიორგი'
    c, p = invites(pw, base, data=d)
    p.click('[data-inv=intro-play]'); p.wait_for_selector('#intro')
    assert p.get_attribute('#intro .iwords', 'lang') == 'ka'
    assert 'ივნისი' in p.inner_text('#intro .idate'), p.inner_text('#intro .idate')
    p.click('[data-intro=skip]'); p.wait_for_selector('#intro', state='detached', timeout=3000)
    p.click('[data-lang=ka]'); p.wait_for_selector('[data-inv=intro-play]')
    assert p.inner_text('[data-inv=intro-play]') == 'გახსნის ჩვენება'
    assert not c.errors, c.errors
    c.close()
