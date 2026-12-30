# Concurrent DOS guest test

Use a disposable checkout on an idle test host. Build and install the source assets as described in [build.md](build.md). Run the following with Node 24 or 26.

```sh
node scripts/preboot.js
node scripts/scale.js 4
TAF_DOS_LOW_MEMORY=1 node scripts/scale.js 50 2
```

For Windows PowerShell set `$env:TAF_DOS_LOW_MEMORY = "1"` before running `node scripts/scale.js 50 2`. This selects the low-memory profile used for the synthetic load in CI. Omit the variable to measure the regular JIT profile.

With serial pacing enabled, a low-memory guest that repeatedly polls an empty UART can yield for up to 240 ms between checks. Input or carrier changes wake it immediately. The regular JIT mode keeps a 50 ms ceiling. Check timer-driven updates and unsolicited output from each actual game before choosing the low-memory profile.

The first argument is the exact number of live guests (1–200, default 50). The optional second argument limits simultaneous launches and simultaneous exits (1–8, default 2). A 50-guest run with a width of two still requires 50 different DOS processes to be alive together. The script never substitutes a smaller count. Standard error reports startup progress, standard output contains the result JSON on success. Leave `TAF_DOS_PROFILE` unset for clean JSON output.

Start small and measure the available memory and working set before raising the count. Each guest gets 16 MiB of DOS RAM, plus the host process, WebAssembly, disk buffers and emulator state. The test checks for 1 GiB of available memory plus 256 MiB per incoming guest before each batch. It also samples available memory every 250 ms and aborts below 768 MiB. These are safety checks and cannot guarantee the OS will avoid memory pressure.

## What a pass demonstrates

- Every guest resumes from a clean checkpoint and launches the same synthetic DOS program in its own temporary directory.
- The door reads a unique eight-byte token from its private D: drive and sends it on COM1. The expected bytes include CP437 shades, a full block, and a seat identifier. The harness checks every byte.
- After everyone joins, all guests wait together. The harness samples their working sets and sends five rounds of simultaneous single-byte input to every guest. Each byte differs across callers in a given round. The door polls UART status and echoes each input.
- Lowering carrier prompts the door to write its own token to C: and exit. The harness verifies every writeback, checks for abandoned transactions and waits for all guest processes to close. It then removes its temporary directory.

First-byte timing starts when each individual launch is requested. Echo latency runs from the host write through receipt of the guest response. Disconnect timing includes the carrier drop, guest exit, save and process cleanup. The harness requests a memory sample from each live guest over its existing IPC channel and checks each process ID. The RSS total sums the working sets during that interval and can count shared pages more than once. The available-memory low watermark covers the whole host during the run.

This test covers local per-caller DOS sessions. It excludes network latency, BBS login, shared-world contention, long-running soaks and real game load. Report the actual concurrent count, platform and percentile timings with each result.

## Rebuilding the test door

The assembly source in [scale.S](../scripts/scale.S) builds with GNU binutils. Compare the resulting bytes against the hex string in [scale.js](../scripts/scale.js).

```sh
work=$(mktemp -d)
as --32 scripts/scale.S -o "$work/scale.o"
ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start "$work/scale.o" -o "$work/scale.com"
node -e 'const fs=require("node:fs"); if(!fs.readFileSync("scripts/scale.js","utf8").includes(fs.readFileSync(process.argv[1]).toString("hex"))) process.exit(1)' "$work/scale.com"
```
