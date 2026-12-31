# D15 · FreeDOS multiplayer qualification

Use a local checkout after [setup](../README.md#get-started). Build both
clean boot snapshots. Run the short check on an idle development host.

```sh
npm run preboot
npm run preboot -- --video
npm run multiplayer
```

The default runs one shared scoreboard scenario and then two IPX worlds
with two players each for 30 seconds. No server, game files, caller
accounts, network address or existing save directory are required.
Every guest runs in a separate process. The command starts no listeners
and accepts no paths to external worlds. It removes the temporary files
and shuts down its own workers on success, failure or interruption.

For a five-minute run with machine-readable results, redirect standard
output. Progress every ten seconds goes to standard error.

```sh
node scripts/multiplayer.mjs --worlds 2 --players 2 --seconds 300 > results.json
node scripts/multiplayer.mjs --worlds 2 --players 4 --seconds 4 > eight.json
```

The three options are integers. Choose 1–4 worlds, 2–8 players per world
and at most eight guests in total. Duration can be 0–3600 seconds.
Even a zero-duration run checks three complete laps. The diagnostic
reserves 320 MiB of free memory per requested guest plus 768 MiB of
headroom before starting the relay. It stops below 768 MiB available.
A stalled guest fails the active lap after 15 seconds.

## What the guests do

**Shared scoreboard.** Two serial guests open one temporary score file.
The first commits a point and holds its lock during a live backup. The
second guest checks DOS error 33 on both a competing lock and a write.
The host terminates the first guest without a DOS close. The peer takes
over, a fresh guest rejoins, and both race for seven further rounds.
Each loser retries after the winner unlocks. The guests and host must
agree on 8–8 and the earlier backup must still show 1–0.

**Beacon Relay.** Each player boots a separate scratch disk with an
original DOS program. The rooms deliberately reuse IPX network
`01:02:03:04`, node numbers and the same socket. The host presses **G**
on node 1 in each room. DOS guests pass a token through the ring and
check its source, destination, world, player count and sequence number.
Each player updates a pair of lighthouses and a hexadecimal lap counter.
The host reads the actual 80×25 CP437 cells after ANSI 16 conversion.
It expects one increment on every screen, exactly one directed packet
per player, no drops and no remaining nodes after **Q**.

## Results on December 30, 2026

One five-minute run per x64 host with two rooms of two players.

| Measurement | Linux · Node 24.24.0 | Windows 11 · Node 26.15.1 |
| --- | ---: | ---: |
| Active seconds | 300.04 | 300.02 |
| Completed laps per room | 2,594 | 2,405 |
| Delivered IPX packets across both rooms | 10,376 | 9,620 |
| Drops / nodes left after shutdown | 0 / 0 | 0 / 0 |
| Lap to all screens, median | 71.19 ms | 95.34 ms |
| Lap to all screens, p95 | 150.22 ms | 143.18 ms |
| Lap to all screens, maximum | 624.27 ms | 160.54 ms |
| Sampled guest RSS, first / last | 608 / 731 MiB | 474 / 393 MiB |
| Shared commits / contested locks / rejected writes | 16 / 9 / 9 | 16 / 9 / 9 |

In a separate four-second check with two rooms of four players, Linux
delivered 240 of 240 packets and Windows delivered 184 of 184. Every
guest completed its laps and all ports were released.

Timing starts with the host key request and ends at the last local
encoded screen in **each** room. It includes DOS clock waits, worker
communication and rendering. The diagnostic limits starts to ten laps
per second. Concurrent development work, machine load and different
hardware affect timing. The Linux maximum was an outlier. The Linux
working set grew and leveled near 731 MiB during the last part of the
run. These samples cannot establish long-term memory stability.

These tests cover local IPX and shared DOS files. They make no claim
about external clients, internet latency, third-party game compatibility,
multi-hour endurance or production capacity. See [networking](network.md)
for room ownership and [the roadmap](roadmap.md) for Windows 3.1.
