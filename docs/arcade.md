# D44 · Live DOS arcade over RBI

Catch and Dodge are original 8086 COM variants of one small VGA game.
Move with 1 and 2. Collect yellow crates or avoid red rocks. Green marks
count successes. A miss resets the streak. The BIOS clock advances the
game about 18.2 times per second. The guest generates PC speaker effects.
This measures sparse 320×200 graphics presented at 320×240, without music.

## Internet results

Two 20 second sessions over pinned SSH from hidden Windows Relay to an
isolated Linux VPS. [Client logs and sorted latency samples](arcade-results.json).

| Game | Paints | FPS | Post-start B/s | Median ms | p95 ms | Worst gap ms | Nonzero Windows buffers |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Catch | 363 | 18.13 | 2832 | 90.6 | 133.7 | 224 | 155/174 |
| Dodge | 363 | 18.13 | 2905 | 94.9 | 133.3 | 186 | 179/198 |

Relay painted every transmitted sequence. Each image CRC matched the
server snapshot. Eight GDI and D3D11 capture comparisons agreed. All
48 scripted keydowns produced exactly one corresponding 16-pixel move.
Timing starts at client dispatch and ends after paint. The pooled median
was 91.7 ms and nearest-rank p95 was 133.7 ms. Bytes count inbound
application data including audio and state, excluding SSH and IP overhead.
Initial receipts were 2625 and 2450 bytes. No physical display, acoustic
latency, subjective listening or A/V synchronization measurement was made.

With default SSH batching each run skipped 72 intermediate paints and
averaged 14.6 FPS. Enabling TCP_NODELAY on the accepted test socket
eliminated observed sequence gaps in the next two runs. The final pair
also rejects partially drawn paddles before publishing a position.
Rejected guest captures are outside the sequence count.

## Reproduce

From a provisioned experimental checkout with the dependencies in
[rbi.md](rbi.md), assemble with GNU binutils on Linux. Copy the same COMs
to Windows for the tier checks. No third-party game files are needed.

```sh
for i in 0 1; do
  as --32 --defsym DODGE=$i guest/arcade.S -o arcade-local.o
  ld -m elf_i386 -Ttext 0x100 --oformat binary arcade-local.o -o GAME$i.COM
  rm arcade-local.o
  node scripts/arcade-check.mjs ../RBI GAME$i.COM
done
node --test test/rbi.test.js test/arcade.test.js
node scripts/catalog-tiers.mjs
```

Each guest check compares 50 decoded frames, checks nonzero sound and
movement, and tests a sample frame on ANSI 16, ANSI 256, Truecolor and
Kitty. Both operating systems passed. The WAN sessions used RBI only.

Use the isolated SSH procedure in rbi.md with GAME0.COM or GAME1.COM as
the additional final argument. Only supply these trusted demos. The
adapter assumes their exact layout and keys. Enable RBI_STATE=1,
RBI_CHECK=0 and RBI_SECONDS=20. Repeat 1,1,2,2,2,1 four times from 700 ms
at 780 ms intervals with 65 ms holds. In a disposable build of Relay
dc45828aefc9716cb1c065fbb9dd63ef743c0216 enable app.audio in the internet
harness, retain the hidden-window assertion and record app.audio.submitted,
audible and peak instead of asserting silence. Log each nonempty callback
before audio.rbi to pcm.csv without a header, one row of sample count,
rate, channels and absolute peak. Run scripts/arcade-report.mjs from the
capture directory with frames.csv, keys.csv and pcm.csv.

The optional dosAudio adapter sends changes of an 8-bit level on one
constant RBI voice at 22050 Hz. It attaches queued sound to the next
video frame and keeps six 20 ms blocks. Idle silence is omitted. It needs
regular video updates and can drop old sound during stalls. Measurements
do not establish performance for third-party games, scrolling scenes,
continuous mixed audio or higher frame rates.
