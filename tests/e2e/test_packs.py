"""X1a design packs: the Kartuli pack's card designs, locked until the wedding has the pack (018's features.packs, a
`design_pack` grant) or Pro; a locked one opens the plans panel with the pack's card."""
import json
from harness import Ctx, test
from test_plans import ev, editor
from test_plans_v2 import card_designer, ents, ent

PACK = ['vine', 'ornament', 'pomegranate']

def chosen(p):
    return p.evaluate("(window.__supraState().event.card || {}).design || 'classic'")

@test
def a_standard_wedding_sees_the_pack_with_its_price(pw, base):
    c, p = card_designer(pw, base, 'pass')
    assert p.locator('.carddesign.pack.locked').count() == 6
    assert p.get_attribute('[data-card-design=vine]', 'aria-label') == 'Vine, with the Kartuli pack'
    assert p.inner_text('[data-card-design=vine] .packtag') == 'Kartuli'
    assert p.locator('.packnote').all_inner_texts()[0].startswith('The Kartuli pack: 3 more designs, 19 ₾ for this wedding.')
    p.click('[data-card-design=vine]'); p.wait_for_selector('#modalroot .passcard')
    assert p.inner_text('#mtitle') == 'The Kartuli design pack'
    assert [p.get_attribute(x, 'data-plan') for x in ['#modalroot .passcard >> nth=%d' % i for i in range(2)]] == ['pack', 'pro']
    assert p.get_attribute('#modalroot .passcard.rec', 'data-pack') == 'kartuli'
    card = p.inner_text('#modalroot .passcard.rec')
    assert '19 ₾' in card and '3 card designs: Vine, Ornament, Pomegranate' in card, card
    p.keyboard.press('Escape'); p.wait_for_selector('#modalroot .passcard', state='detached')
    assert chosen(p) == 'classic', 'nothing changes without the pack'
    p.click('.packnote [data-getplan]'); p.wait_for_selector('#modalroot .passcard.rec[data-pack=kartuli]')
    assert not c.errors, c.errors
    c.close()

@test
def a_free_wedding_is_pointed_to_standard_first(pw, base):
    c, p = card_designer(pw, base, 'free')
    p.click('[data-card-design=ornament]'); p.wait_for_selector('#modalroot .passcard')
    plans = p.evaluate("[...document.querySelectorAll('#modalroot .passcard')].map(x => x.dataset.plan)")
    assert plans == ['standard', 'pack', 'pro'], plans
    assert p.get_attribute('#modalroot .passcard.rec', 'data-plan') == 'standard'
    assert 'once the wedding has Standard' in p.inner_text('#modalroot')
    c.close()

@test
def with_the_pack_its_designs_can_be_chosen(pw, base):
    c, p = card_designer(pw, base, 'pass', addons={'packs': ['kartuli']})
    assert p.locator('.carddesign.locked').count() == 3, 'only the other pack stays locked'
    assert p.locator('.packnote').all_inner_texts() == ['The Saperavi pack: 3 more designs, 19 ₾ for this wedding. See the pack']
    assert p.get_attribute('[data-card-design=vine]', 'aria-label') == 'Vine, from the Kartuli pack'
    for d in PACK:
        p.click('[data-card-design=%s]' % d)
        p.wait_for_function("(window.__supraState().event.card || {}).design === '%s'" % d)
        assert p.get_attribute('[data-card-design=%s]' % d, 'aria-checked') == 'true'
    # the picture behind the words changes with each design
    arts = []
    for d in PACK:
        p.click('[data-card-design=%s]' % d); p.wait_for_timeout(100)
        arts.append(p.inner_html('.cardprev svg'))
    assert len(set(arts)) == 3
    p.keyboard.press('Control+z')
    p.wait_for_function("(window.__supraState().event.card || {}).design === 'ornament'")
    assert not c.errors, c.errors
    c.close()

@test
def pro_has_every_pack_and_a_lost_pack_prints_classic(pw, base):
    c, p = card_designer(pw, base, 'pro')
    assert p.locator('.carddesign.locked').count() == 0 and p.locator('.packnote').count() == 0
    c.close()
    import copy
    from harness import PLAN
    d = copy.deepcopy(PLAN); d['event']['card'] = {'design': 'pomegranate'}
    c, p = card_designer(pw, base, 'pass', data=d)
    assert p.get_attribute('[data-card-design=classic]', 'aria-checked') == 'true'
    assert chosen(p) == 'pomegranate', 'the choice stays in the plan for when the pack comes'
    c.close()

