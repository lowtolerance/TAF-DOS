# D27 · Reading through moving overlays

D29 offers [confirmation for unmodified apps](confirmation.md). For historical reconstruction, D28 requires a [guest revision pair](freshness.md) before combining frames. Without one, older profiles use only the current frame.

After [designer setup](designer.md#start-locally), run `npm run designer -- --blink`.
Blink Watch is a FreeDOS VGA demo. One panel covers the second ammo digit
and the next covers the first. Neither frame alone contains the full value.
Advance with Enter within 750 ms of a first-panel observation. The ANSI 16
HUD shows **AMMO~ 24** when the two observations combine. A second Enter exits.
If the first observation has expired, the field stays hidden. The automated
catalog check advances immediately to exercise this path consistently.

## Configure a field

Use a [D26 binding](veil.md) with kerning, glyph count and known overlay
indices. Set **OCR frames** to 2–8 including the current observation.
Leave it blank for single-frame behavior. In a manifest the corresponding
adaptive option is `frames: 6`. The demo uses x=195, y=157, width 32,
height 14, inks 230,231, overlay 205, kerning 0,2 and a count of 2.
No duplicate field is required.

Review the original pixels and the four previews. The designer can replay
up to eight recent indexed observations of at most 1,048,576 pixels each
when previewing or binding a field. A frozen preview shows the evidence
available at capture time. Recalling a saved individual sample clears the
sequence. History stays local and is excluded from exported profiles.
Optional TAF 1.8 assistance remains confined to profile creation.

## Runtime contract

The catalog creates a reader per launch. An embedding host can likewise
call `createFrameReader(validatedProfile)` once per guest and pass each
frame to the returned function in order. Standalone `describeFrame` calls
remain stateless. Only selected field masks are retained during gameplay.

- A successful current reading takes priority, including a D26 duplicate.
- On failure, only pixels under a declared overlay can use older evidence.
  The reader merges raw observations and reruns OCR. Reconstructed pixels
  cannot renew themselves. Visible disagreement discards earlier evidence
  for that field. Losing or switching scenes clears the session history.
- A tilde after the label marks a reading that used history. The confidence
  score describes the reconstructed mask. It cannot establish freshness.
  HUD and diagnostic entries include `temporal: true` and an `expires`
  deadline in the monotonic clock used by the reader. Custom hosts should
  remove expired entries even when no new frame arrives. The catalog UI
  does this for both reader and HUD modes.
- The window ends at the configured frame limit or 750 ms, whichever
  comes first. A value can change entirely behind an obstruction without
  producing a visible conflict. Keep history off for fields where even a
  brief outdated value would be unacceptable. Never-seen strokes cannot
  be supplied by history.

## Checks

Run `node --test test/temporal.test.js` for complementary observations,
guest isolation, expiry, conflicting pixels, scene changes, binding and
clean-frame recovery. With FreeDOS provisioned, `node scripts/catalog-tiers.mjs`
checks decoded ANSI 16, ANSI 256, truecolor and Kitty output in memory.
The designer browser suite checks export and offline reopening.
