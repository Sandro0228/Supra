"""Prepares the layers of the animated invitation's scene (X2, docs/ART.md "The animated invitation").

    python3 tools/intro_art.py <scene>          for example: python3 tools/intro_art.py dawn

Reads new-art/intro/<scene>/<layer>.png (or .jpg/.webp; new-art/ is not committed), crops each to 3 : 4 around the
middle, cuts out its flat green (#00FF00) or magenta (#FF00FF) background with soft edges (the sky has none), and
saves art/intro/<scene>/<layer>.webp (1536 x 2048) and <layer>-sm.webp (960 x 1280) with transparency. Then it checks
that the names' area is open sky, adds up the sizes, and writes new-art/intro/<scene>/check.png (every layer stacked,
the names' area and the phones' crop outlined in red). Needs Pillow and numpy.
"""
import glob, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# back to front; the clouds go on top and part first
LAYERS = ['sky', 'mountains', 'hills', 'table', 'vines', 'cloud-left', 'cloud-right']
BIG, SMALL = (1536, 2048), (960, 1280)
# where the page writes the names and the date (keep in step with the animation's CSS), as fractions of the picture
NAMES = (0.12, 0.24, 0.88, 0.46)
PHONE = (0.125, 0.0, 0.875, 1.0)  # the part a tall phone shows
KEYS = {'green': (0, 255, 0), 'magenta': (255, 0, 255)}
NOTE, LIMIT = 0.02, 0.05  # cover of the names' area by the layers in front of the sky
BUDGET = {'': 1000, '-sm': 450}  # KB for a whole set


def crop_3x4(im):
    w, h = im.size
    if h / w > 4 / 3:  # too tall
        nh = round(w * 4 / 3)
        top = (h - nh) // 2
        return im.crop((0, top, w, top + nh))
    nw = round(h * 3 / 4)
    left = (w - nw) // 2
    return im.crop((left, 0, left + nw, h))


def find_key(a):
    """The background's colour, read from the picture's border: (name, measured RGB) or (None, None)."""
    border = np.concatenate([a[:8].reshape(-1, 3), a[-8:].reshape(-1, 3), a[:, :8].reshape(-1, 3), a[:, -8:].reshape(-1, 3)])
    best = None
    for name, k in KEYS.items():
        near = border[np.linalg.norm(border - np.array(k), axis=1) < 120]
        if len(near) > 0.25 * len(border) and (best is None or len(near) > best[2]):
            best = (name, np.median(near, axis=0), len(near))
    return (best[0], best[1]) if best else (None, None)


def wide_max(v, r):
    """The largest value within r pixels (a square), row by row then column by column."""
    from numpy.lib.stride_tricks import sliding_window_view as win
    p = np.pad(v, ((0, 0), (r, r)), mode='edge')
    v = win(p, 2 * r + 1, axis=1).max(axis=-1)
    p = np.pad(v, ((r, r), (0, 0)), mode='edge')
    return win(p, 2 * r + 1, axis=0).max(axis=-1)


def soft(v, r):
    """A blur of about r pixels in floating point: three box blurs in a row (close to a Gaussian)."""
    k = max(1, int(r * 0.9))
    for _ in range(3):
        for ax in (0, 1):
            c = np.cumsum(np.pad(v, [(k + 1, k) if i == ax else (0, 0) for i in range(2)], mode='edge'), axis=ax)
            hi = np.take(c, range(2 * k + 1, c.shape[ax]), axis=ax)
            lo = np.take(c, range(0, c.shape[ax] - 2 * k - 1), axis=ax)
            v = (hi - lo) / (2 * k + 1)
    return v


