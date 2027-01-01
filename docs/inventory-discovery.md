# D38 · Discover inventory fonts and rows

Open a trusted VGA scratch package with its font files included. Bring up
the inventory and leave the optional calibration field blank. Start
**Auto study** and finish after the screen settles. Review each thumbnail
and spelling, check the ANSI 16 preview, and accept the proposal before
exporting. The report lists the detected coordinates and row spacing.
On a single row the reported pitch is just the icon height.

The designer checks the built-in 6 × 7 alphabet and looks for local
single-plane 8-bit RLE PCX files whose names contain "font". It tries
16-column square-cell sheets starting at ASCII space or code zero.
The most common sheet color supplies the background and the next most
common supplies glyph ink. It infers character bounds and tests fixed
advances against the captured pixels. It inspects at most four files up
to 512 KiB each and tries up to six custom alphabet candidates per scene.

The detector looks for complete labels with trailing space on an indexed
screen with one dominant background. It measures the pictures on their
left and aligns them to the text baselines. Different picture sizes can
share a single bounding box. A single row needs a visible Inventory
heading above it. Multiple rows need consistent spacing and alignment.
Conflicting names or competing layouts prevent automatic selection.
Only the reviewed D37 tile dictionary is needed in play. Font discovery
runs locally at design time with no AI. Keep packages with learned
artwork private unless licensed for redistribution.

Use the [D37 calibration](item-names.md) for other supported grids.
Proportional captions, animated art, moving lists, raw high-color
captures and arbitrary embedded fonts are outside this detector.
An unsupported font or partial screen may yield no proposal. Check the
result against the original because an incomplete list can omit items.

## Verification

With the TAF 1.7 dependency linked, run the focused tests and the
40-column in-memory transport check. The last command also needs a
provisioned FreeDOS checkout, Playwright and a local Chromium executable.

```sh
node --test test/discovery.test.js
node scripts/discovery-check.mjs
node scripts/designer-discovery-check.mjs /path/to/chromium
```

The designer check builds a temporary original VGA program and an
unfamiliar PCX font. It opens the package, runs Auto study, checks three
thumbnails and verifies the exported names and unchanged payload files.

For independent IVAN replay use the two 800 × 600 DOSBox captures
scroll.bmp and again.bmp and the original FONT.PCX described in the
[D37 capture notes](item-names.md). No Crawl files or grid.json are
required. The first command needs Pillow and preserves the original
colors if they fit a shared 256-color palette.

```sh
python3 scripts/prepare-font-replay.py ../captures
node scripts/font-replay.mjs ../captures
```

The replay learns from the first screen, serializes the profile and
tests both the initial and reopened inventory in ANSI 16, ANSI 256,
Truecolor and Kitty. It checks the encrypted scroll. The capture was
made in DOSBox on Linux and replayed on both systems. Live IVAN input
in the TAF-DOS guest and physical displays remain unverified.
