"""O1: the welcome on first run asks the names, the date and about how many guests, and the planner sets out the hall."""
from harness import Ctx, test

def welcome(pw, base, **kw):
    c = Ctx(pw, base, events=[], **kw)
    p = c.goto('/', '#nform.first')
    return c, p

@test
def first_run_welcomes_and_asks_about_how_many_guests(pw, base):
    c, p = welcome(pw, base)
    assert p.inner_text('#newh') == 'Welcome! Let’s set up your wedding'
    assert p.inner_text('#nform legend') == 'About how many guests?'
    assert p.locator('input[name=nsize]').count() == 5
    assert p.get_attribute('#nform fieldset', 'aria-describedby') == 'nsize-hint'
    assert p.inner_text('#nform [type=submit]') == 'Set up the wedding'
    p.focus('input[name=nsize][value="100"]'); p.keyboard.press('Space')
    assert p.is_checked('input[name=nsize][value="100"]')
    assert not c.errors, c.errors
    c.close()

@test
def about_a_hundred_guests_sets_out_ten_tables_and_the_couple(pw, base):
    c, p = welcome(pw, base)
    p.fill('#nname', 'Nino & Giorgi'); p.check('input[name=nsize][value="100"]')
    p.click('#nform [type=submit]'); p.wait_for_selector('#plan .tbody', timeout=15000)
    p.wait_for_function("document.querySelectorAll('#plan .tbody').length >= 11", timeout=15000)
    n = p.evaluate("document.querySelectorAll('#plan .tbody').length")
    assert n == 11, n  # the head table and ten tables of ten
    names = p.evaluate("[...document.querySelectorAll('#plan .ncards text, #plan text')].map(e => e.textContent).join(' ')")
    assert 'Nino' in names and 'Giorgi' in names
    assert not c.errors, c.errors
    c.close()

@test
def not_sure_keeps_the_small_starting_hall(pw, base):
    c, p = welcome(pw, base)
    p.fill('#nname', 'Ana & Luka')
    assert p.is_checked('input[name=nsize][value="0"]') is False
    p.click('#nform [type=submit]'); p.wait_for_selector('#plan .tbody', timeout=15000)
    ev = p.evaluate("JSON.parse(localStorage.getItem('mockdb')).events[0]")
    assert not ((ev.get('data') or {}).get('event') or {}).get('expect'), ev.get('data')
    p.wait_for_timeout(500)
    assert p.evaluate("document.querySelectorAll('#plan .tbody').length") == 3
    c.close()

@test
def the_welcome_in_georgian_on_a_phone(pw, base):
    c = Ctx(pw, base, events=[], viewport=(390, 844), extra="localStorage.setItem('supra.lang','ka');")
    p = c.goto('/', '#nform.first')
    assert p.inner_text('#newh') == 'მოგესალმები! მოდი, ქორწილი მოვამზადოთ'
    assert p.inner_text('#nform legend') == 'დაახლოებით რამდენი სტუმარი იქნება?'
    h = p.evaluate("Math.min(...[...document.querySelectorAll('.nsz span')].map(e => e.getBoundingClientRect().height))")
    assert h >= 44, h
    assert p.evaluate("document.documentElement.scrollWidth <= innerWidth")
    c.close()
