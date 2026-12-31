# D19 · Generate a profile from several DOS screens

The [designer](designer.md) can now draft an entire [D17 profile](enhancement.md)
from screens you choose. It runs locally without a model or a TAF 1.8 checkout.
The generator never sends a key, queries a live board or installs a package.

## Try it in Signal Run

1. After [designer setup](designer.md#start-locally), run `npm run designer`.
   Choose **Keep screen** at the first decision.
2. Enable **Keep future captures**. Enter `2` in the DOS key field, choose
   **Send key & capture**, then repeat with `1`. You should have three
   samples. Auto-keep stores new captures, not a continuous recording.
   Recapture if an app needs more time to draw. **Drop last** removes a
   transition frame.
3. Choose **Generate profile**. Check the capture numbers listed for each
   scene, stable and changed positions, and warnings for single samples.
   Use **Show capture** to inspect a frozen screen. This never rewinds the guest.
   Review the proposed JSON, especially literal anchors and choice labels.
4. Choose **Replace draft with proposal** to try the proposed scenes in
   the editor. This replaces every scene in the draft, including any old
   screens you didn't capture. **Undo** restores the previous draft.
   Verify the **Reader** in ANSI 16 first, then ANSI 256, truecolor and
   Kitty. Repeat at 40 columns. Use the original view to verify the facts.
5. Save JSON or build a versioned package. Test unseen states and review
   the catalog plan before installation. Existing grants and DOS files
   remain unchanged.

For a changing HUD, collect several examples of the same screen with
different values. The generator marks changed positions and keeps them
out of anchors. It prioritizes changing text rows in the reader. Numeric
values are read from each new frame. For indexed graphics it proposes a
padded focus rectangle when changes occupy a small area. Use the manual
meter tool when the meaning, range and direction of a bar are known.

## What the checks establish

- Text comparison normalizes digits and spaces while preserving bracketed
  shortcut keys. Stable ASCII spans supply literal anchors. Bracketed
  choices can become key hints. No key hint dispatches input.
- Indexed graphics group only when every pair differs in at most 10% of
  indices at the same resolution. Static pixels that separate screens
  are preferred. Palette-only changes and custom glyph meanings are
  invisible to these rules.
- Each scene can use up to eight anchors. Every retained sample must match
  exactly one proposed scene under the runtime matcher. If that fails,
  remove ambiguous samples or author a manual rule. A unique match on
  observed samples does not prove a correct match on future screens.
- Similar scenes can merge and moving artwork can split a scene. Check
  especially pages distinguished only by numbers, small graphical dialogs
  and text with extended CP437 characters. Titles, descriptions, control
  hints and crops are editable. No OCR or game-state inference is performed.

## Data handling

Use only trusted demo content. Text in the capture may become literal
profile data. Review the proposal before sharing a package. Samples are
limited to 16 frames and 8,388,608 total source positions. They remain in
the local designer process. **Clear** empties the collection and disables
auto-keep. The active screen, draft, undo history and any downloads are
separate. Use one tab. Reopening the editor clears the shared collection.
Stop the designer to end the guest. If enabled separately, the D18
assistance flow still requires review before sending one selected region.

## Verification

| x64 host | Standalone suite | Designer | Catalog tiers |
| --- | --- | --- | --- |
| Linux, Node 24.24.0 | 223 passed | Chromium passed | All four passed |
| Windows 11, Node 26.15.1 | 218 passed, 5 skipped | Chrome passed | All four passed |

The five x86 GNU binutils rebuild checks ran on Linux. Use the
[designer test commands](designer.md#d18-verification) after setup.
The catalog check generated rules from three real Signal Run scenes,
repackaged and installed the result in a temporary catalog, replayed
the rescue and checked the generated reader on ANSI 16, ANSI 256,
truecolor and Kitty memory transports. Indexed movement and numeric
changes use controlled fixtures. No live board or physical terminals
were tested.

A Windows relaunch timed out waiting for an imported application's first
scene. The designer now waits up to 3.5 seconds for a profiled screen
before offering an unmatched frame. Both browser workflows passed on
rerun after this designer-only change. The standalone and transport
checks do not load the designer server.
