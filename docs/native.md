# D46 · Native indexed RBI surfaces

[Relay decoder](https://github.com/lowtolerance/Relay/commit/36492fb4b0b55ce549190611da673727919e0820)
and [final measurements](native-results.json). The adapter is an optional
RBI1 extension for indexed surfaces. The general decoder still handles
other scenes. No game assets are included.

## Windows over SSH

Two approximately 20-second captures from an isolated Linux VPS at
640×480 with Sound Blaster digital effects. Inputs and fixtures follow
[D45](flight.md), including silence for Wing's menu loop. Both original
executables were unchanged. Source capture requested 30 Hz.

| Game | Painted FPS | Application B/s | Key matches | Median ms | p95 ms | Max gap ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wing | 25.83 | 153741 | 19/20 | 81 | 127 | 84 |
| Vertigo | 14.24 | 37873 | 20/20 | 163.5 | 196 | 126 |

All 802 painted checksums agreed with server BGRA at original palette
precision. There were no gaps between painted sequence numbers. The
hidden GDI window and offscreen D3D11 captures agreed on eight comparisons.
These checks cannot detect dropped updates before encoding. Windows
accepted 1636 and 1723 nonzero output buffers. This verifies signal
delivery, not physical playback, audio fidelity or synchronization.
The decoded audio totaled 18.60 and 20.02 seconds. Idle audio can be
omitted and old blocks can be discarded at the 120 ms queue limit.

Times run from synthetic keydown to paint of a matching pixel marker.
A missing ship or respawn no longer counts as a confirmed move.
Percentiles exclude unmatched attempts. Data rates count inbound
application bytes after startup, including sound and state. Network
headers and encryption overhead are excluded. First paint took 9.17 s
and 8.74 s including scripted launch. Peak service memory was 213 and
231 MiB with a 768 MiB cap per game.

The D45 full-resolution runs painted 1.17 and 3.02 FPS. D45's 320×240
mode used just 21.35 and 12.68 kB/s. Native full resolution costs more
bandwidth. Whole-image prediction in the first D46 run used 261 kB/s
for Wing at 28.08 FPS. The final encoder selected block scrolling on
516 frames. Vertigo did not use scrolling commands. A local VPS check
without Relay already produced only 13–14 new Vertigo images per second.
A separate higher WebAssembly tiering budget experiment hit the test
memory cap. Retain baseline compilation. No endurance claim is made.

## Packet and tests

Relay advertises SURFACE1 alongside RBI1. An opted-in flight session
uses the normal probe, setup, acknowledgement, snapshot, CRC and reset
framing. Its canonical setup JSON contains setup.surface1 as [w,h] and
an empty images list. Legacy clients use the reference engine at reduced
size. DOS_HALF=0 requests full resolution on that legacy path.
ANSI 16 remains the fallback without RBI.

Packet version 2 has a six-byte header. Byte 0 is the version, bytes
1–2 the little-endian mono sample count, byte 3 vertical displacement
plus 32, and bytes 4–5 the initial signed sample plus 32768, little-endian.
Low nibble first, adaptive four-bit differential samples at 22050 Hz
follow. The step resets per packet. Compression is lossy. A zlib stream
contains 768 RGB palette bytes, one predictor bit per 32×16 tile in
row-major order, then XOR residuals. Zero bits predict the previous
pixel in place. Set bits predict from y minus displacement, with black
index zero outside the image. Runs use the high bit for literal versus
zero and the lower seven bits for length minus one. The decoder limits
the inflated length and requires exact exhaustion of the source.

Use the D45 test procedure with the linked Relay branch. Alternatively
apply native/install.py to a disposable copy of Relay dc45828. The
temporary audio counters in the D44 harness are for measurement only.
Both Windows and Linux passed the 21 D45 targeted tests plus both game
checks across ANSI 16, ANSI 256, Truecolor and Kitty. Those local checks
exercise legacy negotiation. The WAN runs exercise native negotiation.
Run the independent Linux native decoder checks from the repository root.

```sh
g++ -std=c++20 -O2 native/check.cpp -lz -o /tmp/d46-check
node native/vectors.mjs | /tmp/d46-check
```
