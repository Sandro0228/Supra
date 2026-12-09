"""P1 Plans v2 (migration 018, mirrored by the mock): what each plan gives a wedding. Free: one wedding per account,
invitations that show the day but take no replies, no family links. Standard and up: replies and family links."""
import json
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
def locks_show_replies_and_family_links_with_their_price(pw, base):
    c, p = editor(pw, base, ev(plan='free'))
    p.click('#tab-guests'); p.wait_for_selector('#find')
    if not p.evaluate("document.querySelector('%s').open" % SEC): p.click(SEC + ' summary')
    p.wait_for_selector(SEC + ' .lockbox')
    assert p.locator('#fam-label').count() == 0 and 'Standard · 79 ₾' in p.inner_text(SEC + ' .lockbox')
    p.click(SEC + ' [data-getplan=families]'); p.wait_for_selector('#modalroot .passcard')
    assert 'Families add guests with Standard' in p.inner_text('#mtitle')
    cards = p.eval_on_selector_all('#modalroot .passcard', 'els => els.map(e => e.dataset.plan)')
    assert cards == ['standard', 'pro', 'photos'], cards
    assert p.get_attribute('#modalroot .passcard.rec', 'data-plan') == 'standard'
    assert '69 ₾' in p.inner_text('#modalroot [data-plan=photos]')
    p.keyboard.press('Escape'); p.wait_for_selector('#modalroot .passcard', state='detached')
    # Invitations: links still work, the reply counts and reply settings become the lock
    p.click('#tab-invites'); p.wait_for_selector('.lockbox[data-lock=replies]')
    assert p.locator('.invstats').count() == 0 and p.locator('#rs-open').count() == 0
    assert p.locator('[data-inv=new]').count() == 1
    p.click('[data-getplan=replies]'); p.wait_for_selector('#modalroot .passcard')
    assert 'Replies come with Standard' in p.inner_text('#mtitle')
    assert not c.errors, c.errors
    c.close()
    # Standard: no locks but Pro's animated invitation (X2c); its panel offers only Pro and the photo wall
    c, p = editor(pw, base, ev(plan='pass'))
    p.click('#tab-invites'); p.wait_for_selector('.invstats')
    assert p.eval_on_selector_all('.lockbox', 'els => els.map(e => e.dataset.lock)') == ['intro']
    p.evaluate("import('/js/access.js').then(m => m.paywall('photos'))"); p.wait_for_selector('#modalroot .passcard')
    cards = p.eval_on_selector_all('#modalroot .passcard', 'els => els.map(e => e.dataset.plan)')
    assert cards == ['pro', 'photos'], cards
    assert p.get_attribute('#modalroot .passcard.rec', 'data-plan') == 'photos'
    c.close()

@test
def a_family_link_refused_by_the_server_opens_the_plans(pw, base):
    # the page thinks families are on (an older answer), the server says no
    c, p = editor(pw, base, ev(plan='free'))
    p.evaluate("import('/js/core.js').then(m => { m.appState.ACCESS.features.families = true; })")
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

def card_designer(pw, base, plan, **kw):
    c, p = editor(pw, base, ev(plan=plan, **kw))
    p.click('#tab-invites'); p.wait_for_selector('[data-card=open]')
    p.click('[data-card=open]'); p.wait_for_selector('.cardprev svg')
    return c, p

@test
def free_cards_are_classic_with_a_small_mark(pw, base):
    c, p = card_designer(pw, base, 'free')
    assert p.locator('.carddesign:not(.pack).locked').count() == 4
    assert p.get_attribute('[data-card-design=garden]', 'aria-label') == 'Garden, with Standard'
    assert p.get_attribute('[data-card-design=classic]', 'aria-checked') == 'true'
    assert 'Made with Supra' in p.inner_html('.cardprev svg')
    p.click('[data-card-design=garden]'); p.wait_for_selector('#modalroot .passcard')
    assert 'More card designs come with Standard' in p.inner_text('#mtitle'), p.inner_text('#modalroot')
    assert p.get_attribute('#modalroot .passcard.rec', 'data-plan') == 'standard'
    p.keyboard.press('Escape'); p.wait_for_selector('#modalroot .passcard', state='detached')
    assert p.get_attribute('[data-card-design=classic]', 'aria-checked') == 'true'
    assert (p.evaluate("window.__supraState().event.card || {}").get('design') or 'classic') == 'classic'
    p.click('.cardprev ~ .field [data-getplan=designs], [data-getplan=designs]'); p.wait_for_selector('#modalroot .passcard')
    assert not c.errors, c.errors
    c.close()