def cut(a, key):
    """A soft matte. The painting's own colour at each edge pixel comes from the solid painting just inside it (an
    average of the nearby solid pixels); the edge pixel's transparency is how far it lies from the background colour
    towards that colour (pixel = alpha * own + (1 - alpha) * key). So soft watercolour edges stay soft and no green
    or magenta rim is left."""
    d = np.linalg.norm(a - key, axis=2)
    # the core: pixels as far from the background as anything around them (inside a soft watercolour edge, which can
    # be a couple of dozen pixels wide, the pixels are still mixed with the background and nearer to it)
    dmax = wide_max(d, 20)
    core = Image.fromarray((((d > 110) & (d >= 0.93 * dmax)) * 255).astype(np.uint8), 'L').filter(ImageFilter.MinFilter(3))
    solid = np.asarray(core) > 127
    # small holes in it (light specks, pale washes inside a leaf) belong to the painting too, but not a notch in a
    # ragged edge or the rim around a pocket of background: nothing of the background's colour may be near
    closed = np.asarray(Image.fromarray(solid.astype(np.uint8) * 255, 'L').filter(ImageFilter.MaxFilter(9))
                        .filter(ImageFilter.MinFilter(9))) > 127
    hole = closed & ~solid & (d > 110) & (-wide_max(-d, 8) > 40)
    solid = solid | hole
    # the solid colour spread outwards: blur(colour * solid) / blur(solid), first close by, and for the wide soft
    # edges of watercolour clouds (a couple of dozen pixels) from further away
    m = solid.astype(np.float32)

    def spread(r):
        blur = lambda v: soft(v, r)
        w = blur(m)
        return np.dstack([blur(a[..., c] * m) for c in range(3)]) / np.maximum(w, 1e-4)[..., None], w

    near, wsum = spread(9)
    far, wfar = spread(30)
    use_far = (wsum < 0.02) & (wfar >= 0.002)
    near[use_far] = far[use_far]
    wsum = np.where(use_far, wfar + 0.02, wsum)
    fk = near - key
    alpha = np.clip(((a - key) * fk).sum(axis=2) / np.maximum((fk * fk).sum(axis=2), 1.0), 0, 1)
    # a real blend lies on the line from the background's colour to the painting's; a pixel far off it (a light berry
    # beside its dark outline, a pale part of a jug) is painting of another colour, so solid
    off = np.linalg.norm(a - (key + alpha[..., None] * fk), axis=2)
    solid = solid | ((off > 40) & (d > 110))
    lone = wsum < 0.02  # no solid painting nearby: by distance only
    alpha[lone] = np.clip((d[lone] - 70) / 80, 0, 1)
    alpha[d < 40] = 0
    alpha[solid] = 1  # inside the painting: never see-through, whatever its texture (dark ink lines, light washes)
    # where the pixel is (almost) the painting's own colour, keep it as it is, with its texture
    keep = solid | lone | (alpha > 0.97)
    own = np.where(keep[..., None], a, near)
    if key[1] > key[0]:  # green background: these layers have no green of their own (clouds, mountains)
        own[..., 1] = np.minimum(own[..., 1], (own[..., 0] + own[..., 2]) / 2 + 15)
    else:  # magenta: take the pink out of the rims (dark purple grapes and red pomegranates aren't pink: red or
        # blue stays near green there)
        rim = -wide_max(-d, 8) <= 40
        excess = np.minimum(own[..., 0], own[..., 2]) - own[..., 1] - 30
        fix = rim & (excess > 0)
        own[fix, 0] -= excess[fix]
        own[fix, 2] -= excess[fix]
    return np.dstack([np.clip(own, 0, 255), alpha * 255]).astype(np.uint8)


