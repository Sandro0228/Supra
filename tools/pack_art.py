"""Prepares the artwork of a design pack's invitation card (X1b, docs/ART.md "Design packs").

    python3 tools/pack_art.py <pack> [<design> ...]
    python3 tools/pack_art.py --guide          (writes new-art/packs/card-guide.png, a layout guide to attach in Gemini)

Reads new-art/packs/<pack>/<design>.png (or .jpg/.webp; new-art/ is not committed), crops it to the card's shape
(A6, 105 x 148 mm) around the middle, makes it 1240 x 1748 px (300 dpi) and saves art/packs/<pack>/<design>.webp.
It also checks that the part of the card where the words go is plain paper: it writes
new-art/packs/<pack>/<design>-check.png with that part outlined in red and says how much of it has drawing on it.
Without <design>, every image in new-art/packs/<pack>/ is done. Needs Pillow.
"""
import glob, os, sys
from PIL import Image, ImageDraw, ImageFilter, ImageStat

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
W, H = 1240, 1748  # A6 at 300 dpi
# Where the words go (js/cards.js cardLayout, 420 x 592 units): every line between y 100 and 440 can be up to 360 units
# wide; above and below, only the middle (the household's name, the QR code and "scan the code") is used. Corners and
# the edge strips are free for the drawing. As fractions of the card: (left, top, right, bottom).
CLEAR = [(30 / 420, 100 / 592, 390 / 420, 440 / 592), (110 / 420, 60 / 592, 310 / 420, 565 / 592)]
# The clear part is the worst case (the longest names reach its sides), so leaves and grapes touching its edges are
# fine: up to NOTE nothing is said, up to LIMIT a note asks to look at the preview, above LIMIT the picture fails.
NOTE, LIMIT = 0.01, 0.04


def crop_a6(im):
    want = 148 / 105
    w, h = im.size
    if h / w > want:  # too tall: trim top and bottom equally
        nh = round(w * want)
        top = (h - nh) // 2
        return im.crop((0, top, w, top + nh))
    nw = round(h / want)  # too wide: trim the sides
    left = (w - nw) // 2
    return im.crop((left, 0, left + nw, h))


def boxes():
    return [tuple(round(v * s) for v, s in zip(b, (W, H, W, H))) for b in CLEAR]


def ink_share(im):
    """The share of the clear part whose colour is far from the paper's (the median colour there)."""
    g = im.convert('L').filter(ImageFilter.GaussianBlur(1.5))
    total = ink = 0
    for b in boxes():
        part = g.crop(b)
        paper = ImageStat.Stat(part).median[0]
        hist = part.histogram()
        n = sum(hist)
        far = sum(c for v, c in enumerate(hist) if abs(v - paper) > 28)
        total += n
        ink += far
    return ink / total


def one(pack, src):
    design = os.path.splitext(os.path.basename(src))[0]
    im = Image.open(src).convert('RGB')
    card = crop_a6(im)
    if card.width < 1100:
        print('  %s: only %d px across after cropping; it will print softly. Ask for a bigger picture (2K or more).'
              % (design, card.width))
    card = card.resize((W, H), Image.LANCZOS)
    out = os.path.join(ROOT, 'art', 'packs', pack)
    os.makedirs(out, exist_ok=True)
    dst = os.path.join(out, design + '.webp')
    card.save(dst, 'WEBP', quality=82, method=6)
    share = ink_share(card)
    check = card.copy()
    d = ImageDraw.Draw(check)
    for b in boxes():
        d.rectangle(b, outline=(220, 0, 0), width=4)
    check.save(os.path.join(os.path.dirname(src), design + '-check.png'))
    ok = share <= LIMIT
    say = ('' if share <= NOTE else '  (touches the edges of the words area: fine, look at the card preview)' if ok
           else '  <- too much: the words would sit on the drawing')
    print('  %s: %s, %d KB; words area %.1f %% drawn%s' % (design, os.path.relpath(dst, ROOT), os.path.getsize(dst) // 1024,
                                                        share * 100, say))
    return ok


def guide():
    """A picture of the card's shape: the part kept for the words in grey, the places for drawing white."""
    im = Image.new('RGB', (W, H), (255, 255, 255))
    d = ImageDraw.Draw(im)
    for b in boxes():
        d.rectangle(b, fill=(200, 200, 200))
    d.rectangle((0, 0, W - 1, H - 1), outline=(0, 0, 0), width=3)
    dst = os.path.join(ROOT, 'new-art', 'packs', 'card-guide.png')
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    im.save(dst)
    print('Wrote %s: grey = keep empty, white = room for the drawing.' % os.path.relpath(dst, ROOT))


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    if sys.argv[1] == '--guide':
        return guide()
    pack, names = sys.argv[1], sys.argv[2:]
    srcdir = os.path.join(ROOT, 'new-art', 'packs', pack)
    files = sorted(f for f in glob.glob(os.path.join(srcdir, '*')) if os.path.splitext(f)[1].lower() in ('.png', '.jpg', '.jpeg', '.webp')
                   and not f.endswith('-check.png'))
    if names:
        files = [f for f in files if os.path.splitext(os.path.basename(f))[0] in names]
    if not files:
        sys.exit('No pictures in %s' % os.path.relpath(srcdir, ROOT))
    print('Pack %s:' % pack)
    bad = [f for f in files if not one(pack, f)]
    if bad:
        sys.exit('%d picture(s) draw where the words go: open the -check.png files and ask Gemini again.' % len(bad))


if __name__ == '__main__':
    main()
