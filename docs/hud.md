# D20 · Semantic recognition and native HUDs

For values drawn directly into indexed graphics, see [bitmap OCR and font training](ocr.md).

A profile tells the host where to read live values. The host draws them
as native terminal cells below the DOS display. The [designer](designer.md)
can infer bindings from one capture or a [screen study](generate.md).
Profile creation and gameplay both work offline.

## Try Harbor Patrol

After [designer setup](designer.md#start-locally), run the following command.

```sh
npm run designer -- --hud
```

Select **Detect fields**. Compare ANSI 16 first, then ANSI 256, truecolor
and Kitty. Look for HP 85/100, 12 rounds, 75% fuel, inventory, dialogue
and a menu choice. Send `1` through **Send key & capture**. The two-page
FreeDOS demonstration now reads 20/100, 9 and 35%. Check both layouts,
then choose Original to hide the HUD. Try Undo to restore previous edits.

For indexed graphics, run the second example.

```sh
npm run designer -- --probe --hud
```

Beacon Point includes a 75% bar below the boat. **Detect fields** calls
it LEVEL. To label it as fuel, select X 11, Y 187, W 100 and H 1, choose
fuel and click **Bind selection**. Binding the same origin replaces that
rule. The leftmost and rightmost samples must show the filled and empty
colors. Select the interior, excluding the border.

Use **Build package** with a newer version, then follow the [catalog
review steps](catalog.md). The standalone catalog browser shows HUDs
automatically. F8 toggles live HUD rows when present. F9 opens the
reader, which includes the same values. F10 still controls focus. The
source display remains available. Text programs may need Alt+arrows
to reveal rows outside the smaller viewport. For a host with its own
shortcut assignments, bind the toggles to suitable alternatives.

## What is recognized

| Source | Suggested roles | Verification |
| --- | --- | --- |
| DOS text with a colon or equals sign | HP, health, life, armor, armour, ammo, ammunition, score, fuel, MP, mana | Check label location, adjacent values, zero, percentage and fraction readings. |
| Text inventory, items or pack | Inventory | Check the row ends before the next panel. |
| Dialogue, says, quoted speech or menu choices | Dialogue or menu | Check the whole text in the reader. A single HUD row may truncate. |
| Bordered, two-color horizontal indexed bars | Generic meter | Confirm its meaning and direction. Uniform rows, a contrasting border and a partial fill are required for automatic detection. |

These are English label and layout heuristics. There is no arbitrary bitmap
OCR. Art, decorative bars and unlabeled graphical counters need author
review. **Detect fields** replaces the current scene's HUD bindings. For
manual text bindings, select the value from its first cell and allow room
for larger values. The first selected row is used. A generated study
examines the first capture in each group for roles. Capture a partially
filled bar first. Validate matches across game states, especially dialogs
that leave some original anchors visible.

## Optional 1.8 assistance

```sh
npm run designer -- --hud --taf18 ../taf18 --model YOUR_LOCAL_MODEL
```

Select a small region. Choose **Review role · 1.8** to prepare the A9
review. Check the evidence, question and image crop before authorizing a
single request to local Ollama. With just `--taf18`, only the offline
review is available. The editor accepts one recognized role from the
response, with evidence references. Unknown labels and other instructions
are rejected. **Select suggested role** only changes the dropdown. Adjust
the region as needed, then choose **Bind selection** to edit the draft.
The author decides whether to export. References cannot prove accuracy.

No provider, prompt, capture history or model response is required in the
gameplay path. The validated manifest contains the role and region rules.
A label or anchor may itself contain sensitive text. Review the exported
manifest and use only trusted programs.

## Embedding and data contract

The optional `hud` array belongs to a [D17 scene](enhancement.md) and
allows one to eight bindings. Omit it to keep the older format. For a
text scene the following rule reads a value after the label at column 6.

```json
{"role":"health","x":9,"y":15,"length":9,"prefix":"HP:"}
```

For an indexed scene, use a horizontal scanline.

```json
{"role":"fuel","x":11,"y":187,"length":100,"fill":230,"empty":232}
```

Coordinates are zero-based. Text values are read anew on each frame.
A changed prefix, invalid counter or broken fill pattern suppresses that
field. A lost scene match clears all fields. A manual binding without
a prefix depends on the scene anchors alone. Keep them specific.

Use the second argument of the catalog's frame callback. The public
`hudRows(view, cols)` helper returns rows of positioned, printable
`{x,text,fg,bg}` runs with ANSI palette indices. Reserve those rows below
the guest before scaling its bitmap. Restore the previous region when
the number of rows changes. Empty results mean no HUD. Numeric fields
share a line on wider screens. Bars show filled and empty cells, with
yellow for low ratios. The API uses no terminal escape sequences.
See `scripts/catalog-ui.mjs` for the standalone compositor and native
cell conversion, and `scripts/designer/preview.mjs` for tier previews.

## D20 verification

| Host | Standalone suite | Browser workflow | Transport checks |
| --- | --- | --- | --- |
| Linux x64, Node 24.24.0 | 228 passed | Chromium passed | ANSI 16, ANSI 256, truecolor, Kitty passed |
| Windows 11 x64, Node 26.15.1 | 223 passed, 5 skipped | Chrome passed | ANSI 16, ANSI 256, truecolor, Kitty passed |

Use the [designer verification commands](designer.md#d18-verification).
Windows skipped five x86 GNU binutils assembly rebuild checks exercised
on Linux. Both systems ran FreeDOS programs, exported and relaunched a
six-field profile without a 1.8 session, and observed changed readings.
The standalone browser test checks F8 and the return of the original
screen. A synthetic provider exercised A9 role review, stale consent and
rejection of a non-role response. No live model was evaluated.

The tier check installed profiles, exercised an indexed meter and two
text states, and checked native text using memory transports. It separately
verified 477,600 decoded Kitty pixels on each host. These checks do not
establish actual terminal stacking behavior, network latency, accessibility
device support or detection accuracy on third-party games.
