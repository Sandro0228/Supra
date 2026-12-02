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
