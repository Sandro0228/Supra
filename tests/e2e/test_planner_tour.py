"""O3: the planner's guided tour: the first open on a device, step by step, and again from the ? button's hint."""
from harness import Ctx, test

def planner(pw, base, **kw):
    c = Ctx(pw, base, tour=True, **kw)
    p = c.goto('/edit/ev1', '#ptour[open] #ptourh', timeout=15000)
    return c, p

def ring_around(p, sel):
    return p.evaluate("""s => { const a = document.querySelector('.ptring').getBoundingClientRect(),
        b = document.querySelector(s).getBoundingClientRect();
        return a.left <= Math.max(4, b.left) + 1 && a.right >= Math.min(innerWidth - 4, b.right) - 1 }""", sel)

@test
def the_first_open_walks_through_the_planner(pw, base):
    c, p = planner(pw, base)
    assert p.evaluate("document.activeElement.id") == 'ptourh'
    assert p.inner_text('#ptourn') == '1 of 8'
    assert p.inner_text('#ptourh') == 'This is your hall' and ring_around(p, '#scroller')
    assert p.is_hidden('#hint'), 'the tour replaces the one-line hint'
    p.click('[data-pt=next]'); assert ring_around(p, '#quickadd')
    p.keyboard.press('ArrowRight'); assert p.inner_text('#ptourh') == 'Add your guests' and ring_around(p, '#tab-guests')
    p.keyboard.press('ArrowLeft'); assert p.inner_text('#ptourn') == '2 of 8'
    for _ in range(6): p.click('[data-pt=next]')
    assert p.inner_text('#ptourn') == '8 of 8' and ring_around(p, '#help')
    card = p.evaluate("(() => { const r = document.querySelector('.ptcard').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] })()")
    assert card[0] >= 0 and card[1] >= 0 and card[2] <= 1440 and card[3] <= 900, card
    p.click('[data-pt=close] >> text=Start planning')
    p.wait_for_selector('#ptour', state='detached')
    assert p.evaluate("document.activeElement.id") == 'help'
    p.reload(); p.wait_for_selector('#plan .tbody'); p.wait_for_timeout(400)
    assert p.locator('#ptour').count() == 0, 'once per device'
    assert not c.errors, c.errors
    c.close()

@test
def skip_and_escape_end_it_and_the_hint_brings_it_back(pw, base):
    c, p = planner(pw, base)
    p.keyboard.press('Escape'); p.wait_for_selector('#ptour', state='detached')
    p.click('#help'); p.wait_for_selector('#hint:not([hidden]) .ptgo')
    assert p.inner_text('#hint .ptgo') == 'Show me around'
    p.click('#hint .ptgo'); p.wait_for_selector('#ptour[open]')
    assert p.inner_text('#ptourn') == '1 of 8'
    p.click('.pttop [data-pt=close]'); p.wait_for_selector('#ptour', state='detached')
    assert not c.errors, c.errors
    c.close()

@test
def not_over_the_place_cards_or_on_the_guest_page(pw, base):
    c = Ctx(pw, base, tour=True)
    p = c.goto('/edit/ev1?do=cards', '#plan .tbody', timeout=15000); p.wait_for_timeout(600)
    assert p.locator('#ptour').count() == 0
    p = c.goto('/e/guestcode1', '#guest:not([hidden])'); p.wait_for_timeout(400)
    assert p.locator('#ptour').count() == 0
    c.close()

@test
def the_tour_on_a_phone_in_georgian(pw, base):
    c, p = planner(pw, base, viewport=(390, 844), extra="localStorage.setItem('supra.lang','ka');")
    assert p.inner_text('#ptourh') == 'ეს შენი დარბაზია'
    for _ in range(7):
        card = p.evaluate("(() => { const r = document.querySelector('.ptcard').getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom] })()")
        assert card[0] >= 0 and card[1] >= 0 and card[2] <= 390 and card[3] <= 844, (p.inner_text('#ptourn'), card)
        if p.locator('[data-pt=next]').count(): p.click('[data-pt=next]')
    sizes = p.evaluate("[...document.querySelectorAll('#ptour button')].map(b => b.getBoundingClientRect().height)")
    assert min(sizes) >= 44, sizes
    c.close()
