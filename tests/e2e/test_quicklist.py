"""Quick list typing (G2): group headings set the group (and the side when they say bride or groom), couples with
& / and / და, partners with + wife / +1, one household each, and live counts under the box."""
from harness import Ctx, test
from test_import import editor, empty_event, S

def parse(p, text):
    return p.evaluate("t => import('/js/quicklist.js').then(m => m.parseQuickList(t))", text)

@test
def headings_couples_and_partners_are_read(pw, base):
    c, p = editor(pw, base, events=empty_event())
    r = parse(p, "Tamar Lomidze\n# Bride's family\nNino Beridze\nGiorgi & Ana Kapanadze\n\n#  Groom's friends\nLevan Lomidze + wife\nDato Gelashvili +1\nSalome Abashidze and Luka Japaridze\n# Work\nEka Tsereteli")
    rows = [(x['name'], x['group'], x['side'], x.get('hh')) for x in r]
    assert rows == [
        ('Tamar Lomidze', '', '', None),                                   # before any heading: no group
        ('Nino Beridze', "Bride's family", 'bride', None),
        ('Giorgi Kapanadze', "Bride's family", 'bride', 1),                # borrows the surname
        ('Ana Kapanadze', "Bride's family", 'bride', 1),
        ('Levan Lomidze', "Groom's friends", 'groom', 2),
        ('Levan Lomidze — wife', "Groom's friends", 'groom', 2),
        ('Dato Gelashvili', "Groom's friends", 'groom', 3),
        ('Dato Gelashvili — guest', "Groom's friends", 'groom', 3),
        ('Salome Abashidze', "Groom's friends", 'groom', 4),              # two full names stay as written
        ('Luka Japaridze', "Groom's friends", 'groom', 4),
        ('Eka Tsereteli', 'Work', '', None),                               # a heading without bride/groom: no side
    ], rows
    assert r[5]['kind'] == 'f'
    assert not c.errors, c.errors
    c.close()

@test
def typing_shows_counts_and_adds_households(pw, base):
    c, p = editor(pw, base, events=empty_event())
    p.click('#tab-guests'); p.wait_for_selector('#find')
    p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")
    p.fill('#bulk', "# Bride's family\nNino Beridze\nGiorgi & Ana Kapanadze\n# Groom's friends\nLevan Lomidze + wife")
    info = p.inner_text('#bulkinfo')
    assert "5 guests · Bride's side 3 · Groom's side 2" in info and "Bride's family 3 · Groom's friends 2" in info, info
    n0 = len(S(p)['guests'])
    p.click('[data-act=bulk]')
    G = {g['name']: g for g in S(p)['guests'].values()}
    assert len(G) == n0 + 5
    assert G['Giorgi Kapanadze']['hh'] and G['Giorgi Kapanadze']['hh'] == G['Ana Kapanadze']['hh']
    assert G['Levan Lomidze']['hh'] == G['Levan Lomidze — wife']['hh'] != G['Ana Kapanadze']['hh']
    assert G['Levan Lomidze — wife']['look']['kind'] == 'f' and G['Nino Beridze'].get('hh') is None
    assert (G['Nino Beridze']['group'], G['Nino Beridze']['side']) == ("Bride's family", 'bride')
    p.click('#undo'); assert len(S(p)['guests']) == n0                  # one undoable step
    assert not c.errors, c.errors
    c.close()

@test
def quick_list_in_georgian(pw, base):
    c = Ctx(pw, base, events=empty_event(), extra="localStorage.setItem('supra.lang','ka');")
    p = c.goto('/edit/ev1?panel=guests', wait='#find')
    p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")
    p.fill('#bulk', "# პატარძლის ოჯახი\nნინო ბერიძე\nგიორგი და ანა კაპანაძე\n# სიძის მეგობრები\nლევან ლომიძე + მეუღლე")
    assert 'პატარძლის მხარე 3' in p.inner_text('#bulkinfo') and 'სიძის მხარე 2' in p.inner_text('#bulkinfo')
    p.click('[data-act=bulk]')
    G = {g['name']: g for g in S(p)['guests'].values()}
    assert G['ანა კაპანაძე']['hh'] == G['გიორგი კაპანაძე']['hh'] and G['ანა კაპანაძე']['side'] == 'bride'
    assert 'ლევან ლომიძე — მეუღლე' in G and G['ლევან ლომიძე — მეუღლე']['side'] == 'groom'
    c.close()

@test
def household_ids_never_reach_the_guest_page(pw, base):
    c, p = editor(pw, base, events=empty_event())
    p.click('#tab-guests'); p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")
    p.fill('#bulk', 'Giorgi & Ana Kapanadze'); p.click('[data-act=bulk]')
    p.wait_for_function("JSON.parse(localStorage.getItem('mockdb')).events[0].data.guests && Object.values(JSON.parse(localStorage.getItem('mockdb')).events[0].data.guests).some(g => g.hh)")
    pub = p.evaluate("window.supabase.createClient('x','y').rpc('public_plan', {p_token: 'guestcode1'}).then(r => JSON.stringify(r.data))")
    assert '"hh"' not in pub and 'Kapanadze' not in pub, pub[:300]
    c.close()

# ---- G3b: text pasted from WhatsApp or Notes ----

@test
def whatsapp_and_notes_text_is_cleaned(pw, base):
    c, p = editor(pw, base, events=empty_event())
    text = '\n'.join([
        '[02/12/2026, 10:31:05] Nino: Giorgi Beridze',
        '12/02/2026, 10:32 - Tamar Lomidze: Ana Kapanadze',
        '[2/12/26, 9:05 PM] Mom: Levan & Eka Japaridze',
        '[02/12/2026, 10:33] Nino: <Media omitted>',
        'Messages and calls are end-to-end encrypted. No one outside of this chat can read them.',
        '# Groom\'s friends',
        '- Dato Gelashvili',
        '• Salome Abashidze',
        '- [ ] Irakli Tsereteli',
        '☐ Nika Lomidze',
        '3) Beka Japaridze',
        '‎Sopo Kapanadze',
    ])
    rows = [(x['name'], x['group']) for x in parse(p, text)]
    assert rows == [
        ('Giorgi Beridze', ''), ('Ana Kapanadze', ''), ('Levan Japaridze', ''), ('Eka Japaridze', ''),
        ('Dato Gelashvili', "Groom's friends"), ('Salome Abashidze', "Groom's friends"), ('Irakli Tsereteli', "Groom's friends"),
        ('Nika Lomidze', "Groom's friends"), ('Beka Japaridze', "Groom's friends"), ('Sopo Kapanadze', "Groom's friends"),
    ], rows
    assert not c.errors, c.errors
    c.close()

@test
def ordinary_names_are_left_alone(pw, base):
    c, p = editor(pw, base, events=empty_event())
    rows = [x['name'] for x in parse(p, "Ana-Maria Beridze\nO'Brien Kapanadze\nნინო ბერიძე\nMr. Davit Lomidze")]
    assert rows == ['Ana-Maria Beridze', "O'Brien Kapanadze", 'ნინო ბერიძე', 'Mr. Davit Lomidze'], rows
    c.close()
