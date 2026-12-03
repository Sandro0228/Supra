"""C4 minimap: a small overview of the room above the zoom bar while the plan is bigger than the view. Clicking or
dragging on it moves the view; it is hidden when the whole plan fits, in the list view and on phones."""
from harness import Ctx, test
from bigplan import big_event

def editor(pw, base, n=200, viewport=(1440, 900)):
    c = Ctx(pw, base, events=[big_event(n)], viewport=viewport)
    p = c.goto('/edit/ev1', wait='#plan .tbody', timeout=30000); p.wait_for_timeout(300)
    return c, p

def zoom_in(p, times=4):
    for _ in range(times):
        p.click('#zin')
    p.wait_for_timeout(200)

FRAME = "(() => { const f = document.querySelector('#minimap .mmview'); return f ? ['x','y','width','height'].map(k => +f.getAttribute(k)) : null })()"

@test
def shown_only_when_the_plan_is_bigger_than_the_view(pw, base):
    c, p = editor(pw, base)
    assert p.evaluate("document.querySelector('#minimap').hidden"), 'the whole plan fits: no minimap'
    zoom_in(p)
    assert p.evaluate("!document.querySelector('#minimap').hidden")
    assert p.evaluate("document.querySelector('#minimap').getAttribute('aria-hidden')") == 'true'
    # one shape per table, inside a box no bigger than 180 x 140
    assert p.evaluate("document.querySelectorAll('#minimap .mmt').length") == p.evaluate("document.querySelectorAll('#plan .tbody').length")
    w, h = p.evaluate("(() => { const r = document.querySelector('#minimap').getBoundingClientRect(); return [r.width, r.height] })()")
    assert 40 < w <= 182 and 40 < h <= 142, (w, h)
    # the frame covers only part of the room
    vb = p.evaluate("document.querySelector('#plan').viewBox.baseVal.width")
    fr = p.evaluate(FRAME)
    vh = p.evaluate("document.querySelector('#plan').viewBox.baseVal.height")
    assert fr and (0 < fr[2] < vb * 0.8 or 0 < fr[3] < vh * 0.8), (fr, vb, vh)
    p.click('#zall'); p.wait_for_timeout(200)
    assert p.evaluate("document.querySelector('#minimap').hidden"), 'fit all hides it again'
    assert not c.errors, c.errors
    c.close()

@test
def clicking_and_dragging_on_it_moves_the_view(pw, base):
    c, p = editor(pw, base)
    zoom_in(p)
    r = p.evaluate("(() => { const r = document.querySelector('#minimap').getBoundingClientRect(); return [r.left, r.top, r.width, r.height] })()")
    sc0 = p.evaluate("[document.querySelector('#scroller').scrollLeft, document.querySelector('#scroller').scrollTop]")
    p.mouse.click(r[0] + r[2] * 0.9, r[1] + r[3] * 0.9); p.wait_for_timeout(150)
    sc1 = p.evaluate("[document.querySelector('#scroller').scrollLeft, document.querySelector('#scroller').scrollTop]")
    assert sc1[1] > sc0[1], (sc0, sc1)
    f1 = p.evaluate(FRAME)
    # drag back to the top left: the view and its frame follow
    p.mouse.move(r[0] + r[2] * 0.8, r[1] + r[3] * 0.8); p.mouse.down()
    p.mouse.move(r[0] + r[2] * 0.4, r[1] + r[3] * 0.4, steps=5)
    p.mouse.move(r[0] + 2, r[1] + 2, steps=5); p.mouse.up(); p.wait_for_timeout(150)
    sc2 = p.evaluate("[document.querySelector('#scroller').scrollLeft, document.querySelector('#scroller').scrollTop]")
    f2 = p.evaluate(FRAME)
    assert sc2[1] < sc1[1] and f2[1] < f1[1], (sc1, sc2, f1, f2)
    # scrolling the plan moves the frame too
    p.evaluate("document.querySelector('#scroller').scrollTop += 300"); p.wait_for_timeout(150)
    assert p.evaluate(FRAME)[1] > f2[1]
    assert not c.errors, c.errors
    c.close()

@test
def it_follows_the_plan_and_the_selection(pw, base):
    c, p = editor(pw, base)
    zoom_in(p)
    p.focus('#plan .seat[data-t="bt3"][data-i="0"]'); p.keyboard.press('Escape')
    p.click('#plan .tgrp[data-tg="bt3"] .tbody', force=True); p.wait_for_timeout(200)
    assert p.evaluate("document.querySelectorAll('#minimap .mmt.sel').length") == 1
    assert not c.errors, c.errors
    c.close()

@test
def hidden_in_the_list_view_and_on_phones(pw, base):
    c, p = editor(pw, base)
    zoom_in(p)
    assert p.evaluate("!document.querySelector('#minimap').hidden")
    p.click('#viewsw [data-view=list]'); p.wait_for_selector('#listview:not([hidden])')
    assert not p.is_visible('#minimap')
    c.close()
    # a phone opens big plans as the list (B3d); choose the drawing first
    c = Ctx(pw, base, events=[big_event(200)], viewport=(390, 844))
    p = c.goto('/edit/ev1', wait='#viewsw', timeout=30000)
    p.evaluate("localStorage.setItem('supra.view', 'plan')")
    p = c.goto('/edit/ev1', wait='#plan .tbody', timeout=30000); p.wait_for_timeout(300)
    zoom_in(p)
    assert not p.is_visible('#minimap')
    c.close()

@test
def its_hint_is_translated(pw, base):
    c, p = editor(pw, base, n=100)
    zoom_in(p, 5)
    assert 'Overview' in p.evaluate("document.querySelector('#minimap').title")
    p.click('[data-lang=ka]'); p.wait_for_timeout(100)
    p.click('#zin'); p.wait_for_timeout(150)
    assert 'მიმოხილვა' in p.evaluate("document.querySelector('#minimap').title")
    c.close()
