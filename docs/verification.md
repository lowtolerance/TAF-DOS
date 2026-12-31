# Experimental 1.7 verification

The standalone project was tested independently on December 30, 2026. Both installations used Node.js, the locked dependencies, verified source-built FreeDOS files and the two pinned BIOS files. The tests used temporary directories. No installed games, caller accounts or running board were needed.

| Standalone suite | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: |
| Linux x64, Node 24.24.0 | 214 | 0 | 0 |
| Windows x64, Node 26.15.1 | 209 | 0 | 5 |

The five Windows skips require Linux x86 binutils. Linux rebuilt and compared the assembly probes. Both systems executed the generated guest programs. Setup used prebuilt, hash-verified FreeDOS media. The upstream cross-build itself was not repeated in this run.

## Repeat the checks

Follow the [setup steps](../README.md#get-started), then set `TAF_DOS_REQUIRE_SOURCE=1` in the environment. Run these commands from the project directory.

```sh
node scripts/preboot.js
node scripts/preboot.js --video
node --test --test-concurrency=2 test/*.test.js
npm run compat
npm run multiplayer -- --seconds 300
```

On Linux with GNU binutils also run the following.

```sh
node scripts/door-api-build.mjs --check
node scripts/taf-sys-build.mjs --check
node scripts/sdk-build.mjs --check
node scripts/fossil-build.mjs --check
node scripts/extras-build.mjs --check
node scripts/desktop-build.mjs --check
node scripts/desktop-files-build.mjs --check
node scripts/ipx-build.mjs --check
node scripts/ipx-probe-build.mjs --check
node scripts/network-serial-build.mjs --check
node scripts/relay-d15-build.mjs --check
node scripts/shared-world-build.mjs --check
node scripts/win31-probe-build.mjs --check
```

| Area | What the tests demonstrate |
| --- | --- |
| D1–D5 · [Display](video.md) | Real v86 registers, DOS video mode switches, font and palette changes, indexed scanout, cell reduction and pixel conversion |
| D6 · [Input](input.md) | Keyboard make and break codes, PS/2 input, port 201h button and axis polling |
| D7 · [Audio](audio.md) | Speaker, Sound Blaster, FM and MPU-401 UART synthesis checked in PCM |
| D8 · [Virtual drives](virtual-disk.md) | Private and scratch disks, lease exclusion, seed and account binding, quota failure and recovery |
| D9 · [Suspend](resume.md) | Two fresh VM restores with matching palette, indices, pixels, text, font and keyboard behavior, plus serial replay, single-use claims and disk persistence |
| D10 · [Desktop](desktop.md) | Real FreeCOM writes, account isolation, paged directories, safe file operations, shortcut and prompt execution, graphics resume and rejection of a changed menu |
| D11 · [Networking](network.md) | Two FreeDOS guests, binary COM1 exchange over cable and modem, IPX discovery, broadcast and directed replies, room isolation and cleanup |
| D12 · [Development kit](sdk.md) | FreeDOS boot driver, status report, isolated clipboard round trip, revoked grants, COM1 isolation and final VGA frame delivery at one frame per second |
| D13 · [Package catalog](catalog.md) | Deterministic archives, tamper rejection, stale reviews, pinned versions, grant checks, update and rollback, isolated saves, narrow layouts and actual launches of all three demo apps |
| D13.1 · [Compatibility](video.md) | Idle polling, guest wakeup, shared-drive temporary files and checkpoint profile checks |
| D14 · [Performance](performance.md) | Catalog warm and cold starts, FAT layout checks, sparse ANSI updates and byte-exact frame reconstruction |
| D15 · [Multiplayer](multiplayer.md) | Shared score, competing locks and writes, backup, forced disconnect, reconnect, simultaneous IPX rooms and cancellation |
| D16 · [Windows 3.1 study](windows-31.md) | FreeDOS XMS transfer, 16-bit protected mode, 640×480 VGA, PS/2 mouse, ANSI 16 zoom, private setup and document persistence with a synthetic DOS installer |

The D16 tests used an original DOS program to check the installer drive, standard-mode launch arguments and document contents across four fresh guests. A Linux pseudo-terminal also exercised zoom, panning and PS/2 input. No licensed Windows 3.1 media was available. Windows Setup, Program Manager, Windows drivers and Notepad remain unverified.

Separate upgrade checks on both hosts resumed a D13 VGA checkpoint twice in fresh guests. A Linux check sent a real FreeDOS mode 13h screen through the Nightline IDX1 adapter with simulated SSH and Telnet transports. All 64,000 indices and 768 palette bytes matched. Synthetic checks covered graphics withdrawal and retiring the old bitmap.

For the additional display check, make the optional host package
`@lowtolerance/taf` available and run `node scripts/network-tiers.mjs`, `node scripts/sdk-tiers.mjs` and `node scripts/catalog-tiers.mjs`.
We used TAF revision `1b16045`. Both operating systems verified the
modem exchange and the SDK caller report using in-memory ANSI 16, ANSI 256, truecolor and Kitty
transports. The check compares decoded RGB pixels and returns to text
after releasing graphics.

On both systems the catalog test installed a Caller Report update with a custom font and synthetic identity, rejected a stale selection and played Signal Run to the successful rescue. It verified ANSI 16, ANSI 256, truecolor and Kitty, including 364,800 decoded Kitty pixels. The standalone test exercises in-memory host transports. It does not negotiate IDX1 over a network. A Linux 80×25 pseudo-terminal also ran the interactive browser from search through launch, a completed rescue, the offline report and return to the catalog.

The D12 tests ran FreeDOS guests on Windows and Linux hosts. The assembly examples ran inside FreeDOS. The C, Pascal and BASIC bindings were checked for API constant parity. Their native DOS compilers were unavailable.

A separate host adapter moved one running desktop from ANSI 16 through ANSI 256, truecolor and Kitty using in-memory terminal transports. The local ANSI demo was exercised on a Linux pseudo-terminal through resize, guide launch, suspend, resume, save, reopen and forced stop. The browser controls were exercised on loopback using desktop and emulated touch input. Those host tests are maintained separately. Physical devices, subjective visual and audio quality, wide-area performance and multi-hour endurance are outside these results.
