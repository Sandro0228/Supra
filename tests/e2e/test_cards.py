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
