# D26 · Variable-length HUDs and obscured glyphs

After [designer setup](designer.md#start-locally), run `npm run designer -- --veil`.
Start with ANSI 16. Veil Watch draws a horizontal bar across health and
covers the first ammo digit completely. A second instrument displays the
same ammo reading on the left. Press Enter once to change all three values.
A second Enter exits.

| Field | First | Second | Crop x,y,w,h | Count | Duplicate x,y |
| --- | --- | --- | --- | --- | --- |
| Health | 100/100 | 9/100 | 35,157,86,14 | 5,7 | |
| Ammo | 7 | 24 | 195,157,32,14 | 1,3 | 135,157 |
| Inventory | OIL | ROPE | 273,160,41,7 | 2,5 | |

## Configure the designer

Use proportional OCR and enter ink indices 230,231. Set kerning to 0,2
and enter a minimum and maximum glyph count separated by a comma. Count
punctuation too. Keep touching mode off, the tile blank and word gap and
overlap at zero. Set overlay indices to 205. The demo uses an 85% minimum.
Only ammo needs duplicate coordinates. The inventory uses a custom alphabet.
Bind health and compare the two screens before exporting.

The [D25 settings](kerning.md) now accept an inclusive count range such as
`count: [5,7]`. A single number retains the fixed-count behavior. Use a
left-aligned crop wide enough for the longest value. For a range, every
column after the chosen value must be clear of selected ink and unresolved
overlay colors. This prevents a covered or extra digit from being silently
dropped. On busy backgrounds, choose ink colors that stay out of the
trailing margin. Ranges are limited to 1–40 characters.

## Occlusion and confidence

Use `covers: [205]` for a known overlay. Select up to eight distinct palette
indices separate from the inks. An ordinary missing stroke still fails.
Covered pixels contribute no evidence and lower confidence when they hide
strokes. Each matched segment must retain a visible stroke of its own and
at least as many visible as hidden stroke pixels. Ties, insufficient evidence
and search exhaustion suppress the field.

For a fully obscured character, `copy: [135,157]` points to the top left of
an identical field in the current frame. Both rectangles must be in bounds,
disjoint and aligned to the same font, spacing and size. The reader checks
visible ink masks for agreement before using the duplicate to fill covered
pixels. It will reject a conflicting copy. A completely hidden glyph with
no visible evidence in either location cannot be recovered reliably.

No previous reading is reused. Optional 1.8 assistance stays in profile
creation. Gameplay requires only the saved profile and current frame.
Incorrect colors, a wrong alphabet or scenery resembling text can still
cause false readings. Verify representative captures before enabling a HUD.

## Verification

Run `node --test test/veil.test.js` for changing lengths, ambiguity, conflicting
copies and trailing coverage. With FreeDOS provisioned, `node scripts/catalog-tiers.mjs`
checks 80- and 40-column HUDs and decoded ANSI 16, ANSI 256, truecolor and
Kitty output in memory. The browser suite rebinds health, exports the package
and reopens it offline. These checks use the demo and synthetic cases.

For brief moving obstructions, see [D27 multi-frame recognition](temporal.md).
