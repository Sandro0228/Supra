"""Editor: panels as tabs and as a phone sheet, keyboard use, zoom and language switching."""
from harness import Ctx, test

PHONES = [(320, 568), (375, 812), (390, 844), (430, 932)]

def editor(pw, base, vp=(1440, 900), **kw):
    c = Ctx(pw, base, session=True, viewport=vp, **kw)
    p = c.goto('/edit/ev1', wait='#plan .tbody'); p.wait_for_timeout(250)
    return c, p

def active(p):
    return p.evaluate("(()=>{const a=document.activeElement;return a.id||a.getAttribute('data-panel')||a.className.baseVal||a.className})()")

@test
def panels_are_tabs_with_arrow_keys(pw, base):
    c, p = editor(pw, base)
    assert p.get_attribute('#nav', 'role') == 'tablist'
    assert p.locator('#nav [role=tab]').count() == 5
    p.focus('#tab-event'); p.keyboard.press('ArrowRight'); assert active(p) == 'tab-guests'
    p.keyboard.press('End'); assert active(p) == 'tab-photos'
    p.keyboard.press('ArrowRight'); assert active(p) == 'tab-event'
    p.keyboard.press('Home'); p.keyboard.press('ArrowLeft'); assert active(p) == 'tab-photos'
    p.keyboard.press('ArrowLeft'); assert active(p) == 'tab-share'
    p.keyboard.press('Enter'); p.wait_for_selector('#left[role=tabpanel]')
    assert p.get_attribute('#tab-share', 'aria-selected') == 'true'
    assert p.get_attribute('#left', 'aria-labelledby') == 'tab-share'
    # desktop keeps focus where the person is; panel is a side region, not a modal
    assert p.get_attribute('#drawer', 'aria-modal') is None
    p.keyboard.press('Escape'); p.wait_for_timeout(100)
    assert p.is_hidden('#drawer') and active(p) == 'tab-share'
    c.close()

@test
def language_and_style_are_radio_groups(pw, base):
    c, p = editor(pw, base)
    assert p.get_attribute('#lang', 'role') == 'radiogroup'
    p.focus('[data-lang=en]'); p.keyboard.press('ArrowRight'); p.wait_for_timeout(150)
    assert p.evaluate('document.documentElement.lang') == 'ka'
    assert p.get_attribute('[data-lang=ka]', 'aria-checked') == 'true' and active(p) == ''  or p.evaluate("document.activeElement.dataset.lang") == 'ka'
    p.click('#tab-event'); p.wait_for_selector('[data-pal]')
    g = p.locator('[role=radiogroup]:has([data-pal])')
    assert g.count() == 1 and g.get_attribute('aria-label')
    p.focus('[data-pal][aria-checked=true]'); p.keyboard.press('ArrowRight'); p.wait_for_timeout(150)
    assert p.evaluate("document.activeElement.dataset.pal") == 'sage'
    assert p.get_attribute('[data-pal=sage]', 'aria-checked') == 'true'
    c.close()

@test
def every_button_has_a_type_and_a_name(pw, base):
    c, p = editor(pw, base)
    for tab in ['event', 'guests', 'share']:
        p.click('#tab-' + tab); p.wait_for_timeout(100)
        p.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)")
        bad = p.evaluate("""[...document.querySelectorAll('button')].filter(b=>!b.getAttribute('type')||!(b.getAttribute('aria-label')||b.textContent.trim())).map(b=>b.outerHTML.slice(0,80))""")
        assert not bad, bad
    p.click('.seat >> nth=0'); p.wait_for_selector('#right .dhead')
    p.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)")
    bad = p.evaluate("""[...document.querySelectorAll('button')].filter(b=>!b.getAttribute('type')||!(b.getAttribute('aria-label')||b.textContent.trim())).map(b=>b.outerHTML.slice(0,80))""")
    assert not bad, bad
    names = p.evaluate("[...document.querySelectorAll('#plan .seat,#plan .tbody,#plan .venue')].map(e=>e.getAttribute('aria-label'))")
    assert all(names) and any('Empty seat' in n or 'Table 1' in n for n in names), names[:5]
    assert p.get_attribute('#scroller', 'role') == 'region' and p.get_attribute('#scroller', 'aria-label')
    c.close()

