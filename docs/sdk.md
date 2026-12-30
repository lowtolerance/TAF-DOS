# D12 · TAF.SYS and the DOS development kit

Run a DOS application against a host-selected set of services. A new
FreeDOS boot can load the optional 386 real-mode character device
`TAF.SYS`. The existing `TAFAPI.COM` installer remains the default for
API-enabled doors. Both drivers use the [same interrupt contract](door-api.md).
With no host adapter the normal boot has neither driver.

## Run the example

After the [standard setup](../README.md#get-started), try
`npm run demo:sdk`. A temporary guest boots with the device driver.
`TAF.COM /S` prints a report for a synthetic caller, including the
real D11 virtual network binding and guest display profile. It uses
no live board, real caller, modem, external service or host clipboard.
The demo removes the guest directory on exit.

To make a standalone DOS kit, run `npm run sdk -- ../TAFKIT`. This
creates a new directory with 8.3 names, CRLF sources, a quick start,
the two drivers and the compiled report. Generation needs Node only.
It refuses to reuse an existing directory. No DOS image, compiler,
BIOS, user profile or game is bundled.

| Language | Binding | Example |
| --- | --- | --- |
| 386 assembly, GNU binutils | TAF.INC | DEMO.S builds TAF.COM |
| Turbo C | TAF.H | DEMO.C |
| Turbo Pascal 6/7 | TAF.PAS | DEMO.PAS |
| QuickBASIC 4.5 | TAF.BI and TAF.BAS | DEMO.BAS |

All four bindings expose the same 20 calls. See the kit's README.TXT
for build commands. The assembly example uses the console by default.
Use `/S` only for a dedicated serial door. COM1 may be connected to
another guest. Never send the caller report over a modem or cable.
The sample sanitizes control bytes and does not read private text buffers.

## Bind a guest

```js
import {createDosApi,createDosNetwork,startTafDos} from './src/index.js';

const room = createDosNetwork({network:8});
const grant = new AbortController();
const doorApi = createDosApi({
  grants:['identity','network','session'],
  signal:grant.signal,
  handler({op,data}) {
    if (op!=='identity' || data.length) return {status:3};
    return {status:0,data:Buffer.from('42 3 Harbor')};
  }
});
try {
  const guest = startTafDos({
    directory:'../TAFKIT',command:'TAF.COM /S',apiDriver:'sys',doorApi,
    network:room.port({node:3,ipx:true})
  }, chunk=>consumeCP437(chunk));
  const timer = setTimeout(()=>guest.kill(),30000);
  try {
    const error = await guest.done;
    if (error) throw Error(error);
  } finally { clearTimeout(timer); }
} finally {
  grant.abort();
  room.close();
}
```

Use your terminal's CP437 renderer for `consumeCP437`. Work from a
disposable copy of the kit when modifying it. See the
[complete runnable example](../scripts/sdk-demo.mjs).

The host boot profile writes `DEVICE=A:\TAF.SYS` into a private boot
image, checks for the `TAF$` marker, and skips warm restoration.
Do not install it on physical hardware or use both installers. It
communicates through an emulated port. The marker provides presence
detection only. Programs call INT 2Fh. Other interrupts chain through
to FreeDOS, IPX or the shared drive redirector. Maintenance and suspend
remain unavailable with live API bindings.

## Grants and revocation

Create one profile per authenticated caller. Its grant list is copied
and starts empty. Only the host knows which caller and account are
active. A guest cannot supply a host identity or select another VM.
A raw legacy callback retains its original 16 calls. A profile made
with `createDosApi` also implements the four calls below. The local
D600 probe remains version 0100h. Always check permissions and status.

| AX | Grant | Input | Result |
| --- | --- | --- | --- |
| D611 | network | Empty | Decimal virtual network and node, IPX flag and serial mode, e.g. `net=8 node=3 ipx=1 serial=off`. Status 5 when disconnected. |
| D612 | session | Empty | Driver, display, sound and FOSSIL flags, e.g. `driver=sys display=vga sound=0 fossil=0`. |
| D613 | clipboard-read | Empty | Private CP437 text. Status 5 if empty. |
| D614 | clipboard-write | 0–512 bytes of single-line CP437 text | Replaces the private buffer. Empty input clears it. No output. |

The guest text buffer is initialized from an optional host-supplied
`clipboard` byte array. Each launch gets its own copy. Control characters
and DEL are rejected. Nothing accesses the operating system clipboard.
Network status never includes a dial number or remote address.
Use D11's IPX or UART interfaces for actual data transfer.

D601 returns a comma-separated list of grants. For D602 through D610,
the profile checks the matching [grant](door-api.md) before calling
the synchronous host handler. A missing handler returns status 5.
The host still validates each payload, enforces account scope and
approves side effects. Graphics, audio, messaging, storage and board
services require matching host support. Aborting the profile signal
denies further requests including discovery. It does not undo a completed
write, disconnect D11 networking or terminate the VM. Close those
resources separately at logout.

## Reproduce the checks

Run `node scripts/taf-sys-build.mjs --check`,
`node scripts/door-api-build.mjs --check` and
`node scripts/sdk-build.mjs --check` with GNU x86 binutils. Run
`node --test "test/sdk*.test.js" test/taf-sys.test.js` after provisioning.
The optional `node scripts/sdk-tiers.mjs` exercises a real report over
in-memory TAF transports. A test program changes a guest glyph so pixel
delivery can be compared with native text. The tests check assembly
binaries and compare numeric declarations in all four languages.
Native C, Pascal and BASIC compiler validation remains separate.
