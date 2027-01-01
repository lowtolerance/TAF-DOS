# D28 · Preventing stale hidden readings

D29 adds a separate [current-evidence mode](confirmation.md) for unmodified apps. The revision requirement below still applies when filling an unreadable field.

After [designer setup](designer.md#start-locally), run `npm run designer -- --change`.
Check ANSI 16 first. Change Watch displays 24 rounds. Press Enter once.
The guest changes the count to 54 and covers the first digit. Only the 4
remains visible. The ammo field disappears immediately while health and
inventory update. The designer shows the reason for withholding the value.
A second Enter exits. The separate Blink Watch demo keeps its ammo revision
stable, allowing two complementary views to produce AMMO~ 24.

## Existing profiles

Previously, a 750 ms window could combine old and new digits if a change
was completely hidden. D28 requires a guest-maintained revision before
using history. A D27 profile without a revision still loads. Its fields
use current pixels and any [same-frame duplicate](veil.md). If the guest
does not expose a reliable change signal, leave OCR frames and revision
blank. Never select an arbitrary static decoration to enable history.

## Guest and profile contract

For each protected field, publish two adjacent horizontal palette indices
in the same indexed frame as the value. The first is a revision from 1 to
254. The second is 255 minus the revision. Reserve both indices outside
the configured overlay colors. Change the revision whenever the logical
value changes, including changes under an overlay. Keep it stable when
only the overlay moves. Publish the pair together with the value and
avoid reusing an identifier during the entire 750 ms evidence window,
including when frames may be skipped. Invalidate the pair during updates
that cannot be presented atomically.

In the designer, set **Revision pair x,y** to the left pixel and **OCR
frames** to 2–8. The pair must fit inside the frame, outside both the
primary and duplicate fields. The demo ammo binding uses `revision: [190,154]`,
`frames: 6` and `covers: [205]`. Its pair changes from 17,238 to 18,237.
Capture multiple states and check the marker against known guest changes
before exporting. The inverse byte helps detect partial writes. It cannot
prove that an application honored the change contract.

## Runtime behavior

A changed pair clears only that field's evidence before combining frames.
An invalid, obscured or absent pair prevents reuse. Clear current values
remain available immediately. Scene changes, conflicts, session isolation
and [D27 expiry](temporal.md) still apply. A tilde still marks readings
using past pixels. Gameplay runs locally with no AI. Optional TAF 1.8
assistance stays in profile creation.

Run `node --test test/freshness.test.js test/temporal.test.js` for change,
reappearance, invalidation, legacy profiles and stable revisions. With
FreeDOS provisioned, `node scripts/catalog-tiers.mjs` checks the two
demos through decoded ANSI 16, ANSI 256, truecolor and Kitty output in
memory. The browser suite checks profile export and offline reopening.
