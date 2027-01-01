# D37 · Inventory caption matching

In **Auto study**, select two or more distinct items and let each label
settle. The designer looks for one fixed-position ITEM: caption in the
built-in 6 × 7 font beside a D36 pack with an active border. Leave two
blank cells after the name. Review the proposed names and thumbnails.
Conflicts leave generic names. As before, confirm the weapon meaning only
when the highlight indicates an equipped weapon. Names are limited to
12 characters for packs. The live reader uses exact tiles without AI.

For a custom indexed font, open **Inventory captions** before finishing
Auto study. Paste the local calibration as JSON. Supply only caption for
a highlighted pack. Add icon for a vertical list with one picture per
caption. This example reads four rows at a 20-pixel pitch.

```json
{
  "icon": {"x":8,"y":20,"w":16,"h":16,"step":20,"count":4},
  "caption": {"x":32,"y":24,"length":16,
    "font":{"w":6,"h":7,"ink":15,"paper":0}}
}
```

Length counts cells including padding. Choose a box large enough for the
whole name. For another font, include a glyphs object inside font mapping
each printable character to a row-major binary mask, including space.
Optional caption.shadow is an index treated as paper. Use a consistent
palette. The designer removes leading articles and trailing weights like
[200g]. A vertical list accepts up to 16 icons with names of 2–32
characters. Only known artwork is shown at runtime. Items sharing the
same picture cannot be distinguished. Study all variants together so
conflicts can be detected. The calibration is separate from the exported
icon dictionary.

Text inventories with an Inventory: heading and two to sixteen distinct
letter shortcuts like "a - blade" need no calibration. The live HUD reads
the names each frame and checks for the literal (weapon) suffix. This
path uses text keys, not graphical item recognition.

## Real DOS capture replay

Use local copies of ivan.zip and lincrawl.zip from the
[FreeDOS 1.4 games archive](https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/repositories/1.4/games/).
The test used DOSBox 0.74 on Linux. Keep unscaled RGB BMP captures,
the font and generated data in a private folder outside the checkout.

1. In IVAN 0.50 start a character, advance through the introduction and
   press i. Capture the initial encrypted scroll as scroll.bmp. Close and
   reopen inventory, then save again.bmp. Copy GRAPHICS/FONT.PCX to the
   same folder. The calibration expects the 800 × 600 opening layout.
2. In Dungeon Crawl 4.0.0 beta 26 choose a human fighter and short sword.
   Save the inventory as sword.bmp, close it, use w then minus to unwield,
   and save the reopened inventory as unarmed.bmp. Use 640 × 400 text.
3. For calib.bmp use the same DOSBox font. Print ASCII 32 through 126
   starting at column zero on zero-based row 22, replacing dollar with a
   space. This supplies a known alphabet for lossless cell decoding.
4. With Pillow and the experimental TAF dependency installed, run

```sh
python3 scripts/prepare-inventory.py ../captures
node scripts/inventory-replay.mjs ../captures
node --test test/item-names.test.js
```

The preparer preserves IVAN colors as indexed pixels and extracts glyph
masks from the local font. It decodes Crawl cells with neutral presentation
colors. The replay generates a profile from the first screen in each pair
and checks the second without retraining. It runs ten panel checks per
tier at 40 columns. Kitty graphics are decoded for IVAN. Crawl uses native
text. These are in-memory replays on Windows and Linux. Live FreeDOS input,
physical displays and arbitrary game fonts remain separate checks.
