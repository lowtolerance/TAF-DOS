# D39 · Learn inventory letters from gameplay

When the game draws its own text, teach the profile designer a few words
from an introduction, menu or inventory. This is supervised learning by
example. You supply the spelling. The designer learns the letter shapes,
their individual widths and the spaces between them directly from indexed
pixels. It can then read combinations you never typed.

## In the designer

1. Open a trusted VGA package. Capture a screen with the lettering you
   want. Select one complete horizontal text sample up to 640 pixels
   wide and 3–24 pixels high. Include ascenders and descenders.
2. Open **Bitmap OCR** and **Inventory font from screen**. Type the
   exact selection in the glyph labels field. Use up to 40 printable
   ASCII characters, with single spaces between words. On a two-color
   sample the less common color is assumed to be ink. Specify the ink
   index for shaded text, dense strokes or a different foreground.
3. Click **Learn inventory letters**. Add more samples at the same height
   and baseline. Include a sample in each text color used by the game
   (up to four). For a manual word gap, use the minimum number of blank
   columns between words. A sample with multiple words helps infer it.
4. Clear old study captures. The letter samples survive Clear. Leave the
   D37 calibration grid blank, open the inventory and run **Auto study**.
   Check the thumbnails, labels and ANSI 16 preview before exporting.
   Use **Reset inventory letters** to change typefaces.

Training stays in this designer session. Resetting or opening a new session
clears it. No external font or provider is needed. Optional 1.8 transcription
still requires review in the designer. Play uses only the reviewed tile
dictionary. The learner does not export the training samples or alphabet.

## What to check

- Letters need a clear column between them. Joined strokes, animated
  labels and separately colored parts of a single glyph are unsupported
  by this path. Select one consistent ink for a shadowed typeface.
- Unrecognized shapes suppress the affected caption. Conflicting labels
  reject the new sample without overwriting prior work. A partial list can
  omit rows. Confirm the result against the original inventory.
- The [D38 layout constraints](inventory-discovery.md) still apply.
  A single icon needs a recognizable Inventory heading. Include its
  letters in the samples. Repeated pictures with different meanings
  cannot be resolved reliably from the icon alone.

## Checks

With experimental TAF linked, run the checks below. The final command
also needs provisioned FreeDOS, Playwright and Chromium. It runs a VGA
COM program with no font asset and verifies the exported DOS payload.

```sh
node --test test/pixel-font.test.js
node scripts/pixel-check.mjs
node scripts/designer-discovery-check.mjs /path/to/chromium --embedded
```

The fixture uses LONG ROAD I to teach eight letters. Separate test frames
contain IRON RING, GOLD and OIL with the sample removed. Both fixed and
proportional versions run through 40- and 80-column in-memory terminals.

For private IVAN 0.50 replay, follow the [DOSBox capture notes](item-names.md).
Save the first fully visible introduction page as intro.bmp and the initial
and reopened inventories as scroll.bmp and again.bmp. Keep all three at
800 × 600. No PCX, hand-built mask or grid file is read. The preparer needs
Pillow and a combined palette of at most 256 colors.

```sh
python3 scripts/prepare-pixel-replay.py ../captures
node scripts/pixel-replay.mjs ../captures
```

This test supplies coordinates, spelling and word spacing for three
introduction excerpts, the heading and the weight. The item name is
withheld from training. A negative control checks that the untrained
designer did not recognize the item. Only the first inventory participates
in profile generation. Both inventories are checked after serialization.
The DOSBox captures were made on Linux and replayed on Windows and Linux.
This covers recognition and terminal output, not live IVAN guest input.
