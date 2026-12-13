"""O4: Help in the header brings the onboarding back for people who already use Supra."""
from harness import Ctx, test

@test
def help_reopens_the_overview(pw, base):
    c = Ctx(pw, base)
    p = c.goto('/', '.dashhead')
    assert p.is_visible('#helpbtn') and p.get_attribute('#helpbtn', 'aria-label') == 'Help'
    assert p.get_attribute('#helpbtn', 'aria-expanded') == 'false'
    p.click('#helpbtn')
    assert p.get_attribute('#helpbtn', 'aria-expanded') == 'true'
    assert p.evaluate("document.activeElement.id") == 'helptour'
    p.keyboard.press('Escape')
    assert p.is_hidden('#helppop') and p.evaluate("document.activeElement.id") == 'helpbtn'
    p.click('#helpbtn'); p.click('#helptour')
    p.wait_for_selector('#tour[open]')
    assert p.inner_text('#tourn') == '1 of 6' and p.is_hidden('#helppop')
    assert not c.errors, c.errors
    c.close()

@test
def help_starts_the_planner_tour_on_the_next_wedding(pw, base):
    c = Ctx(pw, base)  # the planner tour counts as seen: Help starts it anyway
    p = c.goto('/', '.dashhead')
    p.click('#helpbtn')
    assert p.get_attribute('#helpplanner', 'href') == '/edit/ev1?tour=1'
    p.click('#helpplanner')
    p.wait_for_selector('#ptour[open] #ptourh', timeout=15000)
    assert p.inner_text('#ptourn') == '1 of 8'
    assert p.evaluate("location.search") == '', 'the parameter is dropped'
    p.keyboard.press('Escape'); p.wait_for_selector('#ptour', state='detached')
    p.reload(); p.wait_for_selector('#plan .tbody'); p.wait_for_timeout(400)
    assert p.locator('#ptour').count() == 0
    assert not c.errors, c.errors
    c.close()

@test
def help_without_a_wedding_and_signed_out(pw, base):
    c = Ctx(pw, base, events=[])
    p = c.goto('/', '#nform.first')
    p.click('#helpbtn')
    assert p.is_visible('#helptour') and p.is_hidden('#helpplanner')
    c.close()
    c = Ctx(pw, base, session=False)
    p = c.goto('/', '#tag')
    assert p.is_hidden('#help')
    c.close()

@test
def help_on_a_phone_in_georgian(pw, base):
    c = Ctx(pw, base, viewport=(360, 740), extra="localStorage.setItem('supra.lang','ka');")
    p = c.goto('/', '.dashhead')
    assert p.get_attribute('#helpbtn', 'aria-label') == 'დახმარება'
    p.click('#helpbtn')
    r = p.evaluate("(() => { const b = document.querySelector('#helppop').getBoundingClientRect(); return [b.left, b.right] })()")
    assert r[0] >= 0 and r[1] <= 360, r
    assert p.evaluate("document.documentElement.scrollWidth") <= 360
    assert min(p.evaluate("[...document.querySelectorAll('.helpitem')].filter(e => !e.hidden).map(e => e.getBoundingClientRect().height)")) >= 44
    c.close()
