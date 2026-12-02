"""More ways in (G3a): phone contacts (.vcf) and Word (.docx) go through the same import preview."""
import io, zipfile
from harness import test
from test_import import editor, open_import, upload, S, empty_event
from test_template import real_sheetjs

def names(p):
    return sorted(g['name'] for g in S(p)['guests'].values() if not g.get('host'))

@test
def phone_contacts_vcf(pw, base):
    vcf = ('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Nino Beridze\r\nTEL:+995555000001\r\nEND:VCARD\r\n'
           'BEGIN:VCARD\r\nVERSION:3.0\r\nN:Kapanadze;Giorgi;;;\r\nEND:VCARD\r\n'                       # N only
           'BEGIN:VCARD\r\nVERSION:2.1\r\nFN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:=E1=83=90=E1=83=9C=E1=83=90\r\nEND:VCARD\r\n'  # "ანა", old Android
           'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Levan\r\n  Lomidze\r\nEND:VCARD\r\n')                       # a folded line
    c, p = editor(pw, base, events=empty_event())
    n0 = names(p)
    open_import(p); upload(p, 'contacts.vcf', vcf.encode('utf-8'), 'text/vcard')
    assert '4 guests in the file' in p.inner_text('.imstats'), p.inner_text('#xprev')
    p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
    added = sorted(set(names(p)) - set(n0))
    assert added == sorted(['Nino Beridze', 'Giorgi Kapanadze', 'ანა', 'Levan Lomidze']), added
    assert not c.errors, c.errors
    c.close()

def docx(body):
    W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
    xml = f'<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="{W}"><w:body>{body}</w:body></w:document>'
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
        z.writestr('word/document.xml', xml)
    return buf.getvalue()

P = lambda text, style='': f'<w:p>{f"<w:pPr><w:pStyle w:val=\"{style}\"/></w:pPr>" if style else ""}<w:r><w:t>{text}</w:t></w:r></w:p>'
DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

def import_docx(pw, base, data):
    lib = real_sheetjs()
    c, p = editor(pw, base, events=empty_event())
    c.ctx.route('**/xlsx.full.min.js', lambda r: r.fulfill(body=lib, content_type='text/javascript'))
    open_import(p); upload(p, 'guests.docx', data, DOCX)
    return c, p

@test
def word_list_with_headings(pw, base):
    body = P("Bride's family", 'Heading1') + P('Nino Beridze') + P('• Ana Beridze') + P('') + \
           P('სიძის მეგობრები', 'Heading2') + P('1. ლევან ლომიძე')
    c, p = import_docx(pw, base, docx(body))
    assert '3 guests in the file' in p.inner_text('.imstats'), p.inner_text('#xprev')
    p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
    G = {g['name']: g for g in S(p)['guests'].values()}
    assert G['Ana Beridze']['group'] == "Bride's family" and G['Nino Beridze']['group'] == "Bride's family"
    assert G['ლევან ლომიძე']['group'] == 'სიძის მეგობრები'                # bullets and numbers are dropped
    assert not c.errors, c.errors
    c.close()

@test
def word_table_with_columns(pw, base):
    row = lambda *cells: '<w:tr>' + ''.join(f'<w:tc>{P(x)}</w:tc>' for x in cells) + '</w:tr>'
    body = P('Our guests') + '<w:tbl>' + row('Name', 'Side', 'Meal') + row('Nino Beridze', "Bride's side", 'Fish') + \
           row('Giorgi Kapanadze', "Groom's side", 'Meat') + '</w:tbl>'
    c, p = import_docx(pw, base, docx(body))
    assert [p.eval_on_selector(f'[data-imcol="{i}"]', 'e=>e.value') for i in range(3)] == ['name', 'side', 'meal']
    p.click('#xgo'); p.wait_for_selector('#modalroot .modal', state='detached')
    G = {g['name']: g for g in S(p)['guests'].values()}
    assert (G['Nino Beridze']['side'], G['Nino Beridze']['meal']) == ('bride', 'fish') and 'Our guests' not in G
    c.close()

@test
def a_broken_word_file_says_so(pw, base):
    c, p = import_docx(pw, base, b'not a zip at all')
    assert "Couldn't read this file" in p.inner_text('#xinfo')
    c.close()
