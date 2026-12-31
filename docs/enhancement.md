# D17 · Application enhancement profiles

Run `npm run demo:catalog` after [setup](../README.md). Open Signal Run, press
F9 and try the route keys 2 then 1. The reader shows the current story,
choices and result. Try Night Ledger at 40×14. Page Up and Page Down scroll
the reader. F9 returns to the original DOS screen. F10 toggles the focused
view on a graphics scene that supplies a crop or contrast colors. These
shortcuts are reserved only on matching screens in the sample browser.
The underlying DOS program keeps running. Choose host bindings that do
not conflict with your application's own keys.

## Author a profile

Add an optional `enhancement` field to a VGA [package manifest](catalog.md).
This example matches a hypothetical 80×25 DOS inventory screen. Coordinates
start at zero. Text anchors name literal ASCII in the CP437 character plane.

```json
{
  "version": 1,
  "scenes": [{
    "mode": "text", "width": 80, "height": 25,
    "anchors": [{"x": 2, "y": 0, "value": "INVENTORY"}],
    "title": "Inventory",
    "description": "Select a supply with the arrow keys.",
    "lines": [{"x": 2, "y": 5, "length": 48}],
    "actions": [{"key": "enter", "label": "Equip"}, {"key": "escape", "label": "Back"}]
  }]
}
```

For indexed graphics, the following scene uses two exact palette indices.
The fuel meter counts occurrences of index 10 across a horizontal span.
Use an independently checked meter location. A matching color alone cannot
establish what the game is showing.

```json
{
  "mode": "graphics", "width": 320, "height": 200,
  "anchors": [{"x": 0, "y": 0, "value": 4}, {"x": 319, "y": 199, "value": 1}],
  "title": "Flight deck", "description": "Instruments along the lower edge.",
  "focus": {"x": 20, "y": 160, "w": 280, "h": 40},
  "meters": [{"label": "Fuel", "x": 24, "y": 166, "length": 50, "index": 10}],
  "colors": [{"index": 10, "rgb": 5635925}]
}
```

Up to 16 ordered scenes may each specify up to eight anchors, ten text
lines, eight unique key labels, four meters and sixteen RGB overrides.
The validator rejects unknown fields, control characters, invalid coordinates
and serial profiles. Action labels describe individual keys for a host
control bar. They never dispatch input. No scripts or extra grants are loaded.
Treat packages and their help as operator-reviewed material. A misleading
profile can still hide a warning or give bad advice.

Repack under a new app version and review the full manifest with
`catalog.mjs plan`. Install pins the whole package digest. Rollback restores
both the old program and the old profile. Unprofiled packages keep their
original encoding. Older hosts may reject the new optional field.

## Host integration

`catalog.launch` delivers the original frame as before. The optional second
argument to `onFrame(frame, view)` is absent for unprofiled apps and null on
mismatch. First exact scene match wins. Clear stale controls on either case.
The view offers title, description, extracted lines, actions and a plain-text
summary. Never log or publish these values from a live session. Even one
selected line can contain private information.

1. Offer the original display first. For the reader, draw native CP437
   cells and wrap at the current width. See `readerPage` and `readerCells`
   in [the sample browser](../scripts/catalog-ui.mjs). Recompute on resize.
2. When the caller chooses focus, use `focusFrame(frame,view)` before
   scaling. It preserves indexed and RGBA content together. Use
   `contrastFrame(cropped,view)` for optional ANSI 16 palette correction.
   Use the source colors for ANSI 256, truecolor and pixel presentation.
   Translate pointer coordinates by the crop origin after undoing scaling.
3. Retire graphics before showing native text. Keep a keyboard route back
   to the original frame. The host controls capability changes and input.
   No web touch control UI is bundled with this standalone terminal demo.

## Where TAF 1.8 can help 1.7

Run `node scripts/profile-review.mjs /path/to/taf-1.8` for a working
A9 experiment. It reads public labels from the packaged Signal Run demo,
looks up “south” locally and verifies that evidence line L5 is the actual
second choice. It uses no provider. D17 itself has no AI dependency.

The following are proposed host experiments, in priority order.

| 1.7 feature | 1.8 experiment | Check before adoption |
| --- | --- | --- |
| DOS catalog and application launcher | A12–A14 Daybreak indexes approved descriptions, controls and access requirements. Compare apps before launching. | Filter by grants before retrieval. Verify each result opens the pinned package after confirmation. |
| DOS reader and Office | A8 reads the selected paragraph or current choices aloud on request. | Cancel speech on scene change, task switch or logout. Test with sound off and keyboard only. |
| Studio and visual qualification | A9 inspects an operator-selected screenshot. A10 proposes anchors and regions as a reviewable edit. | Replay positive and mismatched captures across all tiers. Require manual visual review. No automatic installation. |
| Games and physics replay | A11 summarizes completed offline replay events, slow frames and input delays in a background job. | Compare to the recorded event IDs. Check cancellation and unchanged simulation timing. |
| Interactive fiction and shared worlds | A7 supplies optional descriptions grounded in confirmed game events. | Replay with the provider disabled. Inventory, combat, random seeds and saves must agree. |

Keep optional explanations outside the frame loop. Use caller-scoped grants,
preview exact content before model use and discard stale results on a scene
or identity change. Never infer keypresses from generated text. Keep static
help and direct controls available when a model is slow or unavailable.

## Verification on December 30, 2026

| x64 host | Standalone suite | ANSI 16 | ANSI 256 | Truecolor | Kitty |
| --- | --- | --- | --- | --- | --- |
| Linux Node 24.24.0 | 218 passed | Pass | Pass | Pass | Pass |
| Windows 11 Node 26.15.1 | 213 passed, 5 skipped | Pass | Pass | Pass | Pass |

Five assembly rebuild checks require x86 GNU binutils and passed on Linux.
Both hosts ran real FreeDOS guests. The separate tier check used TAF
1b16045 memory transports, a 40×14 reader, a reviewed graphics profile
update, a 240×150 crop, rollback, and a completed Signal Run rescue.
The Kitty test decoded 400,800 pixels per host and checked bitmap removal.
The optional A9 trial passed on both hosts with TAF 6a4ea6b.

After provisioning the guest and clean boots, use the following commands
with TAF 1.7 available as the optional host package and TAF 1.8 in a sibling
checkout. Set TAF_DOS_REQUIRE_SOURCE=1 for the standalone suite.

```sh
node --test --test-concurrency=2 "test/*.test.js"
node scripts/catalog-tiers.mjs
node scripts/profile-review.mjs ../taf18
```

This is functional coverage. Physical displays, visual quality, screen
readers, remote transport latency and third-party applications still need
separate review. The graphics test uses a DOS video probe. No live board
or model was needed.

Use the [D18 designer](designer.md) to select regions on a running DOS application and export a versioned package for review.
