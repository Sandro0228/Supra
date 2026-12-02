"""Several guests at once (C6a): checkboxes in the list view and the bar that changes the picked guests together,
one undoable step per change."""
from harness import test
from test_listview import open_plan

state = lambda p: p.evaluate('window.__supraState()')

@test
def pick_guests_and_change_them_together(pw, base):
    c, p = open_plan(pw, base, list_view=True)
    assert p.locator('.lvbar').count() == 0                            # nothing picked: no bar
    p.check('[data-pick=g13]'); p.check('[data-pick=g14]')
    assert p.inner_text('.lvbarn') == '2 guests picked'
    assert p.evaluate('document.activeElement.dataset.pick') == 'g14'  # focus stays on the checkbox
    p.click('[data-bulk="side:groom"]')
    S = state(p); assert S['guests']['g13']['side'] == S['guests']['g14']['side'] == 'groom'
    p.select_option('#pk-meal', 'fish')
    S = state(p); assert S['guests']['g13']['meal'] == S['guests']['g14']['meal'] == 'fish'
    p.fill('#pk-group', 'Cousins'); p.click('[data-bulk=group]')
    S = state(p); assert S['guests']['g13']['group'] == S['guests']['g14']['group'] == 'Cousins'
    p.click('#undo')                                                    # each change is one step
    p.wait_for_function("window.__supraState().guests.g13.group === ''")
    assert state(p)['guests']['g14']['meal'] == 'fish'
    assert not c.errors, c.errors
    c.close()

@test
def seat_unseat_and_pick_a_whole_table(pw, base):
    c, p = open_plan(pw, base, list_view=True)
    p.check('[data-pickt=wait]')                                        # both unseated guests
    assert p.inner_text('.lvbarn') == '2 guests picked'
    opts = p.eval_on_selector_all('#pk-table option', 'os => os.map(o => [o.value, o.disabled])')
    assert ['t1', False] in opts and ['th', True] in opts, opts         # Table 1 has 2 free seats, head table none
    p.select_option('#pk-table', 't1')
    S = state(p)
    assert S['waiting'] == [] and 'g09' in S['tables'][1]['seats'] and 'g10' in S['tables'][1]['seats']
    p.click('[data-bulk=clear]')
    p.check('[data-pickt=t2]')
    assert p.inner_text('.lvbarn') == '6 guests picked'
    p.click('[data-bulk=unseat]')
    S = state(p)
    assert all(s is None for s in S['tables'][2]['seats']) and len(S['waiting']) == 6
    assert not c.errors, c.errors
    c.close()

@test
def remove_picked_guests_after_a_confirm(pw, base):
    c, p = open_plan(pw, base, list_view=True)
    p.check('[data-pick=g06]'); p.check('[data-pick=g07]')            # the two guests of rule r1
    p.click('[data-bulk=remove]')
    assert 'Remove 2 guests from the plan?' in p.inner_text('.lvbar')
    assert p.evaluate('document.activeElement.dataset.bulk') == 'remove-yes'
    p.click('[data-bulk=cancel]'); assert len(state(p)['guests']) == 18
    p.click('[data-bulk=remove]'); p.click('[data-bulk=remove-yes]')
    S = state(p)
    assert 'g06' not in S['guests'] and 'g07' not in S['guests'] and S['rules'] == []
    assert p.locator('.lvbar').count() == 0
    p.click('#undo'); p.wait_for_function("!!window.__supraState().guests.g06")
    assert not c.errors, c.errors
    c.close()

@test
def pick_bar_in_georgian_and_on_a_phone(pw, base):
    c, p = open_plan(pw, base, lang='ka', list_view=True)
    p.check('[data-pick=g13]')
    assert p.inner_text('.lvbarn') == 'მონიშნულია 1 სტუმარი'
    assert p.get_attribute('[data-pick=g13]', 'aria-label').startswith('მონიშვნა: ')
    c.close()
    c, p = open_plan(pw, base, vp=(375, 812), list_view=True)
    p.check('[data-pick=g13]')
    assert p.evaluate("document.getElementById('listview').scrollWidth <= document.getElementById('listview').clientWidth")
    c.close()

seat = lambda t, i: f'#plan .seat[data-t="{t}"][data-i="{i}"]'

@test
def shift_click_seats_on_the_plan(pw, base):
    c, p = open_plan(pw, base)                                          # plan view
    p.wait_for_selector('#plan .tbody')
    p.click(seat('t2', 0), modifiers=['Shift']); p.click(seat('t2', 1), modifiers=['Control'])
    assert p.locator('#plan .pkring').count() == 2
    assert p.is_visible('#pickfloat') and p.inner_text('#pickfloat .lvbarn') == '2 guests picked'
    assert p.get_attribute(seat('t2', 0), 'aria-label').endswith('(picked)')
    assert p.locator('#g-name').count() == 0                            # picking doesn't open the inspector
    p.click(seat('t2', 1), modifiers=['Shift'])                         # again: unpicked
    assert p.locator('#plan .pkring').count() == 1
    p.click('#pickfloat [data-bulk="side:bride"]')
    assert state(p)['guests']['g13']['side'] == 'bride'
    p.click('[data-view=list]')                                         # the picks carry over to the list
    assert p.is_checked('[data-pick=g13]') and p.is_hidden('#pickfloat') and p.is_visible('#listview .lvbar')
    p.click('[data-view=plan]')
    p.click('#pickfloat [data-bulk=clear]')
    assert p.is_hidden('#pickfloat') and p.locator('#plan .pkring').count() == 0
    p.click(seat('t2', 2)); p.wait_for_selector('#g-name')              # a plain click still opens the guest
    assert not c.errors, c.errors
    c.close()

