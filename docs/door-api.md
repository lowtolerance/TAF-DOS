# Writing a TAF-DOS door

TAFAPI is an optional real-mode service for new DOS programs. Existing games still use their normal serial port, FOSSIL and drop files. By default the launcher puts TAFAPI.COM on the private D drive and installs it only for opted-in calls. The interrupt chains unrelated requests, including the SHARE probe. Offline maintenance has no caller API.

For a boot-time driver, host grants, network and session status, private clipboard calls D611 through D614, and reusable language bindings, see the [D12 SDK](sdk.md).

## Start with a read-only door

To try the example without a DOS compiler, extract the bundled assembly example from the TAF-DOS directory.

```sh
node --input-type=module -e "import {writeFileSync} from 'node:fs'; import {apiHello} from './test/door-api-hello.js'; writeFileSync('HELLO.COM',apiHello,{flag:'wx'})"
```

To build [hello.S](../examples/hello.S) from source instead, use GNU binutils in the same directory.

```sh
as --32 examples/hello.S -o hello.o
ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start hello.o -o HELLO.COM
```

Install the executable in a disposable directory, point `command` to `HELLO.COM` and supply an optional host callback. The example requests identity and falls back if it is unavailable. The same example is provided in [Turbo Pascal](../examples/hello.pas), [Microsoft QuickBASIC](../examples/hello.bas) and [Turbo C](../examples/hello.c). The assembly example is covered by the guest tests.

## Interrupt contract, version 1.0

Probe with `INT 2Fh` using `AX=D600h` and `BX=4154h`. Continue only if the interrupt returns `AX=D6FFh` and `CX=0100h`. The probe is local. It does not grant any permission.

For every subsequent call set the following registers and execute `INT 2Fh`.

| Register | On entry | On return |
| --- | --- | --- |
| AX | Function from the table below, in hexadecimal | Status, with zero for success |
| BX | 4154h | Preserved |
| DS:SI | Request bytes, ignored for an empty request | Preserved |
| CX | Request length in bytes, 0 to 8196 | Response length in bytes, zero on error |
| ES:DI | Response buffer, ignored for zero capacity | Preserved |
| DX | Response capacity in bytes, 0 to 1024 | Preserved |

No carry-flag convention is required. Supply buffers in conventional RAM, above the BIOS data area, below video memory and outside the interrupt stack. A buffer cannot wrap a segment. The input is copied before the response is written, so a single buffer can be reused. Use zero input length for an empty request and zero capacity for a command with no response. There is no trailing NUL, dollar sign or line ending. Use ASCII for commands, unsigned decimal numbers and keys. Human text is CP437. Send plain text without terminal controls, pipe or @X color codes.

| AX | Grant | Input | Success response |
| --- | --- | --- | --- |
| D601 | Always available in an active API session | Empty | Comma-separated API permissions |
| D602 | identity | Empty | `user-number node handle` |
| D603 | time | Empty | Whole seconds remaining, bounded by the board and door deadlines |
| D604 | online | Previous node, starting with `0` | Next `node handle` in numeric order |
| D605 | messages | `node message`, up to 120 message bytes | Empty |
| D606 | messages | Empty | Next `sender-node message`, removed on successful receipt |
| D607 | storage | Key | The stored bytes |
| D608 | storage | `key=` followed by 0 to 512 arbitrary bytes | Empty |
| D609 | notify | 1 to 80 text bytes | Empty. The caller sees a notice labeled with the door ID. |
| D60A | scores | Score from 0 to 999999999 | Empty. Keeps one best score per account on the top-ten board. |
| D60B | scores | Rank from 1 to 10 | `score handle` |
| D60C | achievements | Operator-approved achievement ID | Empty. Records the award for this caller only. |
| D60D | achievements | Empty | This caller's currently approved award IDs, comma separated |
| D60E | graphics | Packed 16-color picture described below | Empty |
| D60F | audio | PCM block described below | Empty |
| D610 | links | Exact approved `/doors` or `/doors/id` path | The authorized path. The host must ask the caller before navigating. |

The response formats above describe a compatible host. The embedding application implements the operations and grants. A guest must handle denied or unsupported calls. Do not authorize a caller from guest input.

### Optional media

Add `graphics` with `display: 'vga'` for pictures. Send two little-endian unsigned words, width then height, each 1 to 128. Follow with exactly `ceil(width * height / 2)` bytes of PC 16-color RGBI indices. Pixels run left to right then top to bottom, first pixel in the high nibble, with no row padding. Index 6 is brown. The final low nibble is ignored for an odd pixel count. The board converts the image to RGBA before passing it to TAF. A 2 by 1 brown-and-white picture is `02 00 01 00 6F`.

Add `audio` with `sound: true` for audio. Supply 1 to 2048 signed 16-bit samples, mono at 22050 Hz, little endian. The caller must have a compatible web audio session and allow sound. Space blocks by their playback duration. A grant does not guarantee that the current display or sound transport is available. Handle denial, backpressure and unavailable media by continuing without that effect. Normal serial doors still need COM1 output for startup.

### Status and limits

| AX | Meaning |
| --- | --- |
| 0 | Success |
| 1 | Unknown function |
| 2 | Permission denied, disabled capability or expired caller |
| 3 | Invalid argument, length, text or address |
| 4 | Response buffer too small. No partial result. |
| 5 | Unavailable, missing key, end of list, empty inbox or unsupported presentation |
| 6 | Rate limit or quota reached |
| 7 | Host service failed. No host diagnostic is exposed. |

The dispatcher allows a burst of 64 calls and replenishes 64 calls per second. The host is responsible for per-operation limits and authorization. Check AX after every call. Do not automatically replay a write after an uncertain result.

## Embedding TAF-DOS

Pass an optional synchronous `doorApi({op, data, capacity})` callback to `startTafDos`. It runs in the parent process. The guest receives only the enabled flag, the driver and replies. The callback gets a copied Buffer, the response capacity and one of these operation names, in function order

```js
['permissions', 'identity', 'time', 'online', 'send', 'receive', 'get', 'put',
 'notify', 'score', 'leader', 'award', 'achievements', 'bitmap', 'audio', 'link']
```

Return `{status:0, data:Buffer.from('time', 'ascii')}` for a permissions query in a time-only implementation, or `{status:2}` to deny a call. Enforce caller authorization, payload semantics, output capacity before destructive reads, and quotas inside the host adapter. An untrusted guest can issue direct port writes. Treat all input as untrusted even when the driver is present. Keep secrets, paths and authorization decisions on the host. Avoid blocking work in the callback. Only the emulator worker waits for the reply.

Rebuild and verify the DOS binaries with `node scripts/door-api-build.mjs` and `node scripts/door-api-build.mjs --check`. Run `node --test test/door-api.test.js` after TAF-DOS setup.
