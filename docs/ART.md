# Artwork outside the drawing set

## The feast painting on "Your events" (`art/feast.webp`)

Shown above the greeting on the signed-in home, framed with a gold hairline. The page hides the frame until the file
loads, so the home works without it.

**Gemini prompt**

> A wide painting in the naive style of the Georgian painter Niko Pirosmani: a Georgian wedding feast (supra) at night.
> Flat, frontal figures painted on black oilcloth, which shows through as the dark background. One long table runs
> across the whole picture, covered with a glowing white tablecloth. Behind it, in one row, sit about twelve guests in
> traditional and simple clothes. In the middle sit the bride, in a white dress and veil, and the groom, in a dark
> chokha. A tamada stands at the left, raising a drinking horn. On the table: clay wine jugs, bread, grapes,
> pomegranates, roast meat, herbs, a few candles. Colours: black ground, white cloth, deep wine red, ochre, earthy bottle
> green, touches of gold. Thin dark outlines and simple shapes, warm and joyful, slightly uneven like a real painting
> on oilcloth. No text, letters, signature or frame. Very wide format, about 3:1, with the couple in the centre third so
> the picture can be cropped on phones.

**Adding it**

1. Save the chosen image as `new-art/feast.png` (not committed).
2. Make the web version (2400 px wide, about 200–350 KB):
   `python3 -c "from PIL import Image; im=Image.open('new-art/feast.png').convert('RGB'); w=2400; im.resize((w, round(im.height*w/im.width)), Image.LANCZOS).save('art/feast.webp', 'WEBP', quality=80)"`
3. Commit `art/feast.webp`. Desktops show a 3:1 crop around the centre; phones a 16:9 crop shifted left (`object-position: 8%` in `index.html`) so the tamada and the couple both show.

Added 2026-12-02 (painting 3168×1344, web version 2400×1018, about 300 KB).

Pirosmani (1862–1918) is in the public domain; the prompt asks for a new picture in his manner, not a copy of a painting.

## Design packs: invitation cards from artwork (X1b)

The first pack, "Kartuli" (vine, ornament, pomegranate), is drawn in code (`packArt()` in `js/packs.js`). Later packs
can be paintings: each design is one picture of the whole card (paper and decoration), and Supra prints the words on
top. This section has the prompts for the second pack and the steps to add it.

### The card's layout

A6 portrait, 105 × 148 mm (1 : 1.41). The words fill most of the card, so the drawing only gets:

- the **four corners** (about a quarter of the width and a fifth of the height each),
- **thin strips along the edges** (about 7 % of the width on each side; at the top and bottom, beside the middle).

Everything else must be **plain paper**. `python3 tools/pack_art.py --guide` writes `new-art/packs/card-guide.png`:
grey = keep empty, white = room for the drawing. Attach it in Gemini together with the prompt ("use this layout: draw
only in the white areas").

### Pack 2: "Saperavi" (a proposal; the owner chooses the name and the designs)

Watercolour, wine country. Ask Gemini for **portrait 2 : 3** at the **largest size it offers (2K or 4K)**; the tool
crops it to the card. Every prompt starts with the same block:

> **Common block:** The flat front of a printed wedding invitation card, seen straight on, filling the whole image
> edge to edge: not a photo of a card, no table, no shadow, no perspective, no mock-up. Portrait 2:3. Soft cream
> watercolour paper with a faint, even texture. Delicate hand-painted watercolour with fine ink lines, light and airy,
> plenty of white space. Decoration ONLY in the four corners and in narrow strips along the outer edges; the whole
> centre of the card (about three quarters of its width and most of its height) is completely empty plain paper,
> because the names and the date will be printed there. Colours: deep Saperavi wine red, vine green, warm gold, soft
> ochre, on cream. No text, no letters, no numbers, no monogram, no people, no frame lines through the centre.

1. **Vineyard** (`saperavi/vineyard`, ვენახი):
   > [Common block] Grapevines trail in from the two top corners: twisting brown stems, a few large vine leaves in
   > green and gold, and heavy bunches of dark Saperavi grapes hanging down along the left and right edges no further
   > than a third of the card. In the two bottom corners, a few fallen vine leaves and a single small bunch of grapes.

2. **Rtveli** (`saperavi/rtveli`, რთველი, the grape harvest):
   > [Common block] The grape harvest in autumn colours: in the bottom left corner a small woven wicker basket full of
   > dark grapes, in the bottom right corner a round clay qvevri jug half hidden by vine leaves turning gold and amber.
   > In the two top corners, a few autumn vine leaves and tendrils curling inward along the top edge, stopping well
   > before the middle.

3. **Old Tbilisi** (`saperavi/balcony`, ძველი თბილისი):
   > [Common block] Carved wooden balcony lace of old Tbilisi houses, painted in soft white and wine red line-work:
   > delicate fretwork patterns hanging from the two top corners like a lace border along the top edge, with a small
   > vine climbing up from each bottom corner along the side edges. Light and lacy, never heavy.

If a picture draws into the middle, ask again with: "Keep the centre completely empty: the decoration must stay in
the corners and the outer edge only."

### Adding the pictures

1. Save each chosen picture as `new-art/packs/saperavi/<design>.png` (for example `vineyard.png`; `new-art/` is not
   committed).
2. Run `python3 tools/pack_art.py saperavi`. It crops each picture to the card's shape, makes it 1240 × 1748 px
   (300 dpi, WebP, typically a few hundred KB) in `art/packs/saperavi/<design>.webp`, and checks that the words' area is plain.
   That area is the worst case (the longest names reach its sides), so up to 4 % drawn passes: leaves touching its
   edges are fine (between 1 and 4 % it says so, and the card preview is the final check); above 4 % it fails. It writes `new-art/packs/saperavi/<design>-check.png` with that area outlined in red; open it
   if a picture fails.
3. Tell Claude the pictures are ready: the next PR adds the pack to `PACKS` in `js/packs.js` (picture-based designs,
   loaded only in the card designer and when printing), its names in en and ka, and tests.
4. Run `python3 tools/pack_previews.py` for the pricing page's small pictures of every pack's cards
   (`art/packs/preview/<design>-{en,ka}.webp`), and add the pack to that page's design packs section.

A6 at 300 dpi is 1240 × 1748 px. A 2K picture (about 1365 × 2048 at 2:3) is enough; a 1K one (about 832 × 1248) prints
softly, so the tool warns when a cropped picture is under 1,100 px across.
