# D31 · Automatic profiles in real FreeDOS games

The same harness ran on Linux (Node 24.24.0) and Windows (Node 26.15.1).
It imports unmodified files into a temporary catalog and uses isolated FreeDOS
guests. It needs no AI provider. Game-specific checks drive the test and
verify results. Only captured screens enter the profile generator.

| Game | Observed result on both systems |
| --- | --- |
| Four in a row (Row4) | Generated separate menu and board scenes. A fresh guest accepted two moves. The reader kept the board controls visible with X and O on the board. |
| Zmiy | Generated a score binding. On replay the native score matched the DOS text before and after a screen change. The observed score stayed at zero. |
| DOS Defender | The sampled 320-wide graphics screen remained blank. Generation refused it. Graphics gameplay and OCR remain unverified. |
| Sudoku86 | With both data files present, the game reported a missing mouse. The designer now refuses this launch error. No puzzle was played. |

The positive cases each use a reviewed catalog update and a second launch.
Four replay frames and their native panels are checked in ANSI 16 (CP437),
ANSI 256, truecolor and Kitty-capable sessions, in that order. Standard DOS
text in Row4 uses cells even with Kitty available. For Zmiy’s custom font the check decodes
Kitty graphics and compares the pixels. The separate catalog test exercises
bitmap delivery independently of which fonts the games use.

These are in-memory terminal checks. They do not establish visual quality,
physical client behavior, semantic understanding of board positions, recognition
of changing scores or general graphical game compatibility.

## Repeat locally

Use a provisioned checkout with the experimental TAF 1.7 package available
as `@lowtolerance/taf`. Extract the listed files from the
[FreeDOS 1.4 games repository](https://www.ibiblio.org/pub/micro/pc-stuff/freedos/files/repositories/1.4/games/)
into one private directory. Preserve the uppercase filenames. The script
checks SHA-256 hashes before launch. No games or captures ship here.

| Archive | Files |
| --- | --- |
| row4.zip | ROW4T.COM |
| zmiy.zip | ZMIY.EXE |
| dosdef.zip | DOSDEF.COM |
| sudoku86.zip | SUDOKU86.EXE, SUDOKU86.DAT, SUDOKU86.LEV |

```sh
node scripts/game-check.mjs ../games
node scripts/catalog-tiers.mjs
node --test test/automatic.test.js
```

The two negative cases document current limitations. When either game
starts successfully, replace its rejection check with gameplay assertions.
The launch-error filter only catches short English screens with specific
error prefixes. Always inspect the generated scenes before installation.
