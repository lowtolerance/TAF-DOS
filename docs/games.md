# D32 · Automatic profiles in real FreeDOS games

The test imports unmodified files into a temporary catalog and uses isolated
FreeDOS guests. It needs no AI provider. Game-specific controls and assertions
live in the test. The generator receives only screens.

| Game | What the harness checks |
| --- | --- |
| Four in a row (Row4) | Generate separate menu and board scenes. Play two moves after reopening and check the native board controls. |
| Zmiy | Match the native score to the DOS text before and after a screen change. The observed score stayed at zero. |
| DOS Defender | Connect a joystick, calibrate both axes, select one player, enter gameplay and send movement and fire. Match the generated graphical scene after a fresh launch. |
| Sudoku86 | Load the PS/2 mouse driver, move the cursor and study all nine toolbar highlights. On a fresh puzzle select 6, 2 and 9 by keyboard and verify the native SLOT value after each change. |

D31 saw a blank frame in DOS Defender and a mouse error in Sudoku86.
DOS Defender waited in a BIOS joystick loop. The optional resident bridge in
[joybios.S](../guest/joybios.S) handles INT 15h AH=84h using the existing
virtual game port at 201h. It chains unrelated calls and supplies two axes
and four button bits. The second stick has no axes. Leave the bridge off
for software with direct game port support.

## Try the local designer

Use a provisioned checkout with experimental TAF 1.7 installed as
`@lowtolerance/taf`. Supply trusted local files. For the mouse example,
prepare a VGA scratch package with a root EXE or COM entry and its data
files, without grants. The designer checks the driver against the FreeDOS
1.4 CuteMouse digest. Both options wrap a private copy in DEVICES.BAT.
Review the package before installation. The exported package includes
the selected driver and the game, so keep it private unless licensed to share.

```sh
npm run designer -- --file puzzle.td8 --mouse ../games/CTMOUSE.EXE
npm run designer -- --program ../games/DOSDEF.COM --joystick
```

Open **Guest mouse and joystick**. For DOS Defender, connect and center
before sending Enter at the prompt. Sweep the axes during calibration.
Press A to accept, then A again to play. Hosts launching the exported
package must supply gamepad input. For Sudoku86 move the pointer away
from the buttons, start Auto study after the puzzle settles, then visit each
selection once. Avoid changing the board while studying the toolbar.

The generator looks for 3–16 regularly spaced vertical tiles that each
show exactly two bitmap states. It compares indexed pixels at runtime
and reports the highlighted position from top to bottom. It suppresses
a reading on unknown pixels, multiple highlights or no highlight.
This recognizes selection order. It does not read arbitrary numerals,
interpret the puzzle, or establish changing score OCR.

## Repeat locally

Extract the listed files from the
[FreeDOS 1.4 repository](https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/repositories/1.4/)
into one private directory. Preserve uppercase filenames. The harness
checks SHA-256 hashes before launch. No third-party binaries, profiles
or game captures ship here.

| Archive | Files |
| --- | --- |
| games/row4.zip | ROW4T.COM |
| games/zmiy.zip | ZMIY.EXE |
| games/dosdef.zip | DOSDEF.COM |
| games/sudoku86.zip | SUDOKU86.EXE, SUDOKU86.DAT, SUDOKU86.LEV |
| base/ctmouse.zip | CTMOUSE.EXE |

```sh
node scripts/game-check.mjs ../games
node scripts/catalog-tiers.mjs
node --test test/devices.test.js
```

Each game goes through a catalog update and relaunch. Nine replay frames
and native panels are checked in ANSI 16 (CP437), ANSI 256, truecolor and
Kitty-capable sessions. Row4 uses cells. Zmiy’s custom font and both
graphics games use decoded Kitty pixels. These in-memory checks cover
transport and recognition. Physical clients and visual quality require
separate review.
