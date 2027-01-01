# TAF-DOS · experimental 1.7

**D40–D43** — [Phrase learning, visible controls and RBI over SSH](docs/rbi.md). The original ANSI 16 path remains available without RBI.

**D39** — [Learn inventory lettering from gameplay](docs/pixel-font.md). Teach proportional or embedded bitmap letters with labeled screen samples, without a separate font file.

**D38** — [Discover inventory fonts and row layouts](docs/inventory-discovery.md). Auto study reads supported local font sheets without a hand-entered grid.

**D37** — [Match inventory icons to captions and read keyed inventory lists](docs/item-names.md). Includes private capture replay instructions for IVAN and Dungeon Crawl.

**D36** — [Learn inventory items and track weapon changes](docs/inventory.md). Review icons, name items and confirm the equipped marker in Auto study.

**D35** — [Graphical icons, inventory occupancy and gauges](docs/visual-hud.md). Learn status indicators even when the application prints no numbers.

**D34** — [Review automatic HUD labels](docs/semantics.md). The designer explains each proposed label and lets you correct it before export.

**D33** — [Learn bitmap digits from real game counters](docs/numbers.md). Auto study can follow changing values while ignoring unrelated motion.

**D32** — [Mouse, joystick and changing graphical selections](docs/games.md). All four FreeDOS games now reach interactive screens.

**D31** — [Real-game profile checks](docs/games.md) for Row4, Zmiy and two unsupported launches.

**D30** — [Automatic recognition profiles for third-party DOS programs](docs/automatic.md). Open a trusted standalone program with `npm run designer -- --program /path/to/APP.EXE` and select Auto study.

**D29** — [Multi-frame OCR for unmodified DOS apps](docs/confirmation.md). Try `npm run designer -- --confirm` with the original Surf Watch executable.

**D28** — [Prevent stale hidden readings](docs/freshness.md). Try `npm run designer -- --change` for Change Watch.

**D27** — [Multi-frame HUD recognition](docs/temporal.md). Try `npm run designer -- --blink` for Blink Watch.

**D26** — [Variable-length HUDs and obscured glyphs](docs/veil.md). Try `npm run designer -- --veil` for Veil Watch.

**D25** — [Variable kerning over nonrepeating scenery](docs/kerning.md). Try `npm run designer -- --drift` for Drift Watch.

**D24** — [Overlapping glyphs and dense tiled backgrounds](docs/layers.md). Try `npm run designer -- --storm` for Storm Watch.

**D23** — [Touching glyphs and shared ink colors](docs/joined.md). Try `npm run designer -- --joined` for Surf Watch.

**D22** — [Variable-width and multicolor HUDs](docs/proportional.md). Try `npm run designer -- --adaptive` for text over moving scenery.

**D21** — [Bitmap fonts and graphical HUD OCR](docs/ocr.md). Try `npm run designer -- --ocr` for a changing VGA display with offline recognition.

**D20** — [Semantic recognition and native HUDs](docs/hud.md). Try `npm run designer -- --hud` after designer setup. Optional TAF 1.8 suggestions stay in the editor.

**D19** — [Generate profiles from multiple screens](docs/generate.md). Keep selected FreeDOS captures, compare recurring controls and changing values, and review proposed scenes before export.

**D18** — [Profile designer](docs/designer.md) for real FreeDOS captures, side-by-side tier previews, optional TAF 1.8 assistance and catalog package export. See the guide for the TAF 1.7 host dependency.

**D17** — [Application enhancement profiles](docs/enhancement.md) add a keyboard reader, contextual choices, indexed graphics focus and ANSI 16 contrast controls. Try F9 in Signal Run or Night Ledger with `npm run demo:catalog`.

Run a trusted DOS application in a dedicated Node.js process. The guest boots FreeDOS on v86. A host can relay a conventional COM1 door or capture the guest's local screen through TAF-VGA. DOS applications can switch from text to graphics and back without changes to the executable.

**D16 study** — Run `npm run win31 -- probe` after setup to exercise extended memory, protected mode, VGA and PS/2 input in FreeDOS. The [Windows 3.1 study](docs/windows-31.md) has a private setup and launch path. Testing an actual Windows 3.1 installation still requires licensed media.

**D15** — Run `npm run multiplayer` after setup to test [shared saves and Beacon Relay](docs/multiplayer.md). Two isolated IPX rooms use the same addresses. Every FreeDOS player has to show each completed lap in ANSI 16. The test creates its own temporary worlds.

**D14** — Launch compatible catalog apps from a clean boot snapshot, update changed ANSI 16 cells and transfer indexed frames more efficiently. Run [the local compatibility check](docs/performance.md) to measure startup, idle CPU, keyboard response and output on your host.

