# TAF-VGA capture and terminal presentation

Choose `display: 'vga'` for programs that draw on the local screen. The default serial profile forwards COM1. A remote door may display an operator console on its local screen, so check the program's operating mode before choosing VGA. Use normal DOS exit to save. An emergency stop can discard pending changes.

## How TAF-VGA works in experimental 1.7

Set the profile once per application. Inside a VGA session the guest can switch between text, graphics, custom fonts and text again without a driver, patched executable or per-mode configuration. A serial door often draws an operator console on its local screen. Selecting VGA for that door would show the wrong interface to a caller. Keep COM1 for remote-mode doors.

The 1.6 adapter already collected text and RGBA from v86. The new capture boundary in `src/vga-capture.mjs` keeps the emulated controller, BIOS and register behavior of v86 0.5.530. It reads the visible layers during scanout, before the next start address latches. Direct writes to video memory, split screens and page flips therefore follow the emulated display. Review this interface and rerun the device tests when changing v86.

- **D1.** Only VGA workers load the capture code. Each has 8 MiB of video memory. Serial workers keep 256 KiB and their existing checkpoint identifiers. After normal setup, run `npm run preboot -- --video` from TAF-DOS to cache clean VGA boots with and without XMS. Without those files a VGA session boots cold.
- **D2.** Text retains the CP437 cell grid. The cursor adds zero-based start and end scanlines. Capture is limited to 160 columns and 60 rows. The presenter clips to the caller's viewport and follows the cursor.
- **D3.** Graphics frames add `layout` (cga, planar, chain4, mode-x or svga) and `bpp`. Indexed modes include `indices` in visible row order and `palette` as 256 RGB triples. Two DAC slots with the same color keep separate indices. Hosts can still consume RGBA alone.
- **D4.** Unchained VGA uses the same visible layers as chained VGA. SVGA retains prior rows across partial writes. The upper limits are 2048×1536 visible, 4,194,304 virtual pixels and available VRAM. High-color VBE carries RGBA without indices. Changed text fonts include cell width and the line-graphics flag. Pixel clients can show both banks, the ninth line-drawing column, blink and the cursor shape. Text-only clients see printable CP437 equivalents.
- **D5.** The host chooses output from the caller's live permissions. One frame can be outstanding from a worker. Keep the latest frame in the host across backpressure, resize and permission changes. Redraw it after a permission change even if the guest has stopped writing.

## Host API

```js
const guest = startTafDos({
  directory, command:'EDITOR.EXE', display:'vga', fps:15,
  onFrame(frame) {
    if (frame.mode==='text') drawCells(frame);
    else drawPixels(frame.width,frame.height,frame.rgba);
  },
});
```

The host supplies the drawing functions. Text frames have width and height in cells, CP437 byte values in `bytes`, 24-bit RGB in `fg` and `bg`, per-cell `flags` (bit 0 blink, bit 1 font bank B), and zero-based `cursor` coordinates `row`, `col` and `visible`. Map the low control positions to printable glyphs using the table in `scripts/console-tty.js`. A changed VGA font adds `font.height` and one or two 8192-byte bitmaps `font.a` and `font.b`. Each glyph has a 32-byte stride, most significant bit on the left. Graphics have four bytes per pixel in RGBA order.

- `guest.key('A')` taps a US keyboard position. Names include enter, escape, arrows, pageup, pagedown and the function keys. Pass `{ctrl:true}`, `{shift:true}` or `{alt:true}` for modifiers. Use `{down:true}` and `{down:false}` for held keys.
- `guest.pointer({dx,dy,left,middle,right,wheel})` sends relative PS/2 movement in screen coordinates and the current button state. A DOS application needs its own mouse support or a compatible driver installed by the operator.
- `guest.setFPS(n)` selects 1–30 frames per second. Only one frame can await a host acknowledgement. Keep callbacks synchronous and brief.
- `await guest.inspect()` returns printable rows, a graphics preview or null. Authorize this separately from joining a game. The screen can contain private data.

## Idle programs

