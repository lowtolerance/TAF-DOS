# D35 · Graphical icons, inventory and gauges

Open a trusted game in the [profile designer](numbers.md). Capture a
screen with a full icon row, at least one empty and one occupied inventory
slot, or a partly filled gauge. **Detect fields** works on the current
screen. **Auto study** can compare several screens and lets you review the
suggested meaning before replacing the draft. Check ANSI 16 first, then
the higher tiers. Capture another value and verify the native panel before
exporting. Keep the package and learned game artwork private unless you
have permission to distribute them.

| Signal | What is recognized | What the panel shows |
| --- | --- | --- |
| Heart row | Repeated heart silhouettes | HP count |
| Cartridge row | Repeated narrow, tapered shapes | AMMO count |
| Round multicolour icons | Repeated character or face silhouettes | LIVES count |
| Framed inventory | Equal slots with a shared empty appearance and observed item tiles | PACK occupied / total |
| Gauge | Uniform bordered horizontal or vertical strip | Filled percentage, with HP suggested for a nearby heart |

Shape labels are suggestions. A repeated heart may mean lives instead of
health. Use the proposal dropdown to correct it. A gauge can be labeled
as health, ammunition, armor, fuel or a generic level. For named items and changes, see [D36 Auto study](inventory.md). The original D35 inventory rule reports
occupancy only. It does not identify items. The designer infers these
rules locally. No runtime model, game memory or game-specific coordinates
are required.

## Limits and missing readings

- Icon discovery scans the outer quarters at the top and bottom of an
  indexed screen. It expects isolated icons on a dominant backing color,
  2–16 icons in a horizontal row, each at most 32 × 32 pixels.
- The runtime requires exact indexed tiles. It tolerates up to two pixels
  of vertical movement of a complete icon row. Missing icons must leave
  the backing color on the right. A fully erased unframed row is ambiguous
  and produces no reading. A cover identical to the empty background can
  still look like a lost icon.
- Inventory needs at least three slots. Unknown tiles, partial damage and
  holes in a count row suppress the affected reading. New item artwork may
  require another study.
- Gauge discovery needs a visible split between solid colors. Fill travels
  left to right or bottom to top. Every interior line and the whole border
  are checked on each frame, including at zero and full. Segmented,
  gradient and reversed gauges are outside this detector.

## Repeat the checks

Use the local FreeDOS files listed in [numbers.md](numbers.md) and
[games.md](games.md). Keep them outside the repository.

```sh
node --test test/visual-hud.test.js
node scripts/status-check.mjs
node scripts/number-check.mjs ../games
node scripts/game-check.mjs ../games
```

Smiley supplies the real three-to-two life change after a missed return.
The check uses the same exported profile as the score test. The original
status fixture supplies two indexed screens with ten panel assertions per
tier across hearts, cartridges, inventory and both gauge directions. These
are separate from gameplay. Terminal checks use in-memory sessions and
decoded Kitty images. Physical display quality needs separate review.
