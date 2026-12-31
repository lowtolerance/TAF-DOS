# D23 · Touching glyphs and shared ink colors

After [designer setup](designer.md#start-locally), run `npm run designer -- --joined`.
Surf Watch draws a FreeDOS VGA panel with no gap between glyphs. Scenery
moves through the lettering using the same two palette indices. Check ANSI
16 first. Press Enter once to change health from 081/100 to 019/100, ammo
from 11 to 08 and inventory from OIL to MAP. A second Enter exits.

## Bind a field

In the bitmap controls select proportional text and **Touching glyphs /
shared ink colors**. Enter the ink indices manually when scenery uses the
same colors. The D22 estimator excludes moving colors. To rebind health,
select x=34, y=157, width 86, height 14 and enter 230,231. Use the built-in
alphabet, select health and bind OCR. Check both screens before exporting.

For custom fonts, first learn clean separated samples or crop one glyph at
a time with a consistent height and ink order. Then select the full field
and bind it with the option enabled. Training still needs clear boundaries.
The setting adds `joined: true` inside the field's [adaptive settings](proportional.md).
Existing profiles keep their original reader. Optional 1.8 assistance stays
in profile creation. Gameplay uses only the profile and current frame.

## How to interpret the result

The reader tries template widths across the entire row and retains the two
best distinct suffixes at each column. Every stroke must be present, with
matching color classes for custom fonts. Each glyph costs 100 times the
ratio of extra ink to required ink. A skipped single speck costs four points
and is allowed only for heights of at least four pixels. Blank columns cost
nothing. Competing readings within less than four cost points hide the field.

At least 75% of selected ink must be explained both per glyph and across the
row. Confidence is the lowest glyph score, rounded down, using
`100 × required / (required + extra / 4)`. The default minimum is 95.
Margin specks affect ranking and coverage but are outside the glyph score.
These are template comparisons, not probabilities.

Use a tight crop. Dense textures, overlapping strokes and scenery that
forms a different valid character can still defeat recognition. Test
multiple values and scenes before deploying a profile.

## Checks

Run `node --test test/joined.test.js` for competing splits, sparse and dense
noise, missing strokes and both panels. With FreeDOS provisioned,
`node scripts/catalog-tiers.mjs` exercises native HUDs at 80 and 40 columns
and decoded ANSI 16, ANSI 256, truecolor and Kitty output in memory.
The designer browser suite checks rebinding and the next screen.

For overlapping strokes or a dense repeating background, see [D24](layers.md).