def box(frac, size):
    return tuple(round(v * s) for v, s in zip(frac, size * 2))


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    scene = sys.argv[1]
    src = os.path.join(ROOT, 'new-art', 'intro', scene)
    out = os.path.join(ROOT, 'art', 'intro', scene)
    files = {}
    for f in glob.glob(os.path.join(src, '*')):
        name, ext = os.path.splitext(os.path.basename(f))
        if ext.lower() in ('.png', '.jpg', '.jpeg', '.webp') and name in LAYERS:
            files[name] = f
    missing = [l for l in LAYERS if l not in files]
    if missing:
        sys.exit('Missing in %s: %s' % (os.path.relpath(src, ROOT), ', '.join(l + '.png' for l in missing)))
    os.makedirs(out, exist_ok=True)
    print('Scene %s:' % scene)
    bad, kb, layers = [], {'': 0, '-sm': 0}, {}
    for name in LAYERS:
        im = crop_3x4(Image.open(files[name]).convert('RGB'))
        if im.width < 1200:
            print('  %s: only %d px across; it will look soft on big phones. Ask for 2K or more.' % (name, im.width))
        im = im.resize(BIG, Image.LANCZOS)
        a = np.asarray(im).astype(np.float64)
        if name == 'sky':
            rgba = np.dstack([a, np.full(a.shape[:2], 255.0)]).astype(np.uint8)
            kname = None
        else:
            kname, key = find_key(a)
            if not kname:
                print('  %s: no flat green or magenta background found  <- ask Gemini for a flat #FF00FF or #00FF00 one' % name)
                bad.append(name)
                continue
            rgba = cut(a, key)
        layer = Image.fromarray(rgba, 'RGBA')
        layers[name] = layer
        gone = 1 - (rgba[..., 3] > 127).mean()
        sizes = []
        for suf, size in (('', BIG), ('-sm', SMALL)):
            dst = os.path.join(out, name + suf + '.webp')
            (layer if size == BIG else layer.resize(size, Image.LANCZOS)).save(dst, 'WEBP', quality=70, alpha_quality=70, method=6)
            k = os.path.getsize(dst) // 1024
            kb[suf] += k
            sizes.append('%d KB' % k)
        warn = ''
        if name != 'sky' and gone < 0.2:
            warn = '  <- almost nothing cut away: is the background one flat colour?'
            bad.append(name)
        print('  %-11s %s%s cut away %3.0f %%, %s%s' % (name, (kname + ' background, ') if kname else '', '' if kname else 'no background,',
                                                   gone * 100, ' + '.join(sizes), warn))
    if len(layers) < len(LAYERS):
        sys.exit('%d layer(s) need another try.' % len(bad))
    # the names' area: the layers in front of the sky (not the clouds, which part first) must leave it open
    x0, y0, x1, y1 = box(NAMES, BIG)
    front = np.zeros((y1 - y0, x1 - x0))
    for name in ('mountains', 'hills', 'table', 'vines'):
        al = np.asarray(layers[name])[y0:y1, x0:x1, 3] / 255.0
        front = 1 - (1 - front) * (1 - al)
    cover = (front > 0.5).mean()
    if cover > LIMIT:
        bad.append('names')
    print('  names\' area covered %.1f %%%s' % (cover * 100, '' if cover <= NOTE else '  (look at check.png: fine if only an edge)'
                                                if cover <= LIMIT else '  <- too much: the names would sit on the painting'))
    for suf, limit in BUDGET.items():
        print('  %s set: %d KB%s' % ('big' if not suf else 'small', kb[suf], '' if kb[suf] <= limit else
                                      '  <- over %d KB: it would load slowly on mobile data' % limit))
    stack = Image.new('RGBA', BIG)
    for name in LAYERS:
        stack.alpha_composite(layers[name])
    check = stack.convert('RGB')
    d = ImageDraw.Draw(check)
    d.rectangle(box(NAMES, BIG), outline=(220, 0, 0), width=5)
    d.rectangle(box(PHONE, BIG), outline=(220, 0, 0), width=3)
    no_clouds = Image.new('RGBA', BIG)
    for name in LAYERS[:5]:
        no_clouds.alpha_composite(layers[name])
    both = Image.new('RGB', (BIG[0], BIG[1] // 2), 'white')
    both.paste(check.resize((BIG[0] // 2, BIG[1] // 2)), (0, 0))
    nc = no_clouds.convert('RGB')
    dn = ImageDraw.Draw(nc)
    dn.rectangle(box(NAMES, BIG), outline=(220, 0, 0), width=5)
    dn.rectangle(box(PHONE, BIG), outline=(220, 0, 0), width=3)
    both.paste(nc.resize((BIG[0] // 2, BIG[1] // 2)), (BIG[0] // 2, 0))
    dst = os.path.join(src, 'check.png')
    both.save(dst)
    print('Wrote %s: left with the clouds (the start), right without them (the end).' % os.path.relpath(dst, ROOT))
    if bad:
        sys.exit('Not ready: %s.' % ', '.join(bad))


if __name__ == '__main__':
    main()
