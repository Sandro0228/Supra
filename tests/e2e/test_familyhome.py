"""G6e "Your events": names families sent and the couple haven't looked at yet are the next step on the hero and a line
on the event's card, both opening the review in the planner's Guests tab."""
from harness import Ctx, test
from test_families import seed

L1 = dict(id='fl1', event_id='ev1', token='t1', label="Bride's parents", side='bride', group_name='', open=True)
def nm(i, status='waiting'):
    return dict(id=i, link_id='fl1', event_id='ev1', name='Guest ' + i, group_name='', hh='', status=status)

@test
def new_family_names_are_the_next_step(pw, base):
    c = Ctx(pw, base, extra=seed([L1], [nm('n1'), nm('n2'), nm('n3', 'added'), nm('n4', 'declined')]))
    p = c.goto('/', '.dashhead'); p.wait_for_selector('.ev')
    assert 'The families sent 2 new names' in p.inner_text('.nextstep')
    assert p.get_attribute('.nextstep a.btn.primary', 'href') == '/edit/ev1?panel=guests'
    assert p.inner_text('.ev .famline') == '2 new names from the families'
    p.click('.ev .famline'); p.wait_for_selector('details[data-sec=families] .famreview')
    assert p.locator('[data-famck]').count() == 2
    assert not c.errors, c.errors
    c.close()

@test
def nothing_shows_without_waiting_names(pw, base):
    c = Ctx(pw, base, extra=seed([L1], [nm('n1', 'added')]))
    p = c.goto('/', '.dashhead'); p.wait_for_selector('.ev')
    assert p.locator('.famline').count() == 0 and 'families' not in p.inner_text('.nextstep')
    c.close()

@test
def in_georgian(pw, base):
    c = Ctx(pw, base, extra=seed([L1], [nm('n1')]) + "localStorage.setItem('supra.lang', 'ka');")
    p = c.goto('/', '.dashhead'); p.wait_for_selector('.ev')
    assert 'ნათესავებმა 1 ახალი სახელი გამოგზავნეს' in p.inner_text('.nextstep')
    assert p.inner_text('.ev .famline') == 'ნათესავებისგან 1 ახალი სახელი'
    c.close()

@test
def the_data_download_includes_family_lists(pw, base):
    c = Ctx(pw, base, extra=seed([L1], [nm('n1')]) + """window.__blobs=[];const oc=URL.createObjectURL;URL.createObjectURL=b=>{window.__blobs.push(b);return oc(b)};HTMLAnchorElement.prototype.click=function(){};""")
    p = c.goto('/account', '.dashhead'); p.wait_for_selector('[data-acexport]')
    p.click('[data-acexport]')
    p.wait_for_function("window.__blobs.length > 0")
    out = p.evaluate("window.__blobs[0].text().then(JSON.parse)")
    assert out['family_links'][0]['label'] == "Bride's parents" and out['family_names'][0]['name'] == 'Guest n1'
    c.close()
