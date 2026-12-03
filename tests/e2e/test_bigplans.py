"""Big weddings (R9): plans with hundreds of guests redraw only what changed, keep one Tab stop per table, and the
organiser search finds tables and zooms in. Structural checks, not timings (timings depend on the machine)."""
from harness import Ctx, test
from bigplan import big_event

def editor(pw, base, n=500):
    c = Ctx(pw, base, events=[big_event(n)], viewport=(1440, 900))
    # 500–1000 guests: WebKit on a shared CI machine can need more than the usual 8 s to draw them all
    p = c.goto('/edit/ev1', wait='#plan .tbody', timeout=30000); p.wait_for_timeout(300)
    return c, p

MARK = "document.querySelectorAll('#plan > [data-chunk]').forEach(g => g.__old = true)"
OLD = "[...document.querySelectorAll('#plan > [data-chunk]')].filter(g => !g.__old).map(g => g.dataset.chunk)"

@test
def typing_the_event_name_redraws_only_the_title(pw, base):
    c, p = editor(pw, base)
    p.click('#tab-event'); p.wait_for_selector('#ev-name')
    p.evaluate(MARK)
    p.type('#ev-name', ' Zq', delay=20)
    p.wait_for_function("document.querySelector('#plan [data-chunk=title]').textContent.includes('Zq')")
    assert p.evaluate(OLD) == ['title'], p.evaluate(OLD)
    assert not c.errors, c.errors
    c.close()

@test
def selecting_a_seat_redraws_only_its_table(pw, base):
    c, p = editor(pw, base)
    p.evaluate(MARK)
    p.focus('#plan .seat[data-t="bt7"][data-i="0"]'); p.keyboard.press('Enter'); p.wait_for_selector('#right .dhead')
    assert p.evaluate(OLD) == ['t:bt7'], p.evaluate(OLD)
    p.evaluate(MARK)
    p.keyboard.press('Escape'); p.wait_for_timeout(150)
    assert p.evaluate(OLD) == ['t:bt7'], p.evaluate(OLD)
    c.close()

@test
def page_language_is_not_rewritten_on_every_render(pw, base):
    c, p = editor(pw, base, n=100)
    p.evaluate("window.__langMut = 0; new MutationObserver(() => window.__langMut++).observe(document.documentElement, {attributes: true, attributeFilter: ['lang']})")
    p.click('#tab-guests'); p.wait_for_selector('#find'); p.click('#tab-event'); p.wait_for_selector('#ev-name')
    assert p.evaluate("window.__langMut") == 0
    p.click('[data-lang=ka]'); p.wait_for_timeout(100)
    assert p.evaluate("window.__langMut") == 1 and p.evaluate("document.documentElement.lang") == 'ka'
    c.close()

@test
def one_tab_stop_per_table_and_arrows_between_seats(pw, base):
    c, p = editor(pw, base)
    tables = p.evaluate("document.querySelectorAll('#plan .tbody').length")
    assert p.evaluate("document.querySelectorAll('#plan .seat[tabindex=\"0\"]').length") == tables
    p.focus('#plan .seat[data-t="bt2"][data-i="0"]')
    p.keyboard.press('ArrowRight')
    assert p.evaluate("[document.activeElement.dataset.t, document.activeElement.dataset.i]") == ['bt2', '1']
    p.keyboard.press('End'); assert p.evaluate("document.activeElement.dataset.i") == '9'
    p.keyboard.press('ArrowRight'); assert p.evaluate("document.activeElement.dataset.i") == '0'     # wraps
    p.keyboard.press('ArrowLeft'); p.keyboard.press('ArrowUp')
    assert p.evaluate("document.activeElement.dataset.i") == '8'
    assert p.evaluate("document.querySelectorAll('#plan .seat[data-t=\"bt2\"][tabindex=\"0\"]').length") == 1
    # the seat you were on stays the table's Tab stop after a redraw
    p.keyboard.press('Enter'); p.wait_for_selector('#right .dhead'); p.keyboard.press('Escape'); p.wait_for_timeout(150)
    assert p.get_attribute('#plan .seat[data-t="bt2"][data-i="8"]', 'tabindex') == '0'
    assert p.get_attribute('#plan .seat[data-t="bt2"][data-i="0"]', 'tabindex') == '-1'
    c.close()

@test
def search_finds_tables_caps_results_and_zooms_in(pw, base):
    c, p = editor(pw, base, n=1000)
    p.click('#tab-guests'); p.wait_for_selector('#find')
    p.fill('#find', '12'); p.wait_for_selector('#findres [data-gototable]')
    assert p.inner_text('#findres [data-gototable]').startswith('Table 12')
    s0 = p.evaluate("parseFloat(document.getElementById('zpct').textContent)")
    p.click('#findres [data-gototable]'); p.wait_for_timeout(400)
    assert p.evaluate("parseFloat(document.getElementById('zpct').textContent)") > s0 * 2
    p.keyboard.press('Escape'); p.wait_for_timeout(150)                 # closes the table panel
    if not p.is_visible('#find'): p.click('#tab-guests'); p.wait_for_selector('#find')
    p.fill('#find', 'guest'); p.wait_for_timeout(100)
    assert p.locator('#findres button').count() == 50 and 'more' in p.inner_text('#findres')
    # jumping to a guest from the fitted view zooms in to their table
    p.click('#zall'); p.wait_for_timeout(150)
    p.fill('#find', 'Guest 777')
    p.wait_for_selector('#findres [data-goto]'); z0 = p.evaluate("parseFloat(document.getElementById('zpct').textContent)")
    p.click('#findres [data-goto]'); p.wait_for_timeout(400)
    assert p.evaluate("parseFloat(document.getElementById('zpct').textContent)") > z0 * 2
    c.close()

