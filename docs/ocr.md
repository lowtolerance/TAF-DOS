# D21 · Reading bitmap text in DOS graphics

A DOS game can draw a counter entirely in pixels. D21 turns a reviewed
row of those pixels into an ordinary [native HUD](hud.md) field. The
designer finds supported labels, or you can teach it a fixed-width font.
The game only needs its saved profile and the current indexed VGA frame.

## Try Coast Watch

Complete [designer setup](designer.md#start-locally), then run

```sh
npm run designer -- --ocr
```

Open the printed loopback address and choose **Detect fields**. Check the
ANSI 16 strip first, then compare ANSI 256, truecolor and Kitty. Switch
between Enhanced and Original. **Send key & capture** with `enter` advances
the exhibit. A second Enter exits. Give the screen time to finish drawing
and use **Capture** again if necessary.

| Native field | First panel | Second panel |
| --- | --- | --- |
| HP | 085/100 | 020/100 |
| AMMO | 12 | 09 |
| PACK | ROPE | LAMP |

The exhibit is a FreeDOS COM program using 320×200 mode 13h. It copies a
landscape and two raster panels into VGA memory. The artwork and digits
use palette indices. The HUD reads no DOS text cells, game variables or
keyboard history. The automated playback uses a panel marker to time the
key presses. OCR rules read the visible letter and number cells.

## Bind a field manually

1. Select the scene and choose the HUD role. For the first Coast Watch
   health value enter X 40, Y 157, W 84 and H 14. Select the value alone.
   Include the spacing at the right edge of every character.
2. Open **Bitmap OCR**. Set Ink to 230, Paper to 226 and the built-in
   cell size to 12×14. Choose **Bind OCR**. Check the value and its
   position in Preview. Binding the same origin replaces that field.
3. For an unfamiliar two-color font, enter the exact sample including
   spaces and leading zeroes, then choose **Learn sample**. For example,
   typing `085/100` on that first panel teaches five unique glyphs.
   The cell width is the selection width divided by the label count.
   The full selection height is the cell height. The scale dropdown is
   for the built-in alphabet only.
4. Collect more labeled samples with the same geometry and indices before
   binding. For example, after Enter, teach `020/100` to add the missing
   2. New samples extend the temporary alphabet. **Reset font** or a
   change of ink, paper or scale clears that alphabet. A conflicting mask
   is rejected. A mistaken but consistent transcription still needs human
   review.
5. Choose **Bind OCR** again to save the current alphabet in a field.
   Earlier bindings keep their own copies. Export the JSON or choose
   **Build package**, then [review the catalog update](catalog.md). Only
   bound rules persist. A new **Detect fields** pass replaces HUD rules,
   so perform automatic detection before adding manual fields.

Select the full fixed-width space the program reserves for a counter.
Manual rules trust the selected boundaries. Check the largest possible
value, blank cells, popups, different resolutions and unexpected states.
A captured custom alphabet can contain distinctive font shapes. Use only
assets you are entitled to package. No screenshots are stored in the OCR
rules.

## Optional TAF 1.8 assistance

```sh
npm run designer -- --ocr --taf18 ../taf18 --model YOUR_LOCAL_VISION_MODEL
```

Use **Review text · 1.8** to inspect the selected image and question.
With the 1.8 checkout alone, review stays offline. With a local Ollama
model, the send button authorizes one request. **Copy sample for review**
only fills the label input. Correct the text before learning, then bind
the result yourself. Avoid private screens. The editor rejects unknown
responses and stale confirmations. A model can misread similar glyphs
even when it supplies valid references.

Runtime code imports no model provider. It never sends frames for
recognition, retrains a font or substitutes a remembered value.

## Recognition contract

- **Automatic search** runs in the designer on indexed graphics up to
  1,048,576 pixels. It recognizes the included 6×7 alphabet at 1×, 2×
  and 3× integer scales. Supported labels are HP, ARM, AMMO, MP, FUEL,
  SCORE and PACK with a colon or space. A [multi-screen study](generate.md)
  can propose the same rules from a group's first frame.
- **Custom fonts** use one ink and one paper palette index, fixed cells
  up to 16×24 pixels and printable ASCII labels. Each field accepts
  1–40 cells. The scene limit remains eight HUD fields. The optional
  glyph table maps characters to row-major binary strings. Palette
  animation preserves a reading if the indices stay the same.
- **Runtime** checks scene anchors, geometry, any detected label and the
  recorded glyphs. Automatic fields also check for a trailing gap to
  reduce truncated readings. A changed prefix, unknown mask, malformed
  numeric value or unmatched scene suppresses the reading. Missing
  fields are recomputed on the next frame. Existing text and bar
  bindings use the D20 paths unchanged.
- **Limits** include proportional fonts, anti-aliasing, transparent text
  over moving artwork, differently colored outlines, overlapping sprites
  and truecolor-only raster sources. Use the original display or a
  different profile when these conditions apply. Exact matching does
  not guarantee a correct reading if corruption forms another known glyph.

Example scene HUD entry for Coast Watch, with length in characters and
coordinates in source pixels

```json
{
  "role": "health", "x": 40, "y": 157, "length": 7,
  "font": {"w": 6, "h": 7, "ink": 230, "paper": 226, "scale": 2},
  "prefix": "HP:"
}
```

## D21 verification

| Host | Standalone suite | Browser workflow | Memory transports |
| --- | --- | --- | --- |
| Linux x64, Node 24.24.0 | 233 passed | Chromium passed | All four passed |
| Windows 11 x64, Node 26.15.1 | 228 passed, 5 skipped | Chrome passed | All four passed |

Use the [designer test commands](designer.md#d18-verification). The five
Windows skips require x86 GNU binutils and passed on Linux. Both hosts
generated a profile from two FreeDOS frames, installed it in a temporary
catalog, replayed the exhibit and checked native values through ANSI 16,
ANSI 256, truecolor and Kitty. The catalog test decoded 631,200 Kitty
pixels per host across all exhibits. The designer tests covered labeled
training, export and a fresh launch without configuring TAF 1.8. Unit
tests covered a custom alphabet, new character combinations, damage,
invalid regions, duplicate masks and all three built-in scales.

The optional A9 tests used a synthetic provider. No live model accuracy,
third-party game coverage, physical terminals or internet latency was
evaluated.

For variable widths or multicolor text, see [D22](proportional.md).
