# D40–D43 · From visible controls to Relay

## Auto study

Capture a clean menu with three or more different English UI phrases.
Leave the inventory calibration blank. Without a screen-trained alphabet,
the designer tries a small list of common captions. It groups separated
strokes by ink and height and compares repeated letter positions and
spaces. Shared shapes must have compatible spellings. It requires at
least eight distinct characters, a repeated-letter seed and overlapping
evidence from three different phrases. An equally supported competing
alphabet yields no proposal. Read the evidence in the proposal and
verify the words. These are uppercase hypotheses. Use D39 examples
when the game uses unusual language, mixed case or overlapping strokes.

Auto study recognizes bracketed shortcuts and numbered choices, speaker
lines, menu words and explicit prompts such as PRESS ENTER. It can read
a new combination of the inferred letters. An unkeyed caption supplies
no invented hotkey. Text is reread from the current scene. Graphical
labels use exact indexed bands up to 640 pixels across. If other artwork
changes in a band the label disappears. The extra rules are optional
profile fields. Older readers may reject profiles with the ui field.
No provider is required and no commands are executed from recognized text.

## Opt-in host adapter

Ordinary catalog playback needs no RBI dependency. For an authenticated
channel, pass the standalone RBI module and callbacks to dosStream in
src/rbi.js. See scripts/rbi-session.mjs for an example with an original
FreeDOS game and an ANSI 16 fallback.

- Launch with includeFont enabled to capture the selected BIOS text font.
  Present only frames and recognized views authorized for this viewer.
- Feed terminal input to receive, writable notifications to drain, and
  current frames and views to present. Always close on disconnect.
  The sample handles simple ASCII choices and accepts only 1 and 2 when
  visible. Full terminal key translation remains the integrating host's job.
- Wait for both the RBI1 advertisement and setup receipt. A missing
  response or repeated reset returns to ANSI. Reset and resolution changes
  start fresh sessions. Only unsent frames may be coalesced.
- The encoder converts VGA to RGB565 and sends a retained RBI surface
  with copies, fills, changed spans and a sheet draw. This preserves the
  rendered screen at RGB565 precision. It does not reproduce VGA register
  writes. The Signal Run demo is silent. See [D44](arcade.md) for opt-in sound.
- Each frame includes an independent JSON snapshot with version, BGRA
  CRC32, scene title, visible UI, controls, HUD and reader lines. Treat
  visible data as private to its viewer. The tested Relay client displays
  the game and retains the snapshot. It has no specialized DOS overlay.
  A host must separately authorize inputs and choose safe disclosure rules.

## Checks

Provision FreeDOS and link the experimental TAF checkout as in the
project setup. Use the [RBI reference](https://github.com/lowtolerance/RBI/tree/ede285cb1e1e0aa8191f629e2b0e8f91f8caccb5)
and the [general Relay gameplay client](https://github.com/lowtolerance/Relay/tree/experimental/rbi-gameplay).
The game-specific 256 × 224 native adapter rejected this setup.

```sh
node --test test/phrase.test.js test/rbi.test.js
node scripts/semantic-check.mjs
node scripts/catalog-tiers.mjs
node scripts/rbi-check.mjs ../RBI
```

The SSH experiment requires ssh2 installed in a disposable parent directory.
Use an unprivileged account, a private working directory and a temporary
port restricted to the Windows client's public IPv4. Run the host with
a time limit. The last argument must be a new file in a private directory.

```sh
node scripts/rbi-ssh.mjs ../RBI "$CLIENT_IPV4" "$TEST_PORT" ../access.json
```

The harness creates a fresh host key and password, accepts one game at
a time and exposes no command shell. Use the generated pin and password
through a private channel, username signal and the SSH test mode.
Remove the credentials, listener and temporary firewall rule after the test.
For Relay's rbi-internet harness enable RBI_STATE and disable RBI_CHECK
because that flag expects a different game's binary pad record. Compare
the leading JSON crc in state_hex to pixel_crc32 on every painted row.
See [the measured routes](relay-checks.md).

See [D45](flight.md) for Wing and Vertigo with digital Sound Blaster effects.

See [D46](native.md) for the optional native surface extension.