**D13.1** — Integrates [PR #1](https://github.com/lowtolerance/TAF-DOS/pull/1) for [idle keyboard polling](docs/video.md) and temporary files on shared drives. Rebuild both preboots after updating. Matching D13 checkpoints can still resume.

**D13** — [Package and install trusted DOS apps](docs/catalog.md), browse the ANSI 16 catalog and roll back an update. After setup, run `npm run demo:catalog` to play Signal Run, browse the Night Ledger or check the offline Caller Report. See the [roadmap](docs/roadmap.md) for compatibility work including Windows 3.1.

**D12** — Boot with [TAF.SYS and the development kit](docs/sdk.md). Run `npm run demo:sdk` for a synthetic caller report, or export the DOS binaries and source bindings with `npm run sdk -- ../TAFKIT`.

**D11** — Use an opt-in [DOS network](docs/network.md) to link guests by COM1 cable, dial a virtual BBS or exchange IPX packets. Each room stays inside one host process.

The D10 [personal FreeDOS desktop](docs/desktop.md) brings a real command prompt, Files and up to nine shortcuts to a private C drive. Suspend a program and resume it on a different display tier, including ANSI 16.

## Get started

Use Node 24 or 26. On Linux x86-64 install the [guest build prerequisites](docs/build.md) first. Run from the project root.

```sh
npm ci --ignore-scripts
npm run setup
npm run preboot
npm run preboot -- --video
node --test test/vga-resume.test.js
npm test
```

On Windows, build the guest files on Linux or WSL2 and copy `boot.img` and `HIMEMX.EXE` into a local folder. Set `$env:TAF_DOS_SOURCE_DIR = (Resolve-Path .\guest-output).Path` in PowerShell before setup. To provision offline, put the two pinned firmware files in that folder as well and have the locked dependencies available locally. Setup verifies each asset. The runtime works offline.

After setup, try the desktop in an ANSI terminal with `node examples/desktop.mjs`. Press **C** for FreeCOM, **F** for Files or **1** for the guide. **F11** suspends. **Q** saves from the desktop.

To try a DOS shell on a disposable copy of a program, run `node scripts/console.js --copy ../offline-game`. The [console guide](docs/console.md) explains exit and optional writeback.

## Choose a guest profile

| Application | Runtime setting | Host responsibilities |
| --- | --- | --- |
| Serial BBS door | Default COM1, optional [FOSSIL](docs/fossil.md) | Supply drop files and handle a carrier drop |
| Local text or graphics application | [TAF-VGA](docs/video.md) with `display: 'vga'` | Present frames and forward [input](docs/input.md) |
| Personal workspace | [Private C drive](docs/virtual-disk.md) with optional [suspension](docs/resume.md) | Authenticate the caller and protect both stores |
| Disposable demo | `virtualDisk: {mode:'scratch'}` | Prepare a trusted seed and discard changes at exit |
| Multiplayer door | [Shared file broker](docs/shared.md) | Enforce seat limits and verify the game's locking behavior |
| Linked DOS programs | [Virtual COM1 or IPX](docs/network.md) | Create a room, assign ports and close the room after the session |

The runtime supplies frames, cell rendering helpers, RGB565 conversion and optional PCM. Your host handles terminal negotiation, encoding, network transport and user accounts. Start with ANSI 16 and CP437. Offer ANSI 256, truecolor or a pixel transport when supported. No BBS installation or paid service is required for the standalone tests.

## Minimal VGA host

```js
import { startTafDos } from './src/index.js';

export function startDemo(directory, draw) {
  return startTafDos({
    directory, command: 'DEMO.EXE', display: 'vga',
    virtualDisk: { mode: 'scratch' },
    warmBoot: true, fps: 15, onFrame: draw
  });
}
```

Provide a directory containing your DOS executable and a synchronous frame callback. Use `guest.key('enter')` to tap Enter. Send `guest.releaseInput()` on focus loss. Apply a host deadline, keep the slot until `await guest.done` resolves and check the result for an error. A forced stop can lose unsaved work. Use a restricted operating system account and trusted programs.

## Reference

- [Display and rendering](docs/video.md), [keypad, PS/2 and joystick](docs/input.md), [PC speaker, SB16, AdLib and MIDI](docs/audio.md)
- [Real-mode door API](docs/door-api.md), [temporary and resource drives](docs/extras.md), [shared data recovery](docs/shared.md)
- [Build and third-party sources](docs/build.md), [verification](docs/verification.md), [concurrent guest procedure](docs/scale.md)

This is an experimental source checkout. npm publication is disabled. Firmware, DOS system images, games, saves and private host services are excluded. No project-wide license has been selected in this snapshot.