@test
def keyboard_selects_and_moves_tables(pw, base):
    c, p = editor(pw, base)
    p.focus('#plan .tbody[data-table=t1]')
    x0 = p.evaluate("window.__supraState().tables[1].x")
    p.keyboard.press('ArrowRight'); p.keyboard.press('Shift+ArrowRight')
    assert p.evaluate("window.__supraState().tables[1].x") == x0 + 60
    assert p.evaluate("document.activeElement.dataset.table") == 't1'
    p.keyboard.press('Enter'); p.wait_for_selector('#t-name')
    p.keyboard.press('Escape'); p.wait_for_timeout(100)
    assert p.evaluate("document.activeElement.dataset.table") == 't1'
    c.close()

@test
def phone_sheet_is_modal_and_returns_focus(pw, base):
    for vp in PHONES:
        c, p = editor(pw, base, vp, has_touch=True, is_mobile=True)
        p.click('#tab-guests'); p.wait_for_selector('#drawer[aria-modal=true]')
        assert active(p) == 'dtitle', active(p)
        assert p.evaluate("document.querySelector('#canvas').inert && document.querySelector('.bar').inert")
        box = p.locator('#drawer').bounding_box()
        assert box['y'] >= 0 and box['y'] + box['height'] <= vp[1] + 1, box
        close = p.locator('#drawer [data-act=close]').bounding_box()
        assert close['width'] >= 43.5 and close['height'] >= 43.5, close   # 44 px touch target; Firefox rounds to 43.99…
        assert p.get_attribute('#drawer [data-act=close]', 'aria-label') == 'Close panel'
        # focus stays inside the sheet
        for _ in range(12): p.keyboard.press('Tab')
        assert p.evaluate("document.getElementById('drawer').contains(document.activeElement)")
        p.keyboard.press('Shift+Tab')
        assert p.evaluate("document.getElementById('drawer').contains(document.activeElement)")
        p.click('#backdrop', position={'x': 10, 'y': 10}); p.wait_for_timeout(150)
        assert p.is_hidden('#drawer') and active(p) == 'tab-guests', active(p)
        assert not p.evaluate("document.querySelector('#canvas').inert")
        w = p.evaluate('document.documentElement.scrollWidth')
        assert w <= vp[0], (vp, w)
        c.close()

@test
def zoom_survives_panels_and_has_keyboard_and_fit(pw, base):
    c, p = editor(pw, base)
    width = lambda: p.evaluate("document.querySelector('#plan').getBoundingClientRect().width")
    p.click('#zin'); p.click('#zin'); w0 = width()
    p.click('#tab-event'); p.wait_for_timeout(100); assert abs(width() - w0) < 1
    p.click('[data-act=close]'); p.wait_for_timeout(100); assert abs(width() - w0) < 1
    p.focus('#scroller'); p.keyboard.press('-'); assert width() < w0
    p.keyboard.press('+'); assert abs(width() - w0) < 2
    p.click('#zall'); fit = p.locator('#plan').bounding_box(); sc = p.locator('#scroller').bounding_box()
    assert fit['height'] <= sc['height'] and fit['width'] <= sc['width'], (fit, sc)
    p.click('#zwidth'); assert width() >= fit['width']
    # ctrl + wheel (also what trackpad pinch sends)
    w1 = width(); p.mouse.move(700, 450); p.keyboard.down('Control'); p.mouse.wheel(0, -200); p.keyboard.up('Control'); p.wait_for_timeout(100)
    assert width() > w1
    c.close()

