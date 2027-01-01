# D45 · Third-party DOS games in Relay

Two 20-second runs over pinned SSH from an isolated Linux VPS to the
general Windows Relay harness. [Client measurements](flight-results.json)
include every attempted input in order. Null means no qualifying response
before the next key or the end of capture.

| Workload | Painted FPS | Application B/s | Matched | Median ms | p95 ms | Max paint gap ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wing, scrolling and firing | 12.59 | 21345 | 18/20 | 128.5 | 224 | 150 |
| Vertigo, cockpit toggle | 12.63 | 12681 | 20/20 | 217 | 258 | 166 |

Both runs sampled 640×480 at up to 13 Hz, then sent 320×240 RGB565
using nearest-neighbor sampling. All 505 painted frames matched their
transmitted CRCs. There were no gaps between painted sequence numbers.
This does not count changes between samples. Each game had four additional
GDI vs D3D11 capture comparisons with no differences. Windows accepted
1604 and 1714 nonzero waveOut buffers respectively. The test isolated
Sound Blaster DAC output, excluding FM, MIDI and PC speaker. It measured
neither physical playback nor sound synchronization. The first frames
arrived after 9.44 and 9.04 seconds including scripted startup.

Bandwidth includes post-start inbound video, sound and state before
transport overhead. Latency runs from synthetic client keydown to paint
of the corresponding pixel-derived state. Wing measures at least eight
source pixels of movement in the requested direction. Detection can
fail during collisions or occlusion. Groups of four or more isolated
gray points moved together vertically in all 252 Wing samples, including
the first relative to a pre-paint observation. Vertigo measures a change
in the gray windshield frame at the top of the screen. It is a flight
simulation, not a second starfield benchmark. A separate camera-pan test
used 37124 B/s at 12.65 FPS. Smooth pans prevented reliable matching of
individual camera commands to the instrument panel.

## Limits and failures

Initial 640×480 runs targeted 25 Hz. Wing painted 1.17 FPS at 48284 B/s,
Vertigo painted 3.02 FPS at 66852 B/s. They skipped 334 and 211 intermediate
sequences. Several settings changed in the final tests, so these are not
controlled resolution-only comparisons. An interim Vertigo run ended
after 3.7 seconds when the Linux OOM killer terminated the test process.
The unit peaked near 3.9 GiB. The final runs used baseline WebAssembly
compilation in the guest child and a 768 MiB systemd cap per service.
Peak service memory was 179 MiB and 216 MiB respectively. The cause of
the earlier growth has not been isolated. These are short tests only.

## Setup

Use a disposable checkout and trusted game files. No game assets ship
here. The EXEs from FreeDOS 1.4 were unchanged. Their SHA-256 digests are

- WING.EXE c5226551c066c7e8eb00024c0396b2761cf5d75d9ebca9d6591963eafb9110ac
- VERTIGO.EXE fc07cc5ae80c93e9310e1fae3ce601b3ceca5adc69b7c43573f77aaaf003c6e2

Place the directories in ../GAMES/WING and ../GAMES/VERTIGO with
FreeDOS CuteMouse and CWSDPMI in each. Wing requires a menu loop to
launch. In the scratch copy use one second of unsigned 8-bit mono silence
at 22050 Hz for SOUND/FLIGHT.WAV. Gameplay effects remain original.
No music is part of this test. Vertigo uses its original assets.
The host uses opt-in 1024-byte scanlines for these Allegro VESA modes.
Do not apply this pitch to arbitrary 640×480 games.

Use TAF fb24bbf6660474de66dd385db91875f3bb32b185 and the dependencies
and temporary Relay audio instrumentation in [D44](arcade.md). Run each
game with a process memory cap, private temporary storage and a timeout.

```sh
node scripts/flight-check.mjs ../rbi WING
node scripts/flight-check.mjs ../rbi VERTIGO
node --test test/audio.test.js test/video.test.js test/rbi.test.js test/vga-capture.test.js test/arcade.test.js
```

Both systems passed the 21 targeted tests. Each local game check compares
42 decoded frames, checks sound and movement and exercises one original
frame through ANSI 16, ANSI 256, Truecolor and Kitty. Only RBI was used
over the internet. For the isolated SSH harness in [D43](rbi.md) append
WING or VERTIGO after the credentials path. DOS_HALF=0 opts into the
expensive full-resolution mode. Use a 22-second startup timeout and
20 seconds of capture with RBI_STATE=1 and RBI_CHECK=0. Alternate 1 and 2
twenty times starting 600 ms after first paint, every 960 ms for 65 ms.
These map to left and right in Wing and both toggle the cockpit in
Vertigo. Run scripts/flight-report.mjs with WING or VERTIGO from the
private capture directory containing frames.csv, keys.csv and pcm.csv.
