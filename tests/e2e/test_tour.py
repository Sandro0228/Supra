"""O2: "What Supra can do": six screens shown once on first run, before the welcome, and from the account menu."""
from harness import Ctx, test

def first(pw, base, **kw):
    c = Ctx(pw, base, events=[], tour=True, **kw)
    p = c.goto('/', '#tour[open] #tourh')
    return c, p

@test
def first_run_opens_the_tour_once_and_skip_leads_to_the_welcome(pw, base):
    c, p = first(pw, base)
    assert p.get_attribute('#tour', 'aria-labelledby') == 'tourh'
    assert p.evaluate("document.activeElement.id") == 'tourh'
    assert p.inner_text('#tourn') == '1 of 6'
    assert p.inner_text('#tourh') == 'Draw your hall as it really is'
    assert p.locator('#tour .tourpic img').count() == 1
    p.click('[data-tour=close]')
    p.wait_for_selector('#tour', state='detached')
    assert p.evaluate("document.activeElement.id") == 'nname', 'focus goes to the welcome form'
    p.reload(); p.wait_for_selector('#nform.first'); p.wait_for_timeout(300)
    assert p.locator('#tour').count() == 0, 'shown once'
    assert not c.errors, c.errors
    c.close()

@test
def next_back_arrows_and_escape(pw, base):
    c, p = first(pw, base)
    p.click('[data-tour=next]'); assert p.inner_text('#tourn') == '2 of 6'
    assert p.evaluate("document.activeElement.id") == 'tourh'
    p.keyboard.press('ArrowRight'); assert p.inner_text('#tourn') == '3 of 6'
    assert p.locator('#tour .tourpic.many img').count() == 3, 'the invitation designs'
    p.keyboard.press('ArrowLeft'); assert p.inner_text('#tourn') == '2 of 6'
    p.click('[data-tour=back]'); assert p.inner_text('#tourn') == '1 of 6'
    assert p.locator('[data-tour=back]').count() == 0
    p.keyboard.press('Escape'); p.wait_for_selector('#tour', state='detached')
    assert p.is_visible('#nform.first')
    c.close()

@test
def the_last_screen_sets_up_the_wedding_or_the_sample(pw, base):
    c, p = first(pw, base)
    for _ in range(5): p.click('[data-tour=next]')
    assert p.inner_text('#tourn') == '6 of 6'
    assert p.inner_text('[data-tour=go]') == 'Set up my wedding'
    assert p.inner_text('[data-tour=close]') == 'Close'
    p.click('[data-tour=go]'); p.wait_for_selector('#tour', state='detached')
    assert p.evaluate("document.activeElement.id") == 'nname'
    c.close()
    c, p = first(pw, base)
    for _ in range(5): p.keyboard.press('ArrowRight')
    p.click('[data-tour=sample]')
    p.wait_for_selector('#plan .tbody', timeout=15000)
    c.close()

@test
def the_account_menu_opens_it_again(pw, base):
    c = Ctx(pw, base)
    p = c.goto('/', '.dashhead')
    assert p.locator('#tour').count() == 0, 'not on its own when there are weddings'
    p.click('#acctbtn'); p.click('#tourlink')
    p.wait_for_selector('#tour[open]')
    assert p.inner_text('#tourn') == '1 of 6'
    for _ in range(5): p.keyboard.press('ArrowRight')
    assert p.inner_text('[data-tour=go]') == 'Make a new wedding'
    p.click('[data-tour=go]'); p.wait_for_selector('#nform')
    c.close()

@test
def the_tour_in_georgian_on_a_phone(pw, base):
    c, p = first(pw, base, viewport=(390, 844), extra="localStorage.setItem('supra.lang','ka');")
    assert p.inner_text('#tourn') == '1 / 6'
    assert p.inner_text('#tourh') == 'დახატე დარბაზი ისე, როგორიც სინამდვილეშია'
    box = p.evaluate("(() => { const r = document.querySelector('#tour').getBoundingClientRect(); return [r.left, r.right, r.bottom] })()")
    assert box[0] >= 0 and box[1] <= 390 and box[2] <= 844, box
    sizes = p.evaluate("[...document.querySelectorAll('#tour button')].map(b => b.getBoundingClientRect().height)")
    assert min(sizes) >= 44, sizes
    c.close()