@test
def phone_starts_fit_to_width_and_pinch_zooms(pw, base):
    c, p = editor(pw, base, (390, 844), has_touch=True, is_mobile=True)
    w0 = p.evaluate("document.querySelector('#plan').getBoundingClientRect().width")
    assert w0 > 390, w0  # fit width uses what is in the room, so names are larger than a whole-page fit
    # WebKit won't construct Touch objects from script: then send plain events carrying the same finger positions
    p.evaluate("""(()=>{const el=document.getElementById('scroller');
      const mk=(id,x,y)=>{try{return new Touch({identifier:id,target:el,clientX:x,clientY:y})}catch(e){return {identifier:id,target:el,clientX:x,clientY:y}}};
      const fire=(type,touches,cancelable)=>{let ev=null;
        try{ev=new TouchEvent(type,{touches,bubbles:true,cancelable})}catch(e){}
        if(!ev||ev.touches.length!==touches.length){ev=new Event(type,{bubbles:true,cancelable});Object.defineProperty(ev,'touches',{value:touches})}
        el.dispatchEvent(ev)};
      fire('touchstart',[mk(1,150,400),mk(2,250,400)],false);
      fire('touchmove',[mk(1,100,400),mk(2,300,400)],true);
      fire('touchend',[],false);})()""")
    w1 = p.evaluate("document.querySelector('#plan').getBoundingClientRect().width")
    assert w1 > w0 * 1.8, (w0, w1)
    # help button brings the gesture tip back after it was dismissed
    if p.is_visible('#hint'): p.click('[data-act=hintok]')
    assert p.is_hidden('#hint') and active(p) == 'help'
    p.click('#help'); assert p.is_visible('#hint') and p.get_attribute('#help', 'aria-expanded') == 'true'
    c.close()

@test
def language_switch_keeps_search_selection_panel_and_zoom(pw, base):
    c, p = editor(pw, base)
    p.click('#zin'); w0 = p.evaluate("document.querySelector('#plan').getBoundingClientRect().width")
    p.click('#tab-guests'); p.fill('#find', 'მარ')
    p.click('[data-lang=ka]'); p.wait_for_timeout(150)
    assert p.input_value('#find') == 'მარ' and p.get_attribute('#tab-guests', 'aria-selected') == 'true'
    assert abs(p.evaluate("document.querySelector('#plan').getBoundingClientRect().width") - w0) < 1
    assert p.evaluate('document.documentElement.lang') == 'ka' and 'დასხდომის' in p.title()
    assert p.get_attribute('#zin', 'aria-label') == 'გადიდება'
    p.click('.seat >> nth=2'); p.wait_for_selector('#right .dhead')
    sel = p.evaluate("document.querySelector('#dtitle').textContent")
    p.click('[data-lang=en]'); p.wait_for_timeout(150)
    assert p.evaluate("document.querySelector('#dtitle').textContent") == sel
    c.close()

@test
def editor_dark_reduced_motion_and_200_percent(pw, base):
    c, p = editor(pw, base, (720, 450), color_scheme='dark', reduced_motion='reduce')
    assert p.evaluate("getComputedStyle(document.body).backgroundColor") != 'rgb(238, 240, 234)'
    p.click('#tab-share'); p.wait_for_selector('#privacy-controls')
    w = p.evaluate('document.documentElement.scrollWidth'); assert w <= 720, w
    c.close()

@test
def organiser_search_matches_latin_and_georgian(pw, base):
    c, p = editor(pw, base)
    p.click('#tab-guests')
    p.fill('#find', 'khutsishvili'); p.wait_for_timeout(200)
    assert 'ანა ხუციშვილი' in p.inner_text('#findres')
    p.fill('#find', 'tsereteli'); p.wait_for_timeout(200)
    assert 'ირაკლი წერეთელი' in p.inner_text('#findres')
    p.fill('#find', 'მარ'); p.wait_for_timeout(200)
    assert p.inner_text('#findres').count('მარიამ') == 4
    c.close()

@test
def side_counts_say_which_side_in_words(pw, base):
    c, p = editor(pw, base)
    s = p.locator('#stats .sides')
    assert s.inner_text().split() == ['Bride', '1', 'Groom', '1'], s.inner_text()   # not colour alone (R11)
    assert s.locator('span[title]').evaluate_all('xs => xs.map(x => x.title)') == ["Bride's side", "Groom's side"]
    c.close()
    for vp in PHONES[:1]:                                              # still fits the phone's top bar
        c, p = editor(pw, base, vp=vp)
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth'), vp
        c.close()

# ---- B3a: moving a guest from their card, without dragging ----

def St(p): return p.evaluate('window.__supraState()')
def tab(s, tid): return next(t for t in s['tables'] if t['id'] == tid)
def seat_card(p, t, i):
    p.click('#plan .seat[data-t="%s"][data-i="%d"]' % (t, i)); p.wait_for_selector('#g-move')