Many DOS programs wait for a key by calling INT 16h in a loop, which would hold a host CPU core per session. VGA sessions without sound load `D:\TAFIDLE.COM`. It halts the guest until the next interrupt after 64 empty key checks, but only when the host agrees that the checks ran back to back and that no new frame was captured for at least 300 ms. Keys, mouse packets and the 18.2 Hz clock wake it. The driver uses elapsed frames and instruction counts as a heuristic. Short bursts of work between polls can still look idle. Blocking key reads pass through unchanged.

Pass `idleKeys: false` if a program misbehaves, or `idleKeys: true` to use it in a session with `sound: true`. It does not help programs that hook IRQ 1, poll only the mouse or keep redrawing the screen while they wait. The reserved name `TAFIDLE.COM` must not appear in the caller's drop files.

`idleHalt` now defaults to 3, so a program that releases its time slice through INT 2Fh, AX=1680h also sleeps. It used to default to 1, which ignored that call. The setting is part of the boot disk, so run `npm run preboot` again, with and without `-- --video`. Both `startTafDos` and `startTafDesktop` accept `idleHalt` and `idleKeys`. Leave them unset when upgrading from the previous defaults. The loader verifies a suspended session against the full previous profile, including the original boot image, seed, account and access policy. A matching older guest continues without the new keyboard driver, even across another suspension. Exit normally to use the new defaults on the next launch.

A host that explicitly requires `idleKeys: true` cannot restore an older driverless guest. An explicit `idleHalt` must match the saved profile. New VGA checkpoints also bind the driver setting and its exact bytes. A mismatch preserves the pending image and reports an error.

## Presenting a frame

Import `paintDosCells` and `pixelsFor` from `./src/dos-render.mjs`. Your host owns the terminal screen, color mapping, queue and permissions. The runtime never needs a direct connection to a terminal.

```js
import { paintDosCells, pixelsFor } from './src/dos-render.mjs';

export function present(frame, { screen, caps, nearest16, sendPixels, flush }) {
  if (sendPixels && (frame.mode === 'graphics' || frame.font)) {
    const image = pixelsFor(frame);
    if (sendPixels(image)) return;
  }
  paintDosCells(screen, frame, caps, nearest16);
  flush();
}
```

Provide a screen with `cols`, `rows`, `clear()`, `hideCursor()`, `showCursor(row,col)` and `set(col,row,glyph,fg,bg,flags)`. Set `caps.color` to 16 and pass a function that maps a packed RGB value to a palette index for the ANSI baseline. Truecolor cell values carry the RGB flag at bit 24. The host encodes terminal output, including palette reduction for text cells, CP437 conversion, cursor state and blink.

| Tier | Presentation |
| --- | --- |
| ANSI 16 | Preserve text cells. For graphics, average four regions per cell, select a half-block orientation and map to the 16-color palette. |
| ANSI 256 | Preserve cell geometry and quantize colors in the terminal encoder. |
| Truecolor | Send full RGB foreground and background colors through the terminal encoder. |
| Pixel | `pixelsFor(frame)` returns bounded RGB565 pixels, width and height. Use a negotiated bitmap transport. Pass true as the second argument for a fixed 320×200 canvas. |

Use the original indices and palette for an indexed transport when available. Draw plain text or report the dimensions of a graphical frame for a text-only client. No image-to-text recognition is included. On a graphics downgrade, release prior bitmap resources before repainting with cells. When resuming, renegotiate from the new connection and send a full first frame. Never reuse the previous connection's bitmap reference.

The test program in `test/video.S` sets BIOS text mode, writes directly to B800h, reads keys through INT 16h, draws in mode 13h and installs a custom font. `test/mouse.S` checks real PS/2 packets. These probes exercise the device paths. Check individual games, drivers and timing-sensitive demos separately.

## Draw by instruction (experiment)

`run(options, port, tap)` in `src/worker.js` takes an optional tap, for a host that runs a guest in its own process. `tap.frame(frame, vm)` gets each captured frame before it is serialized, and `tap.fm(register, value)` gets each AdLib write. Answer every frame with `port.emit('message', {videoAck: true})`. Without a tap nothing changes, and `startTafDos` does not use one.

`play-taf-dos.mjs` in TAF-Retro, under `experiments/dos-stream` on `experimental/nes-stream`, uses this to send a program as drawing commands and notes.
