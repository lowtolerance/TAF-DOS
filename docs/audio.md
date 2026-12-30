# Guest sound

Sound is opt-in for each interactive guest. The host supplies a synchronous callback. The example keeps terminal traffic separate from signed little-endian PCM.

```js
const game = startTafDos({
  directory, command: 'PLAY.EXE', warmBoot: true, sound: true,
  onAudio(pcm) { player.enqueue(pcm); },
}, bytes => terminal.write(bytes));
```

Each Buffer contains 441 mono samples at 22,050 Hz, or 882 bytes for 20 ms. All-zero frames are omitted. Let the playback queue run dry during silence. Keep a small bounded queue and discard stale frames when a listener falls behind. The worker allows four outstanding frames. If the host stalls, the mixer catches up at most three frames at a time. Audio never travels on COM1 or COM2. No audio device, microphone or browser is needed on the DOS server.

Use a separate player for each caller. Stop the player on disconnect. Keep the callback short and handle player errors there. A thrown callback error terminates the session like a failed terminal. Leaving out `sound` keeps the original silent path, even if a callback is present. Maintenance jobs cannot enable sound.

## DOS setup

The launch batch sets `BLASTER=A220 I5 D1 H5 P330 T6` before running operator commands. Select the matching device in the door's setup program.

| Device | Guest configuration | Signal |
| --- | --- | --- |
| PC speaker | PIT channel 2 in square-wave mode and port 61h bits 0 and 1 set | Frequency follows the timer divisor. Short gate changes are captured within a frame. |
| Sound Blaster 16 | Base 220h, IRQ 5, low DMA 1, high DMA 5 | v86 decodes the DSP commands. Its DAC supports direct bytes and DMA playback with completion interrupts. Left and right are mixed down and the requested sample rate is limited to 4–48 kHz. |
| MPU-401 UART | Data 330h, command and status 331h | Local MIDI receiver mixed with FM, DAC and speaker audio. |
| AdLib FM | 388h/389h, 38Ah/38Bh or Sound Blaster aliases | The register-level OPL2/OPL3 core from `iyagimusic/opl` runs at its native clock. Timer status reads support card detection. |

The adapter attaches after boot media or a clean checkpoint is loaded. Each guest owns its chip state, mixer and timer. The mixer sums simultaneous signals and clips to the signed 16-bit range. It consumes at most one pending v86 DAC block at a time and caps requests at 128 per output frame. An oversized direct-write burst keeps the newest quarter second or one 1,024-sample DMA block, whichever is larger. Teardown removes listeners, restores port handlers and releases the timer.

Timing follows the guest process's monotonic clock. Expect timing variation on overloaded hosts. The speaker supports conventional PIT tones below 11,025 Hz. Bit-banged speech, cycle-accurate timing, full analog mixer effects, recording and unsupported v86 DSP commands are outside this adapter. Availability of a device does not imply every game's driver has been qualified.

## MIDI receiver

Select an MPU-401 UART or General MIDI output at 330h in the program's setup. The polled UART acknowledges reset (FFh) and UART mode (3Fh) through the data port. Bit 7 at 331h clears when an acknowledgement is available. Bit 6 stays clear because the receiver consumes writes immediately. MIDI messages enter through 330h after UART mode starts.

Each sound-enabled guest has 16 channels and at most 24 simultaneous voices. The receiver handles running status, note velocity, pitch bend over two semitones in either direction, volume, expression, sustain, All Notes Off, All Sound Off, and Reset All Controllers. Program numbers select 16 families of synthetic timbres. Channel 10 uses a short percussion envelope. A full receiver reuses a releasing voice first, then the oldest voice. The renderer shares the Sound Blaster master and FM mixer levels and feeds the existing mono PCM path. A MIDI event never opens a host MIDI port, uses an external sample bank, or crosses into another session.

Programs requiring intelligent mode, MIDI input, MPU interrupts, exact instrument banks or System Exclusive commands remain outside this profile. Unsupported system messages are discarded without buffering their payloads. An active real-time clock byte can occur between note data bytes without interrupting the parser.

## Check the signal

After setup, run `node --test test/audio.test.js test/midi.test.js`. The UART diagnostic in `test/midi.S` verifies both command acknowledgements, sends a single 440 Hz test tone and marks success with `M` on COM1. The host verifies the audio separately. On Linux, `node scripts/door-api-build.mjs --check` compares both probes with their assembly sources.

The original DOS diagnostic in `test/audio.S` programs the hardware directly. It checks AdLib timer status and the Sound Blaster DSP response, plays a 2,048-byte ramp from a 64 KiB auto-init DMA buffer, checks the completion interrupt and writes `PFDS!` to COM1. The host verifies the speaker square wave, isolated FM carrier, direct DAC pattern and half-rate DMA ramp in the received PCM. The shorter `AUDIO.COM P` exercises the speaker alone and exits with `P!` on COM1. Use the full probe only with sound enabled, as its DMA test waits for the host to consume the samples.

To compare the checked-in probe against a fresh build on Linux with GNU binutils, run these commands from the repository root.

```sh
tmp=$(mktemp -d)
as --32 test/audio.S -o "$tmp/audio.o"
ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start "$tmp/audio.o" -o "$tmp/audio.com"
node --input-type=module -e '
  import { readFileSync } from "node:fs";
  import { audioProbe } from "./test/audio.js";
  if (!readFileSync(process.argv[1]).equals(audioProbe)) throw Error("Probe differs");
' "$tmp/audio.com"
rm "$tmp/audio.o" "$tmp/audio.com"
rmdir "$tmp"
```
