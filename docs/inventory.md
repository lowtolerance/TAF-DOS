# D36 · Inventory changes

Use **Auto study** in the profile designer. Capture a horizontal row of
three to sixteen equal framed slots, with one empty and one occupied.
Collect more frames showing each item and the active border moving.
Keep the layout, palette and scene stable. A full pack is readable once
the empty appearance has been learned.

Review the proposed thumbnails. Replace Item 1, Item 2 and so on with
distinct names up to 12 ASCII characters. Check **Highlight means
equipped weapon** only if that border indicates the weapon in use.
Otherwise the panel says ACTIVE. Accept the proposal, check the native
panel in ANSI 16, then export. Keep learned game artwork private.
No model runs during play. D35 occupancy profiles still work.

The live catalog compares consecutive readable frames from the same
caller and scene. SLOT numbers start at one. PICKUP means the visible
count of an item increased, LOST means it decreased, and SWAP indicates
a replacement in one slot or an exchange between two occupied slots.
Moving an item to an empty slot produces no pickup. EQUIP reports a
change between two known weapons. Changes appear on the transition frame.
Static previews show current contents only.

These labels describe visual evidence. Buying an item or receiving a
gift can also look like a pickup. Identical icons share an identity.
The reader expects an exact indexed interior and a solid single-color
border. It supports one alternate border color and up to sixteen distinct
items. Unknown or damaged tiles and ambiguous highlights suppress the
pack reading. The next valid frame establishes a new baseline, as do
scene changes, clock reversal and gaps over one second.

Run the controlled indexed fixture with the TAF checkout linked.

```sh
node --test test/inventory.test.js
node scripts/inventory-check.mjs
```

The wire check exercises a 40-column panel in ANSI 16, ANSI 256,
Truecolor and Kitty. These are synthetic screens and in-memory terminals.