@test
def a_guest_moves_to_another_table_from_their_card(pw, base):
    c, p = editor(pw, base)
    seat_card(p, 't1', 0); p.click('[data-act=unseat]'); p.wait_for_timeout(100)      # Table 1 now has a free seat
    gid = tab(St(p), 't2')['seats'][0]
    seat_card(p, 't2', 0)
    labels = p.eval_on_selector_all('#g-move optgroup', 'e => e.map(g => g.label)')
    assert labels == ['Tables with a free seat', 'Swap places with'], labels
    assert 'Table 1 · 1 free seat' in p.eval_on_selector('#g-move optgroup', 'g => g.textContent')
    p.click('[data-act=gmove]')                                                         # nothing chosen: focus the choice
    assert p.evaluate('document.activeElement.id') == 'g-move' and tab(St(p), 't2')['seats'][0] == gid
    p.select_option('#g-move', 't:t1'); p.click('[data-act=gmove]')
    s = St(p)
    assert tab(s, 't1')['seats'][0] == gid and tab(s, 't2')['seats'][0] is None
    assert p.input_value('#g-name') == s['guests'][gid]['name'] and 'Table 1' in p.inner_text('#right .dhead')   # the card follows them
    assert 'moved to Table 1' in p.inner_text('body') and p.evaluate('document.activeElement.id') == 'g-move'
    p.click('#undo'); assert tab(St(p), 't2')['seats'][0] == gid                       # one Undo
    assert not c.errors, c.errors
    c.close()

@test
def two_guests_swap_places_from_a_card(pw, base):
    c, p = editor(pw, base)
    s0 = St(p); a, b = tab(s0, 't1')['seats'][2], tab(s0, 't2')['seats'][3]
    seat_card(p, 't1', 2)
    assert p.locator('#g-move optgroup').count() == 1                                   # every table is full: swaps only
    assert p.locator('#g-move option[value="g:%s"]' % a).count() == 0                  # not themselves
    p.select_option('#g-move', 'g:' + b); p.click('[data-act=gmove]')
    s = St(p)
    assert tab(s, 't1')['seats'][2] == b and tab(s, 't2')['seats'][3] == a
    assert 'swapped places' in p.inner_text('body')
    p.click('#undo'); s = St(p); assert tab(s, 't1')['seats'][2] == a and tab(s, 't2')['seats'][3] == b
    assert not c.errors, c.errors
    c.close()

@test
def the_couple_are_not_moved_or_swapped(pw, base):
    c, p = editor(pw, base)
    p.evaluate("""() => import('/js/core.js').then(c => import('/js/state.js').then(m => m.commit(() => {
        Object.assign(c.appState.S.guests.g02, {host: 'bride'}); Object.assign(c.appState.S.guests.g01, {host: 'groom'}); })))""")
    head = tab(St(p), 'th')['seats']; bi = head.index('g02')
    p.click('#plan .seat[data-t="th"][data-i="%d"]' % bi); p.wait_for_selector('#g-name')
    assert p.locator('#g-move').count() == 0                                            # the bride's card: no move
    seat_card(p, 't1', 0)
    assert p.locator('#g-move option[value="g:g02"], #g-move option[value="g:g01"]').count() == 0
    assert not c.errors, c.errors
    c.close()

# ---- B3b: a shorter top bar on phones ----

@test
def the_phone_bar_is_one_row_with_a_menu(pw, base):
    for vp in PHONES:
        c, p = editor(pw, base, vp, has_touch=True, is_mobile=True)
        assert p.is_hidden('#lang') and p.is_hidden('#theme') and p.is_visible('#more')
        assert p.is_hidden('#quickadd [data-act=addtable]') and p.is_visible('#quickadd [data-act=layout-tgl]')
        top = p.evaluate("Math.round(document.querySelector('#scroller').getBoundingClientRect().top)")
        assert top <= (150 if vp[0] < 360 else 130), (vp, top)                  # was about 200 before B3b (320 px: the counts wrap)
        small = p.evaluate("""[...document.querySelectorAll('.bar button, .bar a, .float button')].filter(b => b.offsetParent && !b.classList.contains('warn'))
            .filter(b => { const r = b.getBoundingClientRect(); return r.height < 43.5 || r.width < 40 }).map(b => b.id || b.textContent.trim())""")
        assert not small, (vp, small)                                           # every control at least 44 px tall
        w = p.evaluate('document.documentElement.scrollWidth'); assert w <= vp[0], (vp, w)
        c.close()

