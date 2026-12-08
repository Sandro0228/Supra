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

## The animated invitation (X2, Pro)

When a guest opens their invitation link, the scene plays once: soft clouds part, the painted landscape comes forward
in layers (each layer moves at its own speed, so it looks deep without real 3D), the couple's names are written into
the sky with the date under them, and then the invitation page appears. About four seconds, with a Skip button from
the start; a tap anywhere skips too. It plays once per guest and device; with "reduce motion" the guest sees the
finished picture still, with the names, and a button to open the invitation. If the pictures haven't loaded within
two and a half seconds, the page opens without it: the intro never holds up the invitation.

The names and the date are drawn by the page (in the invitation's language and font), never painted, so one scene
serves every wedding.

### Scene 1: "Dawn over the vineyard" (ცისკარი ვენახზე)

Watercolour, like the Saperavi pack. Back to front:

| Layer | File | Background in Gemini | What it is | Moves |
|---|---|---|---|---|
| 1 | `sky` | none (fills the picture) | the dawn sky, pale gold to rose, a few faint far clouds | least |
| 2 | `mountains` | green `#00FF00` | far snowy Caucasus peaks, hazy blue and lilac | a little |
| 3 | `hills` | magenta `#FF00FF` | rolling hills with rows of vines, a small old stone church with a conical dome | more |
| 4 | `table` | magenta | the near edge of a feast table: white cloth, a clay jug, a drinking horn, bread, pomegranates | much |
| 5 | `vines` | magenta | vine branches with leaves and dark grapes hanging in from the top corners and the sides | most |
| 6 | `cloud-left`, `cloud-right` | green | two thick, soft cloud banks that cover the screen at the start and part | they part |

Green-and-magenta rule: a layer gets the background colour that appears nowhere in it. Vines, hills and the table
have green leaves, so they go on magenta; clouds are white and rose and the mountains blue and lilac, so they go on
green (on magenta, the rose of the clouds would be cut out with it).

**The picture's shape.** Ask for **portrait 3 : 4** at the largest size offered (2K or 4K). Phones show the middle
three quarters of the width (taller screens), wide screens show the whole picture as a tall card in the middle with
the sky's colour on both sides. So: **nothing important in the outer eighth on the left and right**, and the **names'
area** (from 12 % to 88 % across, from 24 % to 46 % down) is **open sky**, with nothing in front of it but the
far edge of a cloud. Hills start at about 55 % down, the table takes the bottom fifth, the vines stay within the top
third and the outer fifth of each side.

### How to ask Gemini, step by step

Make the whole scene first as one painting (the **key picture**), then ask for each layer as an edit of that painting,
in the same chat, so every layer matches it exactly.

1. **The key picture.** New chat, then:

   > A delicate watercolour painting, portrait 3:4, of dawn over a Georgian vineyard, seen from just behind a feast
   > table. At the top, a wide, calm dawn sky from pale gold near the horizon to soft rose and light blue at the top,
   > with only a few faint thin clouds; the upper middle of the sky, from a quarter to almost half of the way down,
   > is completely open and calm, because words will be written there. Below it, far away, a line of snowy Caucasus
   > mountains in hazy blue and lilac. In front of them, rolling green and gold hills with neat rows of vines, and on
   > one hill a small old stone church with a conical dome. At the bottom, filling the lowest fifth, the near edge of a
   > long feast table with a white tablecloth: a round clay wine jug, a drinking horn, round bread, pomegranates and a
   > few grapes. Grapevine branches with large leaves and heavy bunches of dark Saperavi grapes hang in from the two
   > top corners and down the outer edges, no further than a third of the way down and never into the middle. Nothing
   > important in the outer eighth on the left and right. Fine ink lines, soft washes, warm light, cream paper showing
   > through, light and airy. No people, no text, no letters, no signature, no frame.

   Ask again until you like it; this picture decides the look of all the others.

2. **One layer at a time**, in the same chat, with the key picture. Send each of these as its own message:

   - **sky:** "Edit this picture: remove the mountains, the hills, the church, the table and the vines, and paint the
     dawn sky continuing down behind where they were, all the way to the bottom, in the same colours and style. Same
     size and shape. Only sky."
   - **mountains:** "Edit this picture: keep ONLY the far snowy mountains, exactly as painted, in the same place and
     size. Where the hills covered their lower part, paint the mountains' foot continuing down a little, in the same
     style. Replace everything else (sky, hills, table, vines) with flat pure green #00FF00, no texture, no shadow."
   - **hills:** "Edit this picture: keep ONLY the rolling hills with the vine rows and the little church, exactly as
     painted, same place and size. Where the table covered them, paint the hills continuing down to the bottom edge.
     Replace everything else (sky, mountains, table, vines) with flat pure magenta #FF00FF, no texture, no shadow."
   - **table:** "Edit this picture: keep ONLY the feast table with the white cloth and everything on it, exactly as
     painted, same place and size. Replace everything else with flat pure magenta #FF00FF, no texture, no shadow."
   - **vines:** "Edit this picture: keep ONLY the grapevine branches, leaves and grapes hanging from the top corners and
     the sides, exactly as painted, same place and size. Replace everything else with flat pure magenta #FF00FF, no
     texture, no shadow."
   - **cloud-left:** "In the same watercolour style and colours, paint one big, thick, soft cloud bank, white with rose
     and gold light on its edges, filling the left two thirds of a portrait 3:4 picture from top to bottom, its soft
     right edge billowing. Everything that is not cloud is flat pure green #00FF00, no texture, no shadow. No text."
   - **cloud-right:** the same, with "the right two thirds" and "its soft left edge".

   If a layer comes back with a textured or shaded background, ask: "Make the background one flat, pure colour
   #FF00FF (or #00FF00) everywhere, with sharp clean edges around the painting." If the layer moved or changed size:
   "Keep it exactly where it is in the original picture."

3. **Save** each one as `new-art/intro/dawn/<layer>.png` (`sky.png`, `mountains.png`, `hills.png`, `table.png`,
   `vines.png`, `cloud-left.png`, `cloud-right.png`) and the key picture as `new-art/intro/dawn/key.png`.

### Making the web files

`python3 tools/intro_art.py dawn` (needs Pillow) crops each layer to 3 : 4 the same way, cuts out the green or magenta
background (with soft edges and the colour's tint taken off the rims), and saves two sizes as WebP with transparency:
`art/intro/dawn/<layer>.webp` (1536 × 2048, for phones and big screens) and `<layer>-sm.webp` (960 × 1280, for slow
connections). It then says:

- how much of each layer it cut away (the sky should be 0 %; the others usually 40–95 %). A layer with almost nothing
  cut away still has its background: ask Gemini for a flatter one;
- how much the layers in front of the sky cover the names' area (the vines, the table, the hills and the mountains
  together; the clouds don't count, they part first): up to 2 % is fine, above 5 % fails;
- the size of each set: the big one should stay under about 1 MB and the small one under 450 KB in all, so the scene
  loads in a second or two on mobile data;
- and it writes `new-art/intro/dawn/check.png`: all layers stacked, on the left with the clouds (how it starts), on the
  right without them (how it ends; it should look like the key picture), with the names' area and the phones' crop
  outlined in red.

Then tell Claude the pictures are ready.

### The animation (for the next PRs)

Times from the moment the pictures are ready; every movement eases out.

| When | What |
|---|---|
| 0 – 0.3 s | the clouds cover the screen; behind them the scene waits, each layer a little larger (sky 104 %, mountains 108 %, hills 112 %, table 118 %, vines 122 %) and a little lower |
| 0.3 – 1.8 s | the clouds part, sliding out left and right and fading; the layers settle to 100 % at their own speeds (the near ones travel further), which is what looks deep |
| 1.6 – 3.0 s | the couple's names are written in, left to right (a soft-edged mask sweeping across the text), in the display font, in the invitation's language |
| 2.6 – 3.2 s | the date fades in under the names, with a thin gold line |
| 3.6 – 4.2 s | the scene lifts and fades away, and the invitation page is there |

Skip (a small button in the top corner, also Escape and a tap anywhere) goes straight to the last step. The scene is
shown only on household and person invitation links (not the find-my-seat page, which guests open at the venue),
only when the wedding has Pro (`features.animated`) and the couple haven't turned it off.