@test
def standard_cards_have_every_design_and_no_mark(pw, base):
    c, p = card_designer(pw, base, 'pass')
    assert p.locator('.carddesign:not(.pack).locked').count() == 0 and p.locator('[data-getplan=designs]').count() == 0
    assert 'Made with Supra' not in p.inner_html('.cardprev svg')
    p.click('[data-card-design=garden]')
    p.wait_for_function("document.querySelector('[data-card-design=garden]').getAttribute('aria-checked') == 'true'")
    c.close()

@test
def a_design_the_plan_lost_prints_as_classic(pw, base):
    import copy
    from harness import PLAN
    d = copy.deepcopy(PLAN); d['event']['card'] = {'design': 'garden'}
    c, p = card_designer(pw, base, 'free', data=d)
    assert p.get_attribute('[data-card-design=classic]', 'aria-checked') == 'true'
    assert p.evaluate("window.__supraState().event.card.design") == 'garden'     # the choice stays in the plan
    c.close()

def ents(rows):
    return ("const d = JSON.parse(localStorage.getItem('mockdb')); d.entitlements = %s;"
            "localStorage.setItem('mockdb', JSON.stringify(d));") % json.dumps(rows)
def ent(kind, event='ev1', qty=None, item=None):
    return dict(kind=kind, event_id=event, status='active', starts_at='2026-01-01', ends_at=None, qty=qty, item=item)

@test
def your_events_names_each_weddings_plan_and_the_photo_wall(pw, base):
    evs = ev(plan='free') + [dict(ev(plan='pass')[0], id='ev2', slug='s2', name='Ana & Luka'),
                             dict(ev(plan='pro')[0], id='ev3', slug='s3', name='Mari & Dato')]
    c = Ctx(pw, base, events=evs, extra=ents([ent('photos', 'ev1')])); p = c.goto('/', '.ev')
    pills = p.locator('.pill.plan').all_inner_texts()
    assert 'Standard' in pills and 'Pro' in pills and 'Photo wall' in pills and any(x.startswith('Free') for x in pills), pills
    assert 'Event pass' not in pills and 'Business' not in pills
    c.close()
    c = Ctx(pw, base, events=ev(plan='business')); p = c.goto('/', '.ev')
    assert p.locator('.pill.plan').all_inner_texts() == ['Business']
    c.close()

@test
def the_account_page_lists_plans_and_add_ons(pw, base):
    rows = [ent('photos'), ent('photos_more', qty=2000), ent('photos_extend'), ent('design_pack', item='Garden')]
    c = Ctx(pw, base, events=ev(plan='pro'), extra=ents(rows)); p = c.goto('/account', '#ac-plans')
    txt = p.inner_text('.aclist')
    assert 'Pro · Photo wall, 4,000 photos · album kept 3 more months · design pack “Garden”' in txt, txt
    c.close()
    c = Ctx(pw, base, events=ev(plan='free'), extra="localStorage.setItem('supra.lang','ka');"); p = c.goto('/account', '#ac-plans')
    assert 'შენი ქორწილები უფასო გეგმაზეა' in p.inner_text('.acsec:has(#ac-plans)')
    c.close()

def guest_page(pw, base, plan, **kw):
    e = ev(plan=plan, guest_page=True, share_status='published')[0]
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[e], **kw)
    p = c.goto('/e/guestcode1', wait='#guest:not([hidden]) .gfind')
    return c, p

@test
def made_with_supra_under_the_guest_pages_by_plan(pw, base):
    for plan, want in (('free', 'full'), ('pass', 'small'), ('pro', 'none'), ('business', 'none')):
        c, p = guest_page(pw, base, plan)
        n, small = p.locator('.gpowered').count(), p.locator('.gpowered.small').count()
        assert (n, small) == {'full': (1, 0), 'small': (1, 1), 'none': (0, 0)}[want], (plan, n, small)
        assert not c.errors, c.errors
        c.close()
    # the invitation page and the family page follow the same rule
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[event(plan='pro')], invites=[invite()])
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1'); assert p.locator('.gpowered').count() == 0
    c.close()
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=ev(plan='pass'), extra=seed([LINK]))
    p = c.goto('/f/tokFam', wait='#guest:not([hidden]) h1'); assert p.locator('.gpowered.small').count() == 1
    c.close()

@test
def without_an_answer_the_guest_page_keeps_the_full_mark(pw, base):
    c, p = guest_page(pw, base, 'pro', cfg={'markFail': True})
    assert p.locator('.gpowered').count() == 1 and p.locator('.gpowered.small').count() == 0
    c.close()
