# D14 · Local performance and compatibility

After [setup](../README.md#get-started), rebuild the two clean boot
snapshots and run the short diagnostic from the project root.

```sh
npm run preboot
npm run preboot -- --video
node scripts/compat.mjs > compat.json
```

`npm run compat` runs the same check interactively. It launches disposable
FreeDOS guests and checks the requested boot path, keyboard order, active
redraw, a FreeCOM file write and read, CGA, planar VGA, Mode X page and
palette changes, VBE and return to CP437 text. A missing VGA snapshot
fails the warm-path check. A normal catalog launch can fall back to cold.

## Measurements on December 30, 2026

One run per x64 host, at 30 requested frames per second and 80×25 ANSI 16.
The table shows local observations. The runs used different hardware and
Node versions. Compare modes within each column.

| Measurement | Linux · Node 24.24.0 | Windows 11 · Node 26.15.1 |
| --- | ---: | ---: |
| Cold launch to first READY screen | 1,040.91 ms | 482.03 ms |
| Clean snapshot to first READY screen | 506.73 ms | 256.07 ms |
| Idle child CPU with keyboard sleep disabled | 106.10% | 94.94% |
| Idle child CPU with keyboard sleep enabled | 15.23% | 2.55% |
| Warm key echo through local ANSI encoding, median | 34.99 ms | 35.05 ms |
| Warm key echo through local ANSI encoding, p95 | 41.53 ms | 36.84 ms |
| Keys echoed in order across three launches | 78/78 | 78/78 |
| D13 row writer, bytes | 70,716 | 71,044 |
| D14 changed cells, bytes | 52,289 | 52,390 |
| ANSI 16 reduction | 26.1% | 26.3% |

Each of the three keyboard runs checks 20 individual echoes followed by a
six-key burst. The latency rows use the 20 individual warm echoes with
default idle settings. Timings end after encoding, before network delivery
or terminal paint. The warm idle comparison samples child CPU over about
1.2 seconds after 1.8 seconds of settling. Multiple threads can exceed
100% of one core. Load, host scheduling and guest behavior affect results.
This short run establishes neither sustained capacity nor remote latency.

Both ANSI writers encoded the same captured frames in each run, including
clears and cursor changes. The catalog now updates changed cells and
attributes. It still repaints after a resize. During package review it
checks the FAT layout without allocating a complete disk image. Launch
still creates the guest disk.

## Indexed frames

On both hosts the six indexed frames carried 5,220,608 bytes of indices,
palette and RGBA before compaction. Worker-to-host transfer kept 1,047,808
bytes, saving 79.9% of the image data before serialization overhead.
The worker checks every pixel including alpha against the original
palette. It only omits RGBA if the host can reconstruct it exactly.
High-color and unmatched frames keep their original data. The public
frame still includes RGBA. Use `guest.videoStats()` to inspect frame and
byte counts. These savings apply inside the host. IDX1 negotiation and
terminal bandwidth are separate.

## Compatibility limits

Use the [catalog settings](catalog.md#d14-launch-settings) to force a
cold boot or disable idle sleep for timing-sensitive software. Programs
that redraw continuously or read hardware directly may see little idle
benefit. The diagnostics cover the bundled programs and display probes.
Third-party games and Windows 3.1 need separate qualification.
