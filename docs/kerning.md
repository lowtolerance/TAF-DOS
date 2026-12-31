# D25 · Variable kerning over nonrepeating scenery

After [designer setup](designer.md#start-locally), run `npm run designer -- --drift`.
Check ANSI 16 first. Drift Watch draws a FreeDOS HUD over two different
pseudorandom backgrounds. Both use the text colors. Press Enter once to
change health from 081/100 to 019/100, ammo from 11 to 08 and inventory
from OIL to KEY. A second Enter exits.

## Bind a field

Choose proportional bitmap OCR. Start exactly at the first glyph and
include the full height and enough room for the widest expected reading.
Use hand-selected ink indices or a custom alphabet learned from clean
separated samples. For Drift Watch use indices 230,231.

| Field | X | Y | Width | Height | Glyph count |
| --- | ---: | ---: | ---: | ---: | ---: |
| Health | 35 | 157 | 86 | 14 | 7 |
| Ammo | 195 | 157 | 32 | 14 | 2 |
| Inventory | 273 | 160 | 41 | 7 | 3 |

For health, enter `-1,2` for kerning and 7 for glyph count. Clear the tile,
disable touching mode and leave overlap and word gap at zero. The demo
uses a 75% minimum match. Bind the field, review several screens and
export. Inventory uses a custom two-color alphabet. Keep the existing
binding unless you have trained that alphabet.

In an [adaptive binding](proportional.md), add `kerning: [-1,2], count: 7`.
Spacing can vary independently after each glyph from four columns of
overlap to eight columns of padding within the configured range. Zero
means touching. The count includes punctuation and must be 1–40.
Use this for fields such as zero-padded counters with a known length.
An incorrect count can truncate a reading or interpret scenery as text.

## What the reader can tell

The reader uses the current frame alone. No clean patch, prior frame,
network call or AI provider is needed. Optional 1.8 assistance stays in
profile creation. Older profiles retain their original behavior.

The reader checks required strokes, allowing the next letter to overwrite
the previous edge. It ranks complete strings by visible stroke pixels
explained, counting each pixel once. Different strings within one pixel
of each other are ambiguous. Missing strokes, ambiguity, search exhaustion
or a score below threshold hide the field. For each glyph the score starts
at 100 and loses up to 40 points in proportion to the transparent area
occupied by ink. Padding is excluded. The lowest rounded-down score wins
for the field. This measures interference, not probability.

Start at the default 95% and review actual captures before lowering the
threshold. Scenery that forms a plausible stroke can still produce a wrong
reading. Completely hidden glyphs, changing character counts and three
simultaneously overlapping masks are outside this mode's scope. Prefer
[exact background matching](layers.md) when a clean repeating tile exists.

## Checks

Run `node --test test/kerned.test.js` for changing backgrounds, both signs
of spacing, overwritten strokes, missing pixels, ambiguity and validation.
With FreeDOS provisioned, `node scripts/catalog-tiers.mjs` checks decoded
ANSI 16, ANSI 256, truecolor and Kitty output in memory and native HUDs at
80 and 40 columns. The browser suite rebinds health, exports and reopens
the package offline. Tests cover the supplied demo and synthetic cases.

For a count range, overlay colors or duplicate readings, see [D26](veil.md).
