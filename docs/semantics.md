# D34 · Semantic labels for learned HUD numbers

Use the [number study workflow](numbers.md) after the HUD appears.
If the designer first captures the DOS prompt, choose **Capture** again.
Start **Study changing numbers** near the beginning of a round. Let
several values change before finishing the study.

Review each dropdown next to its scene, position and explanation. Choose
another role or **number** to keep a generic label. Select **Replace
draft with proposal** and capture a fresh frame to check the native HUD.
Review the result in ANSI 16 first and verify the other three previews
before exporting. Old profiles keep their existing labels.

## Evidence used at creation time

| Evidence | Proposal |
| --- | --- |
| Same supported caption immediately left of the learned digits in every sample | Use its meaning, including SCORE, HP, AMMO, LIVES and TIME |
| At least four consecutive changes of one in the same direction, each 800–1200 ms apart | TIME |
| Six or more digits starting at zero, at least five increases, at least three less than 500 ms apart and a pause over 750 ms and four times the shortest interval | SCORE |
| Missing evidence, inconsistent recognized captions or an ambiguous caption | NUMBER |

Caption recognition supports uppercase 6×7 bitmap labels at scales 1–3.
The digits can use their own learned font and palette. Timing is used only
for live number study without recognized captions. Timing proposals are
heuristics. A rising counter could be a bonus or a resource, and DOS
emulation speed can affect observed intervals. The designer shows its
reason for review. A decreasing number alone cannot distinguish ammunition,
health and lives.

The package stores the reviewed meaning and any required caption. Capture
times stay in the designer. The runtime checks the learned masks, boundaries
and palette contrast. A caption-bound reading disappears if its caption
changes or fades, including after a manual label change. Gameplay does not
use AI or reclassify the field. Optional TAF 1.8 assistance stays in the
designer.

## Verification

Run the following with the trusted local game files described in
[numbers.md](numbers.md) and [games.md](games.md).

```sh
node --test test/semantics.test.js
node scripts/number-check.mjs ../games
node scripts/game-check.mjs ../games
node scripts/catalog-tiers.mjs
```

The number check expects a score in Smiley through the held-out value
000018. SaysWho changes from 0 to 1 in a custom font. This is deliberately
a generic NUMBER until an author supplies the sequence role. The test
checks six real frames and eight separate synthetic caption frames in
ANSI 16, ANSI 256, truecolor and Kitty. Synthetic displays cover HP,
AMMO, LIVES and TIME with a different caption and digit font. Timer cadence
is tested with controlled timestamps. Terminal checks use memory transports.
