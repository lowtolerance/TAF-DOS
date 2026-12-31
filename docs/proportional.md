# D22 · Reading proportional HUDs over moving scenery

After [designer setup](designer.md#start-locally), run `npm run designer -- --adaptive`.
Tide Watch draws two indexed VGA screens in FreeDOS. Start with the ANSI 16 preview.
Press Enter once and capture the second screen. Health changes from 081/100 to
019/100, ammo from 11 to 08 and inventory from OIL to MAP. A second Enter exits.

## Teach a font

1. Keep the first screen before advancing. On the second screen, enable
   proportional recognition and select the unchanged /100 at x=67, y=157,
   width 44, height 14. **Estimate inks** compares the same area across
   captures. Check the suggested palette indices against the text. For this
   example use 230,231. Enter indices manually if the lettering moves or
   the background stays still.
2. Select the whole health field at x=34, y=157, width 86, height 14.
   Choose health, type 019/100 and learn the sample. Keep this screen.
3. Generate a profile, show the first capture and select the same field.
   Learn 081/100. Bind OCR and review the scores on both screens before
   exporting. Teach additional digits before using a custom font for other
   values. Optional TAF 1.8 assistance is confined to profile creation.
   Runtime recognition works offline.

## Profile and scoring

A graphical HUD binding with `adaptive: {inks: [230,231], h: 14, threshold: 95, space: 0}`
uses a field length in pixels (1–640). The reader ignores all other indices.
The built-in alphabet accepts heights 7, 14, 21 and 28 and combines ink colors.
Custom `glyphs` map printable non-space ASCII characters to column-major
strings. Zero is background and 1–8 identify entries in the ordered ink list.
Each glyph spans 1–32 columns at a common height of 1–32 pixels.

Leave at least one clear column between letters. Set space to a minimum word
gap in pixels (1–64) or leave it at zero to ignore gaps. A field holds up to
40 glyphs. Touching letters and scenery that shares the ink indices can
break segmentation. A completely missing letter can still leave valid text.

For each equal-width candidate, the score is the percentage of foreground
pixels matching across the union of both masks, rounded down. Custom masks
also require matching ink classes. The weakest glyph sets field confidence.
This measures similarity, not statistical probability. The top match must
reach the threshold (75–100, default 95) and beat the runner-up by at least
four points. On failure the HUD drops the whole field for that frame and
the preview reports the reason. No prior value is reused.

## Verification

Run `node --test test/proportional.test.js` for damage, color, ambiguity and
validation cases. With the guest provisioned, `node scripts/catalog-tiers.mjs`
checks decoded ANSI 16, ANSI 256, truecolor and Kitty output at 40 and 80
columns in memory. The [browser checks](designer.md#d18-verification) cover
training, export and offline restart. These checks use the included demo
and do not qualify third-party games or physical terminals.

For touching letters or sparse scenery in the text colors, enable [D23 joined reading](joined.md).
