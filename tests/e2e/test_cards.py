"""F2a invitation cards: the couple choose the language and words of an A6 card in the Invitations tab and see a
live preview with their names, the date, time and place, and one household's name."""
import copy
from harness import test
from test_invites import open_tab, event, plan, invite, last_save

SVG = '.cardprev svg'
def card_text(p):
    return p.evaluate("[...document.querySelectorAll('.cardprev svg text')].map(t => t.textContent).join(' | ')")

def open_cards(p):
    p.click('[data-card=open]'); p.wait_for_selector(SVG)

@test
def designer_opens_from_invitations_and_goes_back(pw, base):
    c, p = open_tab(pw, base)
    open_cards(p)
    assert p.evaluate("document.activeElement.dataset.card") == 'back'
    # A6 portrait
    assert p.evaluate(f"document.querySelector('{SVG}').getAttribute('viewBox')") == '0 0 420 592'
    txt = card_text(p)
    assert 'Nino & Giorgi' in txt and '12 June 2027' in txt, txt
    assert 'the Beridze family' in txt, 'a sample household when there are no invitations'
    # the fixture has no time or place yet: the panel says where to add them
    assert p.is_visible('.notice [data-panel=event]')
    label = p.evaluate(f"document.querySelector('{SVG}').getAttribute('aria-label')")
    assert label.startswith('Card preview: ') and 'Nino & Giorgi' in label
    p.click('[data-card=back]'); p.wait_for_selector('#left .invstats')
    assert p.evaluate("document.activeElement.dataset.card") == 'open'
    assert not c.errors, c.errors
    c.close()

@test
def language_and_words_are_saved_in_the_plan_and_undo(pw, base):
    P = plan(); P['event'].update(time='18:00', venue='Restaurant Iveria, Tbilisi')
    c, p = open_tab(pw, base, invites=[invite()], ev=event(data=P))
    p.click('#tab-guests'); p.click('#tab-invites'); p.wait_for_selector('#left .invstats')  # invitations loaded
    open_cards(p)
    p.click('[data-card-lang=en]'); p.wait_for_timeout(150)
    txt = card_text(p)
    for s in ('Invitation for Beridze family', '18:00', 'Restaurant Iveria, Tbilisi', 'Together with their families'):
        assert s in txt, (s, txt)
    assert not p.is_visible('.notice [data-panel=event]')
    p.click('[data-card-text="1"]'); p.wait_for_timeout(150)
    assert 'With joy in our hearts' in card_text(p)
    assert p.get_attribute('[data-card-text="1"]', 'aria-checked') == 'true'
    saved = last_save(p, 'data')
    assert saved['data']['event']['card'] == {'lang': 'en', 'text': 1}, saved['data']['event'].get('card')
    p.click('[data-card-lang=ka]'); p.wait_for_timeout(150)
    txt = card_text(p)
    assert 'Nino და Giorgi' in txt and 'დიდი სიხარულით' in txt and '12 ივნისი, 2027' in txt, txt
    assert 'მოსაწვევი: Beridze family' in txt
    p.keyboard.press('Control+z'); p.wait_for_timeout(150)
    assert 'With joy in our hearts' in card_text(p), 'undo brings English back'
    assert not c.errors, c.errors
    c.close()

@test
def the_couples_own_names_come_first(pw, base):
    P = plan()
    P['guests']['hb'] = dict(id='hb', name='Mariam Beridze', host='bride', side='bride', group='', kid=False, meal='', allergies='', look={})
    P['guests']['hg'] = dict(id='hg', name='Luka Kapanadze', host='groom', side='groom', group='', kid=False, meal='', allergies='', look={})
    c, p = open_tab(pw, base, ev=event(data=P))
    open_cards(p)
    assert 'Mariam & Luka' in card_text(p)
    assert not c.errors, c.errors
    c.close()

@test
def georgian_planner_shows_a_georgian_card(pw, base):
    c, p = open_tab(pw, base)
    p.click('[data-lang=ka]'); p.wait_for_timeout(150)
    open_cards(p)
    assert 'ბარათის ენა' in p.inner_text('#left')
    txt = card_text(p)
    assert 'ოჯახებთან ერთად' in txt and 'ბერიძეების ოჯახი' in txt, txt
    # every wording choice is a named radio, 44 px tall
    assert p.evaluate("[...document.querySelectorAll('[data-card-text]')].every(b => b.getAttribute('role') === 'radio' && b.textContent.trim() && b.getBoundingClientRect().height >= 44)")
    c.close()