@test
def the_account_page_names_the_pack(pw, base):
    rows = [ent('design_pack', item='kartuli')]
    c = Ctx(pw, base, events=ev(plan='pass'), extra=ents(rows)); p = c.goto('/account', '#ac-plans')
    assert 'design pack “Kartuli”' in p.inner_text('.aclist'), p.inner_text('.aclist')
    c.close()

@test
def the_pack_in_georgian(pw, base):
    c, p = editor(pw, base, ev(plan='pass'), extra="localStorage.setItem('supra.lang','ka');")
    p.click('#tab-invites'); p.click('[data-card=open]'); p.wait_for_selector('.cardprev svg')
    assert p.inner_text('[data-card-design=vine] span:not(.packtag)') == 'ვაზი'
    assert 'პაკეტი „ქართული“: კიდევ 3 დიზაინი, 19 ₾ ამ ქორწილისთვის.' in p.inner_text('.packnote >> nth=0')
    assert p.inner_text('[data-card-design=balcony] span:not(.packtag)') == 'ძველი თბილისი'
    p.click('[data-card-design=pomegranate]'); p.wait_for_selector('#modalroot .passcard')
    assert p.inner_text('#mtitle') == 'დიზაინის პაკეტი „ქართული“'
    c.close()

@test
def a_pack_design_prints(pw, base):
    from test_cards import printer, five_invites
    c, p = printer(pw, base, five_invites()[:1], card={'design': 'vine'}, addons={'packs': ['kartuli']})
    assert p.get_attribute('[data-card-design=vine]', 'aria-checked') == 'true'
    p.click('[data-card=pdf1]')
    p.wait_for_function("window.__downloads.length > 0", timeout=20000)
    im = p.evaluate("window.__pdf")['pages'][0]['images'][0]
    assert (im['w'], im['h']) == (105, 148) and im['len'] > 5000
    assert not c.errors, c.errors
    c.close()

SAPERAVI = ['vineyard', 'rtveli', 'balcony']

@test
def the_saperavi_pack_shows_its_pictures(pw, base):
    c, p = card_designer(pw, base, 'pass', addons={'packs': ['saperavi']})
    assert p.locator('.carddesign.pack.locked').count() == 3, 'Kartuli stays locked'
    for d in SAPERAVI:
        assert p.get_attribute('[data-card-design=%s]' % d, 'aria-label') == '%s, from the Saperavi pack' % \
            {'vineyard': 'Vineyard', 'rtveli': 'Rtveli', 'balcony': 'Old Tbilisi'}[d]
        # the picker's small card shows the picture from its file
        assert p.get_attribute('[data-card-design=%s] svg image' % d, 'href') == '/art/packs/saperavi/%s.webp' % d
    p.click('[data-card-design=rtveli]')
    p.wait_for_function("(window.__supraState().event.card || {}).design === 'rtveli'")
    assert p.get_attribute('.cardprev svg image', 'href') == '/art/packs/saperavi/rtveli.webp'
    assert 'Nino & Giorgi' in p.text_content('.cardprev svg'), 'the words are printed on top'
    # the files exist and are A6 at 300 dpi
    for d in SAPERAVI:
        size = p.evaluate("""async u => { const im = new Image(); im.src = u; await im.decode(); return [im.naturalWidth, im.naturalHeight]; }""",
                          '/art/packs/saperavi/%s.webp' % d)
        assert size == [1240, 1748], (d, size)
    assert not c.errors, c.errors
    c.close()

@test
def a_picture_design_prints_with_the_picture_inside(pw, base):
    from test_cards import printer, five_invites
    c, p = printer(pw, base, five_invites()[:1], card={'design': 'balcony'}, addons={'packs': ['saperavi']})
    p.evaluate("""() => { window.__svgs = []; const D = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      Object.defineProperty(HTMLImageElement.prototype, 'src', {set(v) { if (String(v).startsWith('data:image/svg')) window.__svgs.push(v.length); D.set.call(this, v); }, get() { return D.get.call(this); }}); }""")
    p.click('[data-card=pdf1]')
    p.wait_for_function("window.__downloads.length > 0", timeout=20000)
    assert max(p.evaluate("window.__svgs")) > 150000, 'the picture went into the card as data'
    im = p.evaluate("window.__pdf")['pages'][0]['images'][0]
    assert (im['w'], im['h']) == (105, 148) and im['len'] > 20000
    assert not c.errors, c.errors
    c.close()
