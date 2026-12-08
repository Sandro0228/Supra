"""Makes the pricing page's pictures of the design packs (art/packs/preview/<design>-{en,ka}.webp) from the real
card designer, with a demo wedding. Usage: python3 tools/pack_previews.py   (needs Python Playwright with Chromium,
and Pillow). Re-run it after adding a pack or changing how a pack's card looks (js/packs.js, js/cards.js)."""
import copy, io, json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'tests', 'e2e'))
from harness import serve, seed_script, MOCK, CONFIG, PLAN
from playwright.sync_api import sync_playwright
from PIL import Image

W = 260  # px across; the page shows them about 120 px wide


def main():
    out = os.path.join(ROOT, 'art', 'packs', 'preview')
    os.makedirs(out, exist_ok=True)
    srv, base = serve()
    with sync_playwright() as pw:
        b = pw.chromium.launch()
        for lang in ('en', 'ka'):
            plan = copy.deepcopy(PLAN)
            plan['event']['card'] = {'lang': lang}
            if lang == 'ka':
                plan['event']['name'] = 'ნინო და გიორგი'
            ev = [dict(id='ev1', owner='u1', name=plan['event']['name'], slug='guestcode1', guest_page=False, data=plan,
                       public_data={}, lookup_mode='exact', lookup_pin_hash=None, show_tablemates=False, updated_at='seed',
                       share_status='draft', show_layout=True, plan='pro')]
            cx = b.new_context(viewport={'width': 1300, 'height': 1000}, device_scale_factor=2)
            cx.route('**/supabase.min.js', lambda r: r.fulfill(body=MOCK, content_type='text/javascript'))
            cx.route('**/config.js', lambda r: r.fulfill(body=CONFIG, content_type='text/javascript'))
            cx.add_init_script(seed_script(events=ev, extra="localStorage.setItem('supra.celebrated.ev1','1');localStorage.setItem('supra.lang','%s');" % lang))
            p = cx.new_page(); errs = []; p.on('pageerror', lambda e: errs.append(str(e)))
            p.goto(base + '/edit/ev1?panel=invites'); p.wait_for_selector('[data-card=open]')
            p.click('[data-card=open]'); p.wait_for_selector('.cardprev svg')
            designs = p.evaluate("import('/js/packs.js').then(m => m.packDesigns())")
            for d in designs:
                p.click('[data-card-design=%s]' % d)
                p.wait_for_function("(window.__supraState().event.card || {}).design === '%s'" % d)
                p.evaluate("document.fonts.ready"); p.wait_for_timeout(400)
                im = Image.open(io.BytesIO(p.locator('.cardprev svg').screenshot())).convert('RGB')
                dst = os.path.join(out, '%s-%s.webp' % (d, lang))
                im.resize((W, round(W * 592 / 420)), Image.LANCZOS).save(dst, 'WEBP', quality=84, method=6)
                print('  %s  %d KB' % (os.path.relpath(dst, ROOT), os.path.getsize(dst) // 1024))
            assert not errs, errs
            cx.close()
        b.close()
    srv.shutdown()


if __name__ == '__main__':
    main()
