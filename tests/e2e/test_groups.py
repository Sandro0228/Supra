"""Groups suggested for you (G4): after a pasted list or an import, guests without a group who share a surname are
offered as groups (Latin and Georgian spellings are one family, Ivanov and Ivanova too), and once made, "Seat by
groups" seats them together straight away. Each step is one Undo."""
from harness import test
from test_import import editor, empty_event, open_import, upload, S

def suggest(p, fresh=None):
    return p.evaluate("""f => import('/js/groups.js').then(m => import('/js/core.js').then(c =>
        m.suggestGroups(c.appState.S, f).map(x => [x.name, x.ids.length])))""", fresh)

def guests_tab(p):
    if not p.is_visible('#find'): p.click('#tab-guests'); p.wait_for_selector('#find')
    p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")

def paste(p, text):
    guests_tab(p); p.fill('#bulk', text); p.click('[data-act=bulk]')

def by_name(p): return {g['name']: g for g in S(p)['guests'].values()}

@test
def surnames_match_across_scripts_and_forms(pw, base):
    c, p = editor(pw, base, events=empty_event())
    paste(p, "Nino Mchedlidze\nGiorgi Mchedlidze\nნინო მჭედლიძე\nIvan Ivanov\nAnna Ivanova\nOlga Ivanova\n"
             "Levan Gogoladze\nAna Gogoladze\nTamar\n# Work\nEka Tsereteli\nDato Tsereteli\nSalo Tsereteli")
    # Mchedlidze/მჭედლიძე are one family; Ivanov/Ivanova too (named Ivanov); two Gogoladzes are too few;
    # the Tseretelis already have a group (Work); a one-word name has no surname
    assert suggest(p) == [['Ivanov', 3], ['Mchedlidze', 3]], suggest(p)
    assert not c.errors, c.errors
    c.close()

@test
def paste_offers_groups_then_seats_them_together(pw, base):
    c, p = editor(pw, base)
    p.click('[data-act=addtable]'); p.click('[data-act=addtable]')   # the fixture is full: room for the new families
    n0 = len(S(p)['guests'])
    paste(p, "Nino Zedginidze\nGiorgi Zedginidze\nAna Zedginidze\nLuka Zedginidze\n"
             "Eka Tsiklauri\nDato Tsiklauri\nSalo Tsiklauri\nMeri Abuladze")
    box = p.locator('.gshint')
    assert box.is_visible() and 'Groups suggested for you' == box.get_attribute('aria-label')
    txt = box.inner_text()
    assert 'Zedginidze · 4 guests' in txt and 'Tsiklauri · 3 guests' in txt and 'Abuladze' not in txt, txt
    # untick one family, make the other a group
    p.locator('.gsfam', has_text='Tsiklauri').locator('input').uncheck()
    p.click('[data-act=gs-yes]')
    G = by_name(p)
    assert all(G[n]['group'] == 'Zedginidze' for n in G if n.endswith('Zedginidze'))
    assert all(G[n]['group'] == '' for n in G if n.endswith('Tsiklauri'))
    assert 'One group made.' in box.inner_text() and p.is_visible('[data-act=gs-seat]')
    assert p.evaluate("document.activeElement.dataset.act") == 'gs-seat'
    # Seat by groups: the four Zedginidzes end up at one table
    p.click('[data-act=gs-seat]'); p.wait_for_timeout(100)
    assert not p.is_visible('.gshint')
    ids = {g['id'] for g in S(p)['guests'].values() if g['name'].endswith('Zedginidze')}
    tables = [t['id'] for t in S(p)['tables'] for s in t['seats'] if s in ids]
    assert len(tables) == 4 and len(set(tables)) == 1, tables
    # one Undo each: seating, then the groups, then the paste
    p.click('#undo'); assert all(g['group'] == 'Zedginidze' for g in S(p)['guests'].values() if g['id'] in ids)
    p.click('#undo'); assert all(g['group'] == '' for g in S(p)['guests'].values() if g['id'] in ids)
    p.click('#undo'); assert len(S(p)['guests']) == n0
    assert not c.errors, c.errors
    c.close()

@test
def not_now_and_undo_take_the_box_away(pw, base):
    c, p = editor(pw, base, events=empty_event())
    paste(p, "Nino Beridze\nGiorgi Beridze\nAna Beridze")
    assert p.is_visible('.gshint')
    p.click('[data-act=gs-no]'); assert not p.is_visible('.gshint')
    assert p.evaluate("document.activeElement.id") == 'find'
    assert all(g['group'] == '' for g in S(p)['guests'].values() if 'Beridze' in g['name'])
    paste(p, "Levan Kapanadze\nAna Kapanadze\nDato Kapanadze")
    assert p.is_visible('.gshint')
    p.click('#undo'); p.wait_for_timeout(50)
    assert not p.is_visible('.gshint')                    # the guests it offered are gone
    # nothing to offer: no box at all
    paste(p, "Tamar Gogoladze\nEka Tsereteli")
    assert not p.is_visible('.gshint')
    assert not c.errors, c.errors
    c.close()

@test
def import_offers_groups_in_georgian(pw, base):
    c, p = editor(pw, base, events=empty_event(), extra="localStorage.setItem('supra.lang','ka');")
    open_import(p)
    csv = 'სახელი\r\nნიკა გელაშვილი\r\nანა გელაშვილი\r\nლია გელაშვილი\r\nGiorgi Gelashvili\r\nნინო ლომიძე\r\n'.encode('utf-8')
    upload(p, 'guests.csv', csv)
    p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
    box = p.locator('.gshint')
    assert 'გელაშვილი · 4 სტუმარი' in box.inner_text(), box.inner_text()   # Georgian is never capitalised
    assert 'ლომიძე' not in box.inner_text()
    p.click('[data-act=gs-yes]')
    assert 'შეიქმნა ერთი ჯგუფი.' in box.inner_text()
    assert sum(g['group'] == 'გელაშვილი' for g in S(p)['guests'].values()) == 4
    assert not c.errors, c.errors
    c.close()