@test
def the_phone_menu_holds_language_and_theme(pw, base):
    c, p = editor(pw, base, (390, 844), has_touch=True, is_mobile=True)
    assert p.get_attribute('#more', 'aria-expanded') == 'false' and p.get_attribute('#more', 'aria-label') == 'Language and theme'
    p.click('#more')
    assert p.get_attribute('#more', 'aria-expanded') == 'true' and p.is_visible('#lang')
    assert p.evaluate("document.activeElement.dataset.lang") == 'en'           # focus on the current language
    assert 'Switch to dark theme' in p.inner_text('#theme')                    # words, not just the moon
    p.keyboard.press('Escape')
    assert p.is_hidden('#lang') and p.evaluate("document.activeElement.id") == 'more'
    p.click('#more'); p.click('#theme')
    assert p.evaluate("document.documentElement.dataset.theme") == 'dark'
    p.click('#scroller', position={'x': 5, 'y': 300})                         # a tap elsewhere closes it
    assert p.is_hidden('#morepop #lang')
    p.click('#more'); p.click('[data-lang=ka]'); p.wait_for_timeout(150)
    assert p.get_attribute('#more', 'aria-label') == 'ენა და თემა'
    assert not c.errors, c.errors
    c.close()

@test
def phone_layout_tools_wait_behind_edit_layout(pw, base):
    c, p = editor(pw, base, (390, 844), has_touch=True, is_mobile=True)
    tg = '#quickadd [data-act=layout-tgl]'
    assert p.get_attribute(tg, 'aria-expanded') == 'false' and p.inner_text(tg) == 'Edit layout'
    p.click(tg)
    assert p.get_attribute(tg, 'aria-expanded') == 'true' and p.inner_text(tg) == 'Done'
    assert p.is_visible('#quickadd [data-act=addtable]') and p.evaluate("document.activeElement.dataset.act") == 'layout-tgl'
    n = len(p.evaluate('window.__supraState()')['tables'])
    p.click('#quickadd [data-act=addtable]'); assert len(p.evaluate('window.__supraState()')['tables']) == n + 1
    vs = p.locator('#viewsw').bounding_box(); qa = p.locator('#quickadd').bounding_box()
    assert vs['y'] >= qa['y'] + qa['height'] - 1, (vs, qa)                     # Plan / List moves below the tools
    p.keyboard.press('Escape')
    p.click(tg); assert p.is_hidden('#quickadd [data-act=addtable]')
    c.close()
    c, p = editor(pw, base)                                                     # a computer: everything in the bar, no menu
    assert p.is_hidden('#more') and p.is_visible('#lang') and p.is_visible('#theme')
    assert p.is_hidden('#quickadd [data-act=layout-tgl]') and p.is_visible('#quickadd [data-act=addtable]')
    assert p.inner_text('#theme') == ''
    c.close()

# ---- B3c: on touch, a swipe over a table scrolls instead of moving it ----

TOUCH_DRAG = """([sel, dx, dy]) => {
  const el = document.querySelector(sel), r = el.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const ev = (type, cx, cy, tgt) => tgt.dispatchEvent(new PointerEvent(type, {bubbles: true, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: cy, button: 0}));
  ev('pointerdown', x, y, el);
  for (let k = 1; k <= 5; k++) ev('pointermove', x + dx * k / 5, y + dy * k / 5, window);
  ev('pointerup', x + dx, y + dy, window);
}"""

def table_xy(p, tid):
    t = next(t for t in p.evaluate('window.__supraState()')['tables'] if t['id'] == tid)
    return (t['x'], t['y'])

