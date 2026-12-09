"""X2 the animated invitation (js/intro.js): the couple play it from the Invitations tab on Pro; Skip, Escape and a
tap end it, it ends by itself, reduce motion shows it still, and missing pictures leave it out. X2c: guests see it
once per phone on their invitation link when the server says so (migration 028's page_intro: Pro, not turned off)."""
import copy
from harness import Ctx, PLAN, test
from test_plans import ev
from test_rsvp import event, invite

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
def below_pro_it_is_a_lock_with_pros_price(pw, base):
    for plan in ('free', 'pass'):
        c, p = invites(pw, base, plan=plan)
        assert p.locator('[data-inv=intro-play]').count() == 0 and p.locator('#rs-intro').count() == 0, plan
        lock = p.locator('.lockbox[data-lock=intro]')
        assert 'The animated invitation' in lock.inner_text() and '99' in lock.inner_text(), lock.inner_text()
        lock.locator('[data-getplan=intro]').click()
        p.wait_for_selector('.passcard[data-plan=pro]')
        assert p.locator('.passcard').count() == 1, 'only Pro has it'
        assert 'comes with Pro' in p.inner_text('#mtitle')
        c.close()

@test
def the_couple_can_turn_it_off_for_guests(pw, base):
    c, p = invites(pw, base)
    assert p.is_checked('#rs-intro') and p.get_attribute('#rs-intro', 'aria-describedby') == 'rs-intro-hint'
    assert 'Once on each phone' in p.inner_text('#rs-intro-hint')
    p.uncheck('#rs-intro')
    assert p.evaluate('window.__supraState().event.introOff') is True
    assert p.locator('[data-inv=intro-play]').count() == 1, 'the couple can still play it'
    p.check('#rs-intro')
    assert p.evaluate('window.__supraState().event.introOff') is None
    assert not c.errors, c.errors
    c.close()

def guest(pw, base, plan='pro', data=None, cfg=None, inv=None, **kw):
    e = event(plan=plan, **({'data': data} if data else {}))
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[e], invites=[inv or invite()], cfg=cfg, **kw)
    return c

@test
def guests_see_it_once_on_their_invitation(pw, base):
    c = guest(pw, base)
    p = c.goto('/r/tokBeridze', wait='#intro')
    assert p.locator('#guest:not([hidden]) h1').count() == 1, 'the page is drawn underneath'
    p.wait_for_selector('#intro [data-intro=skip]')
    assert p.inner_text('#intro .inames') == 'Nino & Giorgi'
    assert p.evaluate('document.activeElement.dataset.intro') == 'skip'
    p.click('[data-intro=skip]'); p.wait_for_selector('#intro', state='detached', timeout=3000)
    assert ['page_intro', {'p_token': 'tokBeridze'}] in p.evaluate('window.__mockCalls')
    p.reload(); p.wait_for_selector('#guest:not([hidden]) h1'); p.wait_for_timeout(800)
    assert p.locator('#intro').count() == 0, 'once on each phone'
    assert not c.errors, c.errors
    c.close()

@test
def no_opening_below_pro_turned_off_or_on_the_find_my_seat_page(pw, base):
    off = copy.deepcopy(PLAN); off['event']['introOff'] = True
    for plan, data, path in (('pass', None, '/r/tokBeridze'), ('pro', off, '/r/tokBeridze'), ('pro', None, '/e/guestcode1')):
        c = guest(pw, base, plan=plan, data=data)
        p = c.goto(path, wait='#guest:not([hidden]) h1'); p.wait_for_timeout(800)
        assert p.locator('#intro').count() == 0, (plan, path)
        assert p.locator('.lockbox').count() == 0, 'guests never see a lock'
        assert not c.errors, c.errors
        c.close()

@test
def a_slow_or_failed_opening_leaves_the_invitation_as_it_is(pw, base):
    c = guest(pw, base, cfg={'introFail': True})
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1'); p.wait_for_timeout(600)
    assert p.locator('#intro').count() == 0
    c.close()
    c = guest(pw, base)
    c.ctx.route('**/art/intro/**', lambda r: r.abort())
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    p.wait_for_selector('#intro', state='detached', timeout=5000)
    assert p.locator('.toast').count() == 0, 'guests get no message'
    assert p.evaluate("localStorage.getItem('supra.intro.tokBeridze')") is None, 'it can play next time'
    assert not c.errors, c.errors
    c.close()

@test
def a_persons_own_link_plays_it_in_georgian(pw, base):
    d = copy.deepcopy(PLAN); d['event']['name'] = 'ნინო და გიორგი'
    c = guest(pw, base, data=d, inv=invite(lang='ka'), reduced_motion='reduce')
    p = c.goto('/r/tokBeridze', wait='#intro.still')
    assert p.get_attribute('#intro .iwords', 'lang') == 'ka' and 'ივნისი' in p.inner_text('#intro .idate')
    assert p.inner_text('[data-intro=go]') == 'მოსაწვევის ნახვა'
    p.click('[data-intro=go]'); p.wait_for_selector('#intro', state='detached', timeout=1000)
    assert p.evaluate("document.activeElement === document.body || !document.getElementById('intro')")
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