@test
def pick_seats_from_the_keyboard(pw, base):
    c, p = open_plan(pw, base)
    p.wait_for_selector('#plan .tbody')
    p.focus(seat('t2', 0)); p.keyboard.press('Shift+Enter')
    assert p.evaluate("document.activeElement.dataset.i") == '0'        # focus stays on the seat
    p.keyboard.press('ArrowRight'); p.keyboard.press('Shift+Enter')
    assert p.inner_text('#pickfloat .lvbarn') == '2 guests picked'
    p.click('#pickfloat [data-bulk=remove]'); p.click('#pickfloat [data-bulk=remove-yes]')
    S = state(p); assert 'g13' not in S['guests'] and 'g14' not in S['guests']
    assert p.is_hidden('#pickfloat')
    assert not c.errors, c.errors
    c.close()

@test
def pick_everyone_the_filters_found(pw, base):
    c, p = open_plan(pw, base)
    p.click('#tab-guests'); p.wait_for_selector('#find')
    p.click('[data-ff=unseated]')
    assert p.inner_text('#findres [data-ffpick]') == 'Pick all 2'
    p.click('#findres [data-ffpick]')
    assert p.inner_text('#pickfloat .lvbarn') == '2 guests picked'
    assert p.inner_text('#findres [data-ffpick]') == 'Unpick all 2'
    assert p.evaluate('document.activeElement.dataset.ffpick') == 'off'
    p.select_option('#pickfloat #pk-table', 't1')                      # seat both at Table 1 from the bar
    S = state(p); assert S['waiting'] == [] and {'g09', 'g10'} <= set(S['tables'][1]['seats'])
    p.click('[data-ff=unseated]'); p.fill('#find', 'მარიამ')           # a plain name search can pick too
    n = p.locator('#findres [data-goto], #findres [data-wait]').count()
    p.click('#findres [data-ffpick]')
    assert p.inner_text('#pickfloat .lvbarn') == f'{n + 2} guests picked'
    p.click('#findres [data-ffpick]')                                   # unpick only these, the other two stay
    assert p.inner_text('#pickfloat .lvbarn') == '2 guests picked'
    assert not c.errors, c.errors
    c.close()

@test
def pick_all_in_georgian(pw, base):
    c, p = open_plan(pw, base, lang='ka')
    p.click('#tab-guests'); p.click('[data-ff=unseated]')
    assert p.inner_text('#findres [data-ffpick]') == 'ყველას მონიშვნა (2)'
    c.close()

@test
def pick_all_on_a_phone_says_so(pw, base):
    c, p = open_plan(pw, base, vp=(390, 844))
    p.click('#tab-guests'); p.click('[data-ff=unseated]'); p.click('#findres [data-ffpick]')
    p.wait_for_selector('.toast:has-text("2 guests picked")')
    assert not c.errors, c.errors
    c.close()

# ---- bug hunt 2026-12-02: review findings on #42–#45 ----

@test
def picks_never_reach_printed_plans(pw, base):
    c, p = open_plan(pw, base)
    p.wait_for_selector('#plan .tbody')
    p.click(seat('t2', 0), modifiers=['Shift'])
    assert p.locator('#plan .pkring').count() == 1                      # on screen
    printed = p.evaluate("import('/js/draw.js').then(m => m.planSVG().inner)")
    assert 'pkring' not in printed and '(picked)' not in printed       # PDF / PNG exports use planSVG()
    c.close()

@test
def set_group_needs_a_name(pw, base):
    c, p = open_plan(pw, base, list_view=True)
    p.check('[data-pick=g03]'); p.check('[data-pick=g04]')            # both in group Work
    p.click('[data-bulk=group]')
    S = state(p); assert S['guests']['g03']['group'] == S['guests']['g04']['group'] == 'Work'
    assert p.evaluate('document.activeElement.id') == 'pk-group'
    c.close()

@test
def typed_group_survives_picking_more(pw, base):
    c, p = open_plan(pw, base, list_view=True)
    p.check('[data-pick=g13]'); p.fill('#pk-group', 'Cousins')
    p.check('[data-pick=g14]')
    assert p.input_value('#pk-group') == 'Cousins'
    c.close()
    c, p = open_plan(pw, base)
    p.wait_for_selector('#plan .tbody')
    p.click(seat('t2', 0), modifiers=['Shift']); p.fill('#pickfloat #pk-group', 'Cousins')
    p.click(seat('t2', 1), modifiers=['Shift'])
    assert p.input_value('#pickfloat #pk-group') == 'Cousins'
    p.click('#pickfloat [data-bulk=group]')
    S = state(p); assert S['guests']['g13']['group'] == S['guests']['g14']['group'] == 'Cousins'
    c.close()

@test
def pick_all_label_follows_picks_made_elsewhere(pw, base):
    c, p = open_plan(pw, base)
    p.click('#tab-guests'); p.click('[data-ff=unseated]'); p.click('#findres [data-ffpick]')
    assert p.inner_text('#findres [data-ffpick]') == 'Unpick all 2'
    p.click('#pickfloat [data-bulk=clear]')
    assert p.inner_text('#findres [data-ffpick]') == 'Pick all 2'
    c.close()

@test
def shift_click_moves_the_tables_tab_stop(pw, base):
    c, p = open_plan(pw, base)
    p.wait_for_selector('#plan .tbody')
    p.click(seat('t2', 3), modifiers=['Shift'])
    assert p.get_attribute(seat('t2', 3), 'tabindex') == '0' and p.get_attribute(seat('t2', 0), 'tabindex') == '-1'
    c.close()