# ---- C3: zoomed far out, a dot per seat instead of the drawings ----

def far(p): return p.evaluate("document.querySelector('#plan').classList.contains('far')")

@test
def zoomed_far_out_guests_are_dots(pw, base):
    c = Ctx(pw, base, events=[big_event(300)])
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_selector('#plan .seat', timeout=30000); p.wait_for_timeout(500)
    assert far(p)                                                               # 300 guests at fit-all: ~10 px seats
    seat = '#plan .seat:not(.empty)'
    assert p.eval_on_selector(seat + ' .fdot', 'e => getComputedStyle(e).display') != 'none'
    assert p.eval_on_selector(seat + ' .fig', 'e => getComputedStyle(e).display') == 'none'
    assert p.eval_on_selector('#plan .ncards', 'e => getComputedStyle(e).display') == 'none'
    fills = set(p.eval_on_selector_all(seat + ' .fdot', 'es => es.map(e => e.getAttribute("fill"))'))
    assert len(fills) >= 2, fills                                               # the sides' colours
    for _ in range(8):
        if not far(p): break
        p.click('#zin'); p.wait_for_timeout(120)
    assert not far(p)                                                           # zoomed in: the drawings again
    assert p.eval_on_selector(seat + ' .fig', 'e => getComputedStyle(e).display') != 'none'
    assert p.eval_on_selector(seat + ' .fdot', 'e => getComputedStyle(e).display') == 'none'
    # printed plans and pictures never get dots
    assert 'fdot' not in p.evaluate("window.__supra.planSVG({}).inner") and 'fdot' in p.evaluate("window.__supra.planSVG({rsvp: true}).inner")
    assert not c.errors, c.errors
    c.close()

@test
def a_small_plan_keeps_its_drawings(pw, base):
    c = Ctx(pw, base); p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(300)
    assert not far(p)
    p.click('#zall'); p.wait_for_timeout(100); assert not far(p)
    c.close()

TABLES = "[...document.querySelectorAll('#plan > [data-chunk^=\"t:\"]')]"

@test
def adding_a_table_and_undo_keep_the_other_tables(pw, base):
    # D2: a new table changes the list of pieces (and can push tables down): the other tables keep their elements
    c, p = editor(pw, base)
    before = p.evaluate(TABLES + ".length")
    p.evaluate(MARK)
    p.click('#quickadd [data-act=addtable]')
    p.wait_for_function(TABLES + ".length === %d" % (before + 1))
    new = p.evaluate(TABLES + ".filter(g => !g.__old).map(g => g.dataset.chunk)")
    assert len(new) == 1, new
    assert set(p.evaluate(OLD)) <= {'hall', 'title', 'pools', 'legend', new[0]}, p.evaluate(OLD)
    # pieces are in the same order as the drawing (tables follow S.tables)
    order = p.evaluate("[...document.querySelectorAll('#plan > [data-chunk]')].map(g => g.dataset.chunk)")
    assert order[:3] == ['hall', 'title', 'pools'] and order[-1] == 'legend', order[:4]
    assert order == p.evaluate("window.__supra.planSVG({rsvp: true}).parts.map(c => c.k)")
    p.evaluate(MARK)
    p.keyboard.press('Control+z')
    p.wait_for_function(TABLES + ".length === %d" % before)
    assert p.evaluate(TABLES + ".filter(g => !g.__old).length") == 0
    assert not c.errors, c.errors
    c.close()

@test
def a_table_that_only_moved_keeps_its_elements(pw, base):
    c, p = editor(pw, base)
    p.focus('#plan .tbody[data-table="bt7"]'); p.keyboard.press('Enter'); p.wait_for_timeout(200)
    p.evaluate(MARK)
    tf = p.evaluate("document.querySelector('#plan .tgrp[data-tg=bt7]').getAttribute('transform')")
    p.focus('#plan .tbody[data-table="bt7"]'); p.keyboard.press('Shift+ArrowRight'); p.wait_for_timeout(200)
    g = "document.querySelector('#plan .tgrp[data-tg=bt7]')"
    assert p.evaluate(g + ".getAttribute('transform')") != tf
    assert p.evaluate(g + ".closest('[data-chunk]').__old"), 'moved, not redrawn'
    # and the drawing is exactly what a full redraw would give
    assert p.evaluate("""(() => { const t = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      t.innerHTML = window.__supra.planSVG({rsvp: true}).parts.find(c => c.k === 't:bt7').h;
      return t.innerHTML === document.querySelector('#plan [data-chunk="t:bt7"]').innerHTML })()""")
    c.close()
