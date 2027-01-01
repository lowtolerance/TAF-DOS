# D33 · Learn changing graphical numbers

The local designer can learn a digit font from indexed game frames. Its
stroke classifier looks for isolated, two-colour glyphs with aligned
baselines and fixed spacing. It compares the upper and lower strokes,
side strokes and central bars at the observed size. It saves exact masks
for the digits it recognizes. No templates need to be entered by hand.
Neither the study nor the gameplay reader requires an AI provider.

## Try a score

With the experimental TAF 1.7 package and a provisioned TAF-DOS checkout,
put trusted copies of the following [FreeDOS 1.4 files](https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/repositories/1.4/)
in a private directory.

| Archive | File |
| --- | --- |
| games/smiley.zip | SMILEY.EXE |
| games/sayswho.zip | SAYSWHO.EXE |
| base/ctmouse.zip | CTMOUSE.EXE |

```sh
npm run designer -- --program ../games/SMILEY.EXE --mouse ../games/CTMOUSE.EXE
```

1. Wait for the score to be visible, preferably at zero. Clear older captures.
2. Check **Study changing numbers** and select **Auto study**.
3. Play with **Guest mouse and joystick**. The designer samples distinct
   counter readings so background motion does not consume the 16 captures.
4. Choose **Finish & generate**. Review the reported coordinates and learned
   digits. Recall several samples and compare each proposed value with
   the original. Shape classification can confuse unfamiliar digits.
5. Accept the draft only after review. Capture another score and check
   the four previews. Keep exported packages private unless you can
   distribute the game and its drivers.

D34 [suggests labels](semantics.md) and retains **NUMBER** when evidence is insufficient.
The reader only matches learned masks. It keeps leading zeros and hides
an unrecognized field, a field with inadequate palette contrast or a
field whose clear space is occupied. It never extrapolates the next value.
A wider number needs a new binding. This mode does not infer arbitrary
proportional fonts, reconstruct covered digits or detect game state from
memory. Use the existing manual tools for unsupported lettering.

## Repeat the real-game check

```sh
node scripts/number-check.mjs ../games
node --test test/numbers.test.js
```

The harness pins the executable hashes, runs scratch guests, serializes
each profile into a package and reads it back. Only the screens enter the
designer. The harness uses game events and known positions to check the
values independently. It checks Smiley at 000000, 000006 and 000012,
then checks 000018 after learning has stopped. SaysWho supplies a second
font and a sequence change from 0 to 1. The new combination test is in
Smiley. The two SaysWho readings are study samples.

The six frames and their native panels go through ANSI 16 first, then
ANSI 256, truecolor and Kitty. The in-memory checks inspect terminal
output and decoded Kitty pixels. They do not qualify physical displays.
Run [the earlier four games](games.md) separately with scripts/game-check.mjs.

## D33 results

Linux Node 24.24.0 and Windows Node 26.15.1 each learned Smiley’s ten
digits from 13 captures. Both systems passed all six number checks and
the nine earlier game frames in every tier. A separate Linux Chromium
session used the designer controls, learned all ten digits from 16 captures
and displayed NUMBER 000024 after accepting the draft. If the designer
freezes on a DOS startup screen, click **Capture** after the game loads.

The trial covers two specific fonts. In exploratory Linux launches EV4DE
reported error 5 and Floppy Bird produced a uniform screen. Neither
provided a usable counter in those runs. They are outside the passing set.