# F2b printing. Stand-ins for the CDN libraries: jsPDF records each page's format and images, QRCode records the
# links it was asked to draw (and draws a small canvas).
FAKE_PDF = """window.jspdf={jsPDF:function(o){window.__pdf={pages:[{format:o.format,images:[]}],unit:o.unit,props:null};
  this.addPage=(f,orient)=>{window.__pdf.pages.push({format:f,images:[]});return this};
  this.addImage=(url,type,x,y,w,h)=>{window.__pdf.pages[window.__pdf.pages.length-1].images.push({type,x,y,w,h,len:url.length});return this};
  this.setProperties=p=>{window.__pdf.props=p};this.output=()=>new Blob(['%PDF-fake'],{type:'application/pdf'})}};"""
FAKE_QR = """window.QRCode=function(el,o){window.__qr=(window.__qr||[]).concat(o.text);const c=document.createElement('canvas');
  c.width=o.width;c.height=o.height;c.getContext('2d').fillRect(0,0,8,8);el.appendChild(c)};window.QRCode.CorrectLevel={M:0};"""
CAPTURE = """window.__downloads=[];HTMLAnchorElement.prototype.click=function(){if(this.download)window.__downloads.push(this.download)};"""

def five_invites():
    names = ['Beridze family', 'Gelashvili family', 'Nino Kapanadze', 'Lasha & Teona', 'Colleagues']
    return [invite(id='i%d' % k, token='tok%d' % k, name=n, members=[]) for k, n in enumerate(names)] + \
           [invite(id='ix', token='tokOff', name='Turned off', members=[], revoked=True)]

def printer(pw, base, invites):
    P = plan(); P['event'].update(time='18:00', venue='Restaurant Iveria, Tbilisi')
    c, p = open_tab(pw, base, invites=invites, ev=event(data=P))
    for r, body in (('**/jspdf.umd.min.js', FAKE_PDF), ('**/qrcode.min.js', FAKE_QR)):
        c.ctx.route(r, lambda route, *_, b=body: route.fulfill(body=b, content_type='text/javascript'))
    p.evaluate(CAPTURE)
    open_cards(p)
    return c, p

@test
def four_cards_on_each_a4_sheet_with_their_own_codes(pw, base):
    c, p = printer(pw, base, five_invites())
    assert '5 cards' in p.inner_text('.cardprint'), p.inner_text('.cardprint')
    p.click('[data-card=pdf4]')
    p.wait_for_function("window.__downloads.length > 0", timeout=20000)
    assert p.evaluate("window.__downloads[0]").endswith('.pdf')
    pdf = p.evaluate("window.__pdf")
    assert pdf['unit'] == 'mm' and [pg['format'] for pg in pdf['pages']] == ['a4', 'a4'], pdf['pages']
    for pg in pdf['pages']:
        im = pg['images']
        assert len(im) == 1 and im[0]['type'] == 'JPEG' and (im[0]['w'], im[0]['h']) == (210, 297) and im[0]['len'] > 5000
    assert p.evaluate("window.__qr") == ['%s/r/tok%d' % (base, k) for k in range(5)]
    assert 'All 5 cards are in the PDF' in p.inner_text('#card-prog')
    assert not p.is_disabled('[data-card=pdf4]')
    assert not c.errors, c.errors
    c.close()

@test
def one_a6_card_per_page_and_one_picture(pw, base):
    c, p = printer(pw, base, five_invites()[:2])
    p.click('[data-card=pdf1]')
    p.wait_for_function("window.__downloads.length > 0", timeout=20000)
    pdf = p.evaluate("window.__pdf")
    assert [pg['format'] for pg in pdf['pages']] == ['a6', 'a6']
    assert all((pg['images'][0]['w'], pg['images'][0]['h']) == (105, 148) for pg in pdf['pages'])
    # a picture of the second household's card
    p.select_option('#card-hh', 'i1')
    p.click('[data-card=png]')
    p.wait_for_function("window.__downloads.length > 1", timeout=20000)
    name = p.evaluate("window.__downloads[1]")
    assert name.endswith('-gelashvili-family.png') or name.endswith('Gelashvili-family.png'), name
    assert p.evaluate("window.__qr").pop() == base + '/r/tok1'
    assert 'Gelashvili family' in p.inner_text('#card-prog')
    assert not c.errors, c.errors
    c.close()

@test
def without_invitations_it_says_to_make_them_first(pw, base):
    c, p = open_tab(pw, base)
    open_cards(p)
    assert 'Make the invitations first' in p.inner_text('.cardprint')
    assert p.locator('[data-card=pdf4]').count() == 0
    p.click('[data-lang=ka]'); p.wait_for_timeout(150)
    assert 'ჯერ მოსაწვევები შექმენი' in p.inner_text('.cardprint')
    c.close()
