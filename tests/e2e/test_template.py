"""Guest-list template (G1): Excel and CSV in English and Georgian, offered in the Guests panel, and importing a
filled-in template needs no column mapping."""
import os, re, zipfile
from harness import Ctx, test, ROOT
from test_import import editor, open_import, upload, S, empty_event

TPL = os.path.join(ROOT, 'templates')
COLS = {'en': ['Name', 'Side', 'Group', 'Role', 'Meal', 'Child', 'Allergies'],
        'ka': ['სახელი და გვარი', 'მხარე', 'ჯგუფი', 'როლი', 'კერძი', 'ბავშვი', 'ალერგიები']}
MAPPED = ['name', 'side', 'group', 'role', 'meal', 'kid', 'allergies']

@test
def excel_templates_have_headings_and_dropdowns(pw, base):
    for lang, cols in COLS.items():
        z = zipfile.ZipFile(os.path.join(TPL, f'guest-list-{lang}.xlsx'))
        names = z.namelist()
        sheet1 = z.read('xl/worksheets/sheet1.xml').decode()
        shared = z.read('xl/sharedStrings.xml').decode() if 'xl/sharedStrings.xml' in names else sheet1
        assert all(c in shared for c in cols), lang
        assert len(re.findall(r'<dataValidation ', sheet1)) == 4, lang          # side, role, meal, child
        assert re.search(r'<sheetData>.*?<row r="2"', sheet1, re.S) is None, lang   # no made-up guests on sheet 1
        assert 'xl/worksheets/sheet2.xml' in names                             # how to fill in + examples

@test
def filled_templates_import_with_no_mapping(pw, base):
    rows = {'en': ['Nino Beridze,Bride\'s side,Bride\'s family,Maid of honour,Fish,,', 'Luka Beridze,Groom\'s side,Cousins,,Kids menu,Yes,Nuts'],
            'ka': ['ნინო ბერიძე,პატარძლის მხარე,პატარძლის ოჯახი,პატარძლის მეჯვარე,თევზის მენიუ,,', 'ლუკა ბერიძე,სიძის მხარე,ბიძაშვილები,,საბავშვო მენიუ,კი,თხილი']}
    for lang in ('en', 'ka'):
        head = open(os.path.join(TPL, f'guest-list-{lang}.csv'), 'rb').read()
        data = head + '\r\n'.join(rows[lang]).encode('utf-8') + b'\r\n'
        c, p = editor(pw, base, events=empty_event())
        open_import(p); upload(p, f'guest-list-{lang}.csv', data)
        mapped = [p.eval_on_selector(f'[data-imcol="{i}"]', 'e=>e.value') for i in range(7)]
        assert mapped == MAPPED, (lang, mapped)
        p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
        g = {x['name']: x for x in S(p)['guests'].values()}
        a, b = g[rows[lang][0].split(',')[0]], g[rows[lang][1].split(',')[0]]
        assert (a['side'], a['meal'], a['kid'], a.get('role')) == ('bride', 'fish', False, 'maid'), (lang, a)
        assert (b['side'], b['meal'], b['kid'], b['allergies']) == ('groom', 'kids', True, rows[lang][1].split(',')[6]), (lang, b)
        assert not b.get('role'), (lang, b)
        assert not c.errors, c.errors
        c.close()

@test
def the_template_is_offered_in_the_page_language(pw, base):
    c, p = editor(pw, base, events=empty_event())
    p.click('#tab-guests'); p.wait_for_selector('#find')
    p.evaluate("document.querySelectorAll('#left details').forEach(d=>d.open=true)")
    hrefs = p.eval_on_selector_all('#left [data-tmpl]', 'as => as.map(a => a.getAttribute("href"))')
    assert '/templates/guest-list-en.xlsx' in hrefs and '/templates/guest-list-en.csv' in hrefs, hrefs
    r = p.request.get(base + '/templates/guest-list-en.xlsx'); assert r.ok and r.body()[:2] == b'PK'
    p.click('[data-act=import]'); p.wait_for_selector('#xfile', state='attached')
    assert p.get_attribute('#modalroot [data-tmpl]', 'href') == '/templates/guest-list-en.xlsx'
    c.close()
    c = Ctx(pw, base, events=empty_event(), extra="localStorage.setItem('supra.lang','ka');")
    p = c.goto('/edit/ev1?panel=guests', wait='#find')
    assert p.get_attribute('#left [data-tmpl=xlsx]', 'href') == '/templates/guest-list-ka.xlsx'
    c.close()

