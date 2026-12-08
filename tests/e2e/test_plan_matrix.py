"""P4 Plans v2: every plan (Free, Standard, Pro), with and without the photo wall add-on. One wedding per combination,
checked end to end: what the couple see in the planner, what the server (the mock, as migrations 018 and 019) refuses,
what guests see on the RSVP, family and guest pages, and how Your events names the plan."""
from harness import Ctx, test
from test_plans import ev
from test_rsvp import event, invite
from test_families import seed, SEC
from test_familypage import LINK
from test_plans_v2 import ents, ent

# the guest page footer by plan: (any "Made with Supra", the small one)
MARK = {'free': (1, 0), 'standard': (1, 1), 'pro': (0, 0)}
PILL = {'standard': 'Standard', 'pro': 'Pro'}
# published, with the RSVP details of test_rsvp.event()
RSVP = {k: v for k, v in event().items() if k not in ('data', 'lookup_mode')}

def wedding(plan, photos):
    e = ev(plan=plan, **RSVP)[0]
    if photos: e['addons'] = {'photos': True}
    return e

def db(p):
    return p.evaluate("JSON.parse(localStorage.getItem('mockdb'))")

def check(pw, base, plan, photos):
    free = plan == 'free'
    extra = '{%s}{%s}' % (seed([LINK]), ents([ent('photos')] if photos else []))     # two blocks: each declares d
    c = Ctx(pw, base, events=[wedding(plan, photos)], invites=[invite()], extra=extra)

    # 1. the couple, in the planner
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(250)
    f = p.evaluate("import('/js/core.js').then(m => m.appState.ACCESS.features)")
    assert f['plan'] == plan and f['photos'] == photos, f
    p.click('#tab-invites'); p.wait_for_selector('[data-card=open]')
    assert p.locator('.lockbox[data-lock=replies]').count() == int(free), plan
    assert p.locator('.invstats').count() == int(not free), plan
    p.click('[data-card=open]'); p.wait_for_selector('.cardprev svg')
    assert p.locator('.carddesign:not(.pack).locked').count() == (4 if free else 0), plan
    assert p.locator('.carddesign.pack.locked').count() == (0 if plan in ('pro', 'business') else 6), plan   # X1: two packs
    assert ('Made with Supra' in p.inner_html('.cardprev svg')) == free, plan
    p.click('#tab-guests'); p.wait_for_selector('#find')
    if not p.evaluate("document.querySelector('%s').open" % SEC): p.click(SEC + ' summary')
    p.wait_for_selector(SEC + ' .lockbox, ' + SEC + ' #fam-label')
    assert p.locator(SEC + ' .lockbox').count() == int(free), plan
    assert p.locator(SEC + ' #fam-label').count() == int(not free), plan

    # 2. what the server refuses: a family link, a reply
    err = p.evaluate("""import('/js/core.js').then(async m => {
        const r = await m.appState.SB.from('family_links').insert({event_id: 'ev1', label: 'Aunt Nana'}).select();
        return r.error ? r.error.message : null; })""")
    assert err == ('standard required' if free else None), (plan, err)
    assert len(db(p)['family_links']) == (1 if free else 2), plan
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    r = p.evaluate("""import('/js/core.js').then(m => m.appState.SB.rpc('rsvp_answer', {p_token: 'tokBeridze',
        p_answer: {members: {g01: {coming: true}, g09: {coming: false}}}}))""")
    answer = db(p)['invites'][0]['answer']
    assert r['error'] is None and (answer is None) == free, (plan, r, answer)

    # 3. guests: the invitation, the family page, the guest page
    c.close()
    c = Ctx(pw, base, session=False, viewport=(390, 844), events=[wedding(plan, photos)], invites=[invite()], extra=extra)
    p = c.goto('/r/tokBeridze', wait='#guest:not([hidden]) h1')
    p.wait_for_selector('.rinvited' if free else '[data-mid]')
    assert p.locator('[data-mid]').count() == (0 if free else 2), plan
    assert p.locator('.rinvited').count() == int(free), plan
    p = c.goto('/f/tokFam', wait='#guest:not([hidden]) h1')
    assert ('This list is closed' in p.inner_text('#guest')) == free, plan
    assert p.locator('#fnames').count() == int(not free), plan
    p = c.goto('/e/guestcode1', wait='#guest:not([hidden]) .gfind')
    p.wait_for_function("import('/js/core.js').then(m => m.appState.MARK)")     # page_mark has answered
    p.wait_for_timeout(100)
    got = (p.locator('.gpowered').count(), p.locator('.gpowered.small').count())
    assert got == MARK[plan], (plan, got)
    assert not c.errors, c.errors
    c.close()

    # 4. Your events names the plan and the add-on
    c = Ctx(pw, base, events=[wedding(plan, photos)], extra=extra)
    p = c.goto('/', '.ev .pill.plan')
    pills = p.locator('.pill.plan').all_inner_texts()
    want = [PILL[plan]] if not free else []
    if free: assert pills[0].startswith('Free'), pills
    else: assert pills[:1] == want, pills
    assert ('Photo wall' in pills) == photos and len(pills) == 1 + int(photos), pills
    assert not c.errors, c.errors
    c.close()

@test
def free_without_the_photo_wall(pw, base): check(pw, base, 'free', False)

@test
def free_with_the_photo_wall(pw, base): check(pw, base, 'free', True)

@test
def standard_without_the_photo_wall(pw, base): check(pw, base, 'standard', False)

@test
def standard_with_the_photo_wall(pw, base): check(pw, base, 'standard', True)

@test
def pro_without_the_photo_wall(pw, base): check(pw, base, 'pro', False)

@test
def pro_with_the_photo_wall(pw, base): check(pw, base, 'pro', True)