@test
def a_swipe_over_a_table_does_not_move_it(pw, base):
    c, p = editor(pw, base, (390, 844), has_touch=True, is_mobile=True)
    tb = '#plan .tbody[data-table="t1"]'
    assert p.eval_on_selector(tb, 'e => getComputedStyle(e).touchAction') == 'pan-x pan-y'   # the browser may scroll
    xy = table_xy(p, 't1')
    p.evaluate(TOUCH_DRAG, [tb, 0, -120])
    assert table_xy(p, 't1') == xy and p.is_hidden('#drawer')                              # not moved, not selected
    p.evaluate(TOUCH_DRAG, [tb, 0, 0])                                                      # a tap still selects it
    p.wait_for_selector('#drawer[aria-modal=true]'); assert 'Table 1' in p.inner_text('#dtitle')
    p.click('[data-act=close]')
    # with Edit layout on, a finger moves tables again
    p.click('#quickadd [data-act=layout-tgl]')
    assert p.eval_on_selector(tb, 'e => getComputedStyle(e).touchAction') == 'none'
    p.evaluate(TOUCH_DRAG, [tb, 0, -120])
    assert table_xy(p, 't1') != xy
    p.click('#undo'); assert table_xy(p, 't1') == xy
    assert not c.errors, c.errors
    c.close()

@test
def a_selected_table_moves_by_touch_and_the_mouse_is_unchanged(pw, base):
    c, p = editor(pw, base, (1180, 820), has_touch=True)                                    # a tablet: the drawer is beside the plan
    tb = '#plan .tbody[data-table="t2"]'
    xy = table_xy(p, 't2')
    p.evaluate(TOUCH_DRAG, [tb, 0, 0]); p.wait_for_selector('#right .dhead')                # tap: selected
    assert p.eval_on_selector(tb, 'e => e.classList.contains("sel") && getComputedStyle(e).touchAction') == 'none'
    p.evaluate(TOUCH_DRAG, [tb, 60, 0])
    assert table_xy(p, 't2') != xy
    c.close()
    c, p = editor(pw, base)                                                                  # a mouse drags any table, as before
    xy = table_xy(p, 't1'); b = p.locator('#plan .tbody[data-table="t1"]').bounding_box()
    p.mouse.move(b['x'] + b['width'] / 2, b['y'] + b['height'] / 2); p.mouse.down()
    p.mouse.move(b['x'] + b['width'] / 2 + 80, b['y'] + b['height'] / 2, steps=5); p.mouse.up()
    assert table_xy(p, 't1') != xy
    c.close()

@test
def tab_names_fit_on_phones_in_both_languages(pw, base):
    for vp, lang in [(vp, lang) for vp in PHONES for lang in ('en', 'ka')]:
        c, p = editor(pw, base, vp, has_touch=True, is_mobile=True, extra="localStorage.setItem('supra.lang','%s');" % lang)
        cut = p.evaluate("[...document.querySelectorAll('#nav button span')].filter(s => s.scrollWidth > s.clientWidth).map(s => s.textContent)")
        assert not cut, (vp, lang, cut)
        long_ = p.evaluate("[...document.querySelectorAll('#stats, #stats span')].filter(s => getComputedStyle(s).display !== 'inline' && s.scrollWidth > s.clientWidth + 1).length")
        assert not long_, (vp, lang)                                             # the counts aren't cut off either
        assert min(p.evaluate("[...document.querySelectorAll('#nav button')].map(b => b.getBoundingClientRect().height)")) >= 44
        w = p.evaluate('document.documentElement.scrollWidth'); assert w <= vp[0], (vp, w)
        c.close()

@test
def the_edit_layout_button_stays_clear_of_the_plan_list_switch(pw, base):
    for vp, lang in [(vp, lang) for vp in [(320, 568), (360, 740), (390, 844)] for lang in ('en', 'ka')]:
        c, p = editor(pw, base, vp, has_touch=True, is_mobile=True, extra="localStorage.setItem('supra.lang','%s');" % lang)
        a, b = p.evaluate("[document.querySelector('#quickadd .layouttgl').getBoundingClientRect().right, document.querySelector('#viewsw').getBoundingClientRect().left]")
        assert a <= b, (vp, lang, a, b)
        assert p.evaluate("document.querySelector('#quickadd .layouttgl').getBoundingClientRect().height") >= 44
        c.close()