@test
def empty_guest_list_starts_with_the_template(pw, base):
    ev = empty_event(); d = ev[0]['data']
    d['guests'] = {}; d['tables'][0]['seats'] = [None] * len(d['tables'][0]['seats'])
    c = Ctx(pw, base, events=ev); p = c.goto('/edit/ev1?panel=guests', wait='#find')
    assert p.is_visible('.tmplstart') and 'download the template' in p.inner_text('.tmplstart')
    c.close()
    c, p = editor(pw, base)                                                  # with guests: no start box
    p.click('#tab-guests'); p.wait_for_selector('#find')
    assert p.locator('.tmplstart').count() == 0
    c.close()

# The other import tests swap SheetJS for a stub. This one reads the real Excel template with the real library
# (the same version the app loads), cached in tests/e2e/.cache/ after the first download.
XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'

def real_sheetjs():
    import urllib.request
    path = os.path.join(ROOT, 'tests', 'e2e', '.cache', 'xlsx-0.18.5.full.min.js')
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        req = urllib.request.Request(XLSX_URL, headers={'User-Agent': 'supra-tests'})
        data = urllib.request.urlopen(req, timeout=30).read()
        assert b'XLSX' in data[:5000] or len(data) > 500000, 'unexpected download'
        open(path, 'wb').write(data)
    return open(path, 'rb').read()

@test
def real_excel_template_imports_through_sheetjs(pw, base):
    from openpyxl import load_workbook   # fill the real template like a person would, then import it
    import io
    lib = real_sheetjs()
    for lang, row in (('en', ['Tamar Beridze', "Groom's side", 'Cousins', 'Groomsman', 'Vegan', 'No', 'Gluten']),
                      ('ka', ['თამარ ბერიძე', 'სიძის მხარე', 'ბიძაშვილები', 'სიძის მეგობარი', 'ვეგანური მენიუ', 'არა', 'გლუტენი'])):
        wb = load_workbook(os.path.join(TPL, f'guest-list-{lang}.xlsx'))
        wb.worksheets[0].append(row)
        buf = io.BytesIO(); wb.save(buf)
        c, p = editor(pw, base, events=empty_event())
        c.ctx.route('**/xlsx.full.min.js', lambda r: r.fulfill(body=lib, content_type='text/javascript'))
        open_import(p)
        upload(p, f'guest-list-{lang}.xlsx', buf.getvalue(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
        assert '1 guest in the file' in p.inner_text('.imstats'), p.inner_text('#xprev')
        mapped = [p.eval_on_selector(f'[data-imcol="{i}"]', 'e=>e.value') for i in range(7)]
        assert mapped == MAPPED, (lang, mapped)
        p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
        g = [x for x in S(p)['guests'].values() if x['name'] == row[0]][0]
        assert (g['side'], g['group'], g.get('role'), g['meal'], g['kid'], g['allergies']) == ('groom', row[2], 'groomsman', 'vegan', False, row[6]), (lang, g)
        assert not c.errors, c.errors
        c.close()

@test
def roles_read_as_people_write_them(pw, base):
    c, p = editor(pw, base, events=empty_event())
    open_import(p)
    csv = 'Name,Role\r\nA One,Best man\r\nB Two,witness\r\nC Three,Maid of Honor\r\nD Four,bridesmaid\r\nE Five,Groomsmen\r\nF Six,მეჯვარე\r\nG Seven,Bride\r\n'.encode('utf-8')
    upload(p, 'roles.csv', csv); p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
    r = {g['name']: g.get('role', '') for g in S(p)['guests'].values() if not g.get('host')}
    assert r['A One'] == r['B Two'] == r['F Six'] == 'bestman' and r['C Three'] == 'maid', r
    assert r['D Four'] == 'bridesmaid' and r['E Five'] == 'groomsman' and r['G Seven'] == '', r   # "Bride" is not a role
    c.close()

@test
def the_preview_shows_roles_only_when_the_file_has_them(pw, base):
    c, p = editor(pw, base, events=empty_event())
    open_import(p)
    upload(p, 'roles.csv', 'Name,Side,Role\r\nA One,Groom,Best man\r\nB Two,Bride,\r\n'.encode('utf-8'))
    heads = p.eval_on_selector_all('.imtab th', 'e => e.map(x => x.textContent)')
    assert heads[:7] == ['Name', 'Table', 'Seat', 'Group', 'Side', 'Role', 'Meal'], heads
    rows = p.eval_on_selector_all('.imtab tr', 'e => e.slice(1).map(r => [...r.cells].map(x => x.textContent))')
    assert rows[0][5] == 'Best man' and rows[1][5] == '', rows                                   # under Role
    # a list without roles keeps the usual table (another file chosen in the same dialog)
    upload(p, 'plain.csv', 'Name,Side\r\nA One,Groom\r\n'.encode('utf-8'))
    heads = p.eval_on_selector_all('.imtab th', 'e => e.map(x => x.textContent)')
    assert 'Role' not in heads, heads
    assert not c.errors, c.errors
    c.close()
