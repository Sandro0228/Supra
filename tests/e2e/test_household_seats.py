"""GP1 (migration 020): the invitation page shows where the household sits, once the couple say seating is ready."""
import copy
from harness import Ctx, test, PLAN
from test_rsvp import event, invite, rsvp
from test_plans import editor, ev

def ready(seat_mode=None, extra=True):
    d = copy.deepcopy(PLAN)
    d['event']['seatsReady'] = True
    if seat_mode: d['event']['seatMode'] = seat_mode
    if extra: d['rsvpExtra'] = {'g10': {'inv': 'i1', 'name': 'Levan'}, 'g11': {'inv': 'other', 'name': 'Sopo'}}
    return d

@test
def no_seats_on_the_invitation_until_seating_is_ready(pw, base):
    c, p = rsvp(pw, base)
    assert p.locator('.rseats').count() == 0 and p.is_visible('.rform')
    c.close()

@test
def household_sees_its_tables_and_seats(pw, base):
    c, p = rsvp(pw, base, ev=event(data=ready()))
    box = p.locator('.rseats')
    assert box.locator('h2').inner_text() == 'Where you sit'
    tables = box.locator('.rstable').all_inner_texts()
    assert tables == ['Head table', 'Table 1'], tables
    txt = box.inner_text()
    for s in ('ლაშა ბერიძე', 'Seat 1', 'თეონა ბერიძე', 'Seat 5', 'ლევან გელაშვილი', 'Seat 6'):
        assert s in txt, s
    assert 'სოფო' not in txt and 'Also at this table' not in txt, 'another household\'s plus-one, or tablemates'
    assert 'მარიამ' not in p.inner_text('#guest'), 'tablemates only when the guest page shows them'
    assert p.is_visible('.rform'), 'the reply form stays under the seats'
    p.click('[data-glang=ka]')
    assert p.locator('.rseats h2').inner_text() == 'სად სხდებით' and 'ადგილი 5' in p.inner_text('.rseats')
    assert not c.errors, c.errors
    c.close()

@test
def tablemates_follow_the_guest_page_setting(pw, base):
    c, p = rsvp(pw, base, ev=event(data=ready(), show_tablemates=True))
    mates = p.locator('.rseats .rmates')
    assert mates.count() == 2
    t1 = mates.nth(1).inner_text()
    assert 'Also at this table' in t1 and 'მარიამ ჯაფარიძე' in t1 and 'სოფო გელაშვილი' in t1, t1
    assert 'თეონა' not in t1 and 'ლევან' not in t1, 'the household is not its own tablemate'
    assert 'ნინო კაპანაძე' in mates.nth(0).inner_text()
    c.close()

@test
def seated_by_table_shows_no_seat_numbers(pw, base):
    c, p = rsvp(pw, base, ev=event(data=ready('table', extra=False)))
    txt = p.inner_text('.rseats')
    assert 'Seat ' not in txt and txt.count('Take any free seat at this table') == 2, txt
    c.close()

@test
def free_weddings_show_seats_too(pw, base):
    c, p = rsvp(pw, base, ev=event(data=ready(), plan='free'))
    assert p.is_visible('.rinvited') and p.locator('.rseats .rstable').count() == 2
    c.close()

@test
def couple_say_seating_is_ready_from_the_invitations_tab(pw, base):
    for plan in ('free', 'standard'):
        c, p = editor(pw, base, ev(plan))
        p.click('#tab-invites'); p.wait_for_selector('#rs-seats')
        box = p.locator('#rs-seats')
        assert not box.is_checked() and 'Seating is ready' in p.inner_text('#left'), plan
        box.check()
        assert p.evaluate("window.__supraState().event.seatsReady") is True
        p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).events[0].data.event.seatsReady === true", timeout=5000)
        p.click('#undo')
        assert p.evaluate("window.__supraState().event.seatsReady") is None, 'undo'
        if plan == 'standard':
            p.wait_for_selector('#rs-seats'); assert not p.locator('#rs-seats').is_checked()
            p.locator('#rs-seats').check(); p.locator('#rs-seats').uncheck()
            assert p.evaluate("'seatsReady' in window.__supraState().event") is False
        assert not c.errors, c.errors
        c.close()
