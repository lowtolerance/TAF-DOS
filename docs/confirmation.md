# D29 · Multi-frame OCR for unmodified applications

After [designer setup](designer.md#start-locally), run `npm run designer -- --confirm`.
Start with ANSI 16. The demo uses the existing Surf Watch COM file byte for
byte, with a different profile. The guest provides no value revision.
The maximum health field is separate from the changing player health.

On each of two noisy panels the maximum reads 100 with a mask score of
98%. The demo deliberately requires 100%. When both observations fall
within the history window, transient ink drops out and the HUD displays
**MAX HP~ 100**. Current health updates from 081 to 019 independently.
The automated catalog check advances immediately. A manual pause longer
than 750 ms between observations may leave the maximum hidden.

## Configure a field

Select proportional OCR and **Unmodified app · require current evidence**.
Use 2–8 OCR frames, specify kerning and glyph count, and leave revision
blank. Enter overlay indices only for colors that actually obscure
lettering. Use a tight, left-aligned crop. The Surf Watch maximum starts
at x=71, y=157 with width 26, height 14, inks 230,231, kerning 0,0 and
three glyphs. Use 98% to bind a single frozen example or capture a matching
sequence to bind at 100%. Check multiple values before deploying.

In an [adaptive binding](kerning.md), use `confirm: true` and `frames: 5`.
Existing profiles retain their behavior. The [guest revision](freshness.md)
and confirmation modes are mutually exclusive. AI is optional during
profile creation. Runtime recognition uses local pixel data only.

## What the tilde means

- A clear current reading wins immediately. Otherwise the current frame
  must independently identify a candidate at 75% or higher. At least
  one earlier observation must agree. History never chooses the text.
- The reader removes transient ink and can combine complementary visible
  portions of the same candidate. The resulting mask must pass the
  configured threshold and yield exactly the current candidate.
- For declared overlays the reader searches for other strings compatible
  with the visible strokes. Ambiguity, a fully hidden character or search
  exhaustion prevents reuse. A different candidate starts fresh. Scene
  changes and the 750 ms limit also clear eligibility.
- A tilde identifies a combined reading. Scores measure template similarity.
  An incomplete alphabet, incorrect overlay colors or scenery mimicking
  text can fool OCR. History cannot prove an unseen value stayed constant.
  Use a [same-frame duplicate](veil.md) or a guest-maintained revision if
  an entirely covered digit must remain readable.

## Verification

Run `node --test test/confirm.test.js test/freshness.test.js test/temporal.test.js`.
The tests compare the guest hash with D28, exercise moving ink, partial
covers, competing readings and hidden changes, and check isolation and
expiry. With FreeDOS provisioned, `node scripts/catalog-tiers.mjs` upgrades
the installed Surf Watch profile and checks decoded ANSI 16, ANSI 256,
truecolor and Kitty output in memory. The browser suite exercises rejection,
export and offline relaunch at 40 columns. These tests use the bundled guest
and synthetic cases. Third-party applications need their own profiles.
