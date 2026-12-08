"""E2 the terms page (/terms): plain-language rules in both languages, prices in step with the plans, who runs Supra
from config.js, linked from every page footer and agreed to when an account is made."""
from harness import Ctx, test

@test
def terms_page_in_both_languages(pw, base):
    c = Ctx(pw, base, session=False); p = c.goto('/terms', '#h')
    assert p.title() == 'Terms · Supra' and p.inner_text('#h') == 'Terms of use'
    txt = p.inner_text('main')
    for s in ('one wedding per account', '40 guests', '79 ₾', '99 ₾', 'no subscription', '14 days', 'law of Georgia',
              'Nothing is deleted', 'Add-ons', '69 ₾', 'Photos from guests', '30 days after the wedding',
              'Design packs (19 ₾ each)', 'Pro includes them all'):
        assert s in txt, s
    assert 'a month' not in txt and 'event pass' not in txt.lower(), 'Plans v2: no monthly plan, no event pass'
    assert p.inner_text('#op') == '' and p.is_hidden('#ask'), 'no operator or email configured in tests'
    assert p.get_attribute('footer a[href="/privacy"]', 'href') == '/privacy'
    p.click('[data-lang=ka]')
    assert p.title() == 'პირობები · Supra' and p.evaluate('document.documentElement.lang') == 'ka'
    assert '79 ₾' in p.inner_text('main') and 'საქართველოს კანონმდებლობით' in p.inner_text('main')
    assert 'სტუმრების ფოტოები' in p.inner_text('main') and 'საშვ' not in p.inner_text('main')
    assert not c.errors, c.errors
    c.close()

@test
def who_runs_supra_comes_from_the_config(pw, base):
    c = Ctx(pw, base, session=False); p = c.goto('/terms', '#h')
    p.evaluate("Object.assign(window.SUPRA_CONFIG, {operator: 'Supra LLC, Tbilisi, Georgia', supportEmail: 'hi@example.com'})")
    p.click('[data-lang=ka]'); p.click('[data-lang=en]')             # draws the page again
    assert p.inner_text('#op') == 'It is run by Supra LLC, Tbilisi, Georgia.'
    assert p.is_visible('#ask') and 'hi@example.com' in p.inner_text('#ask')
    c.close()

@test
def every_page_links_the_terms(pw, base):
    for path, wait, sess in (('/', '.landing', False), ('/pricing', 'h1', False), ('/privacy', '#h', False)):
        c = Ctx(pw, base, session=sess); p = c.goto(path, wait)
        assert p.locator('footer a[href="/terms"]').count() == 1, path
        c.close()

@test
def making_an_account_mentions_the_terms(pw, base):
    c = Ctx(pw, base, session=False); p = c.goto('/', '.landing')
    p.click('[data-start=signup]'); p.wait_for_selector('#sform')
    agree = p.locator('#sform .agree')
    assert agree.inner_text() == 'By creating an account you agree to the terms of use and the privacy page.'
    assert agree.locator('a[href="/terms"]').count() == 1 and agree.locator('a[href="/privacy"]').count() == 1
    p.click('[data-mode=signin]'); assert p.locator('#sform .agree').count() == 0, 'not when signing in'
    c.close()
