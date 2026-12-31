# D24 · Overlapping glyphs and dense tiled backgrounds

After [designer setup](designer.md#start-locally), run `npm run designer -- --storm`.
Start in ANSI 16. Storm Watch draws a two-tone FreeDOS HUD with one pixel
of horizontal overlap. More than half of its repeating background uses
the same palette indices as the text. Press Enter once to change the
pattern and the readings from 081/100, 11 and OIL to 019/100, 08 and KEY.
A second Enter exits.

## Bind a field

1. In bitmap OCR, select proportional text. Set the ink indices manually.
   Leave touching mode off and word gap at zero.
2. Crop from the first glyph's left edge. Include the full font height
   and enough room for the widest value. For health use x=35, y=157,
   width 86, height 14 and inks 230,231.
3. Set **Overlap** to the number of columns shared by every adjacent pair
   (1 in this demo). For an ordinary touching row on a dense tile, use 0.
4. Enter a clean background tile as x,y,width,height. Use `0,153,13,4`
   here. It must be outside the field and repeat in phase underneath it.
   Leave this blank for overlapping strokes on a background without ink colors.
5. Bind health, check several captures and export. Learn custom alphabets
   from clean separated samples before enabling these options. Custom masks
   preserve the individual colors. The built-in alphabet treats all listed
   indices as ink. Optional 1.8 assistance stays in profile creation.

## Reading and limits

The [adaptive settings](proportional.md) accept `overlap` from 0 to 4 and an
optional `tile` array with dimensions up to 64 × 64. The runtime samples
that tile anew on every frame. It reconstructs the expected background
at each pixel, tries the known glyph widths and checks the shared columns
after the next glyph draws. Later strokes cover earlier strokes. Transparent
pixels preserve the previous layer. The original guest pixels stay intact.

This mode requires an exact match. The minimum score slider cannot relax it.
A score of 100 means a unique matching composite among the eligible templates.
It cannot establish the actual text if the alphabet or background is wrong.
The reader hides the field on multiple matches, a mismatch or search exhaustion.
For example, overlapping MAP and MFP can produce identical pixels. Other HUD
fields update independently.

Use a constant overlap and no inter-letter padding. Each template must be at
least twice the overlap in width and show a changed stroke before its trailing
overlap. The reader limits a field to 40 characters and caps candidate and
pixel checks. Arbitrary nonrepeating scenery without a matching reference,
variable kerning and completely obscured letters remain unsupported.
Existing profiles keep their previous readers.

## Verification

Run `node --test test/layers.test.js` for overlap, ambiguity, tile alignment
and bounds. With FreeDOS provisioned, `node scripts/catalog-tiers.mjs`
checks decoded ANSI 16, ANSI 256, truecolor and Kitty output in memory with
80- and 40-column HUDs. The browser suite rebinds health, exports the package
and reopens it offline. These tests use the included demo and synthetic
fixtures. They do not qualify third-party games or physical terminals.

For fields of known character count on nonrepeating scenery, see [D25](kerning.md).
