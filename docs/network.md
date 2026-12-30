# D11 · Local DOS networking

Give two DOS programs a virtual null-modem cable, let a terminal dial a
virtual BBS, or run an IPX application in a private room. Networking is
off until the host supplies a port to `startTafDos`. Ordinary COM1 doors
keep their existing behavior.

A room lives in one Node.js host process. Each VM still runs in its own
worker process. The switch opens no TCP or UDP sockets, sends no external
traffic and exposes no Ethernet adapter, physical serial device or phone
line. Two rooms are independent even when their numbers and IPX addresses
match. Keep each group of authorized players in its own room. Treat DOS
data as untrusted bytes and keep host callbacks local.

## Choose a port

Complete [setup](../README.md#get-started). Import `createDosNetwork` and
`startTafDos` from the standalone package or from `./src/index.js` in a
checkout. Call `createDosNetwork({network: 1, limit: 16})` once per group.
Both settings are optional. The limit is 2–32 bound guests. Network and
node IDs are integers from 1 to 0xfffffffe. Each active node must be unique
within the room.

| Port passed as `network` | Guest interface |
| --- | --- |
| `room.port({node: 1, serial: 'cable', peer: 2})` | COM1 wired to node 2, which must point back to node 1 |
| `room.port({node: 1, serial: 'modem', number: '1001'})` | COM1 modem with a local dial number |
| `room.port({node: 1, ipx: true})` | IPX driver with either serial or VGA display |
| `room.port({node: 1, serial: 'modem', number: '1001', ipx: true})` | Both interfaces on one VGA guest |

The host allocates a fresh opaque token for each launch. Binding occurs at
launch and consumes the token. A copied object cannot bind. Both COM1
links require `display: 'vga'` and a synchronous `onFrame`. Use
[TAF-VGA](video.md) for the screen, starting with ANSI 16 and CP437, and
[guest input](input.md) for the keyboard. A linked COM1 carries peer
bytes exclusively. The host's `guest.write()` is ignored and the terminal
data callback receives no UART traffic. IPX alone leaves COM1 available
for a conventional serial door.

## Wire two programs

The following host function expects a trusted installation containing
`LINK.EXE` and two host seats. Each seat provides `draw(frame)` and
`attach(guest)`. Attach routes its own caller's input to that guest and
returns a function to detach input. Each player gets a separate scratch C
drive from the same seed. Configure the DOS programs for a direct COM1
connection and wait for both programs to be ready before sending data.

```js
import {createDosNetwork, startTafDos} from './src/index.js';

export async function runPair(directory, seats) {
  const room = createDosNetwork({limit: 2});
  const guests = [], detach = [];
  const stop = () => guests.forEach(guest => guest.kill());
  const timer = setTimeout(stop, 15 * 60_000);
  try {
    for (const node of [1, 2]) {
      const seat = seats[node - 1];
      const guest = startTafDos({
        directory, command: 'LINK.EXE', warmBoot: true,
        virtualDisk: {mode: 'scratch'},
        display: 'vga', onFrame: frame => seat.draw(frame),
        network: room.port({node, serial: 'cable', peer: 3 - node})
      });
      guests.push(guest);
      detach.push(seat.attach(guest));
      guest.done.then(error => { if (error) stop(); });
    }
    const results = await Promise.all(guests.map(guest => guest.done));
    const error = results.find(Boolean);
    if (error) throw Error(error);
    return room.stats();
  } finally {
    clearTimeout(timer);
    room.close();
    stop();
    await Promise.all(guests.map(guest => guest.done));
    for (const release of detach) release();
  }
}
```

Carrier rises when both reciprocal endpoints are active and falls when
one leaves. Bytes sent before the peer connects are lost. Use the guest's
carrier check and an application-level handshake. A host launch phase alone
does not establish that the other program is listening.

## Dial a modem

To try two modems, change the port in the pair above to
`room.port({node, serial: 'modem', number: node === 1 ? '1001' : '2002'})`
and use programs that understand modems. Numbers are unique
strings of 1–16 digits within the room. Leading zeros count. In node 1's
terminal enter `ATDT2002`. Node 2 sees `RING` and can answer with `ATA`.
Both sides see `CONNECT 38400` and switch to binary data. This result reports
a virtual connection. It does not guarantee a physical line rate.

Send ASCII commands terminated with carriage return. Command lines are
limited to 128 characters. Use either 0 or 1 where the table shows 0/1.

| Command | Effect |
| --- | --- |
| `AT`, `ATZ`, `AT&F` | Check the modem, reset or restore defaults |
| `ATD`, `ATDT`, `ATDP` followed by digits | Dial a room number. Unknown numbers return `NO CARRIER`. An occupied line returns `BUSY` |
| `ATA`, `ATS0=0` through `ATS0=8` | Answer, disable auto-answer or answer after 1–8 rings |
| `ATE0/1`, `ATV0/1`, `ATQ0/1` | Set echo, numeric/verbose results and quiet mode |
| `AT&D0`, `AT&D2` | Ignore DTR drops or hang up on a drop (default) |
| `ATO`, `ATH` | Return to data mode or hang up |

To escape from data mode, leave the transmit line silent for at least one
second, send `+++` without Enter and wait another full second before typing
a command. An unanswered call ends after eight rings.

### Offer a small virtual BBS

Register this service in the same host process before launching the
dialing guest. A terminal configured with a modem port can dial `ATDT4242`.
The board answers immediately and handles single-byte choices, including
multiple choices in one input chunk.

```js
export function attachBoard(room) {
  return room.listen('4242', ({node, write, hangup, signal}) => {
    const print = text => write(Buffer.from(text, 'ascii'));
    const deadline = setTimeout(hangup, 60_000);
    signal.addEventListener('abort', () => clearTimeout(deadline), {once: true});
    if (!print('Welcome, node ' + node + '!\r\n[B]ulletin  [Q]uit\r\n')) hangup();
    return bytes => {
      for (const ch of bytes) {
        if (signal.aborted) return;
        if (ch === 81 || ch === 113) return hangup();
        if (ch === 66 || ch === 98) {
          if (!print('Club meeting Friday at 8.\r\n')) return hangup();
        }
      }
    };
  });
}
```

Keep the returned function and call it to retire the number and end any
active call. Register listeners before admitting guests. Registration
requires fewer than 64 occupied numbers. Each number serves one caller
at a time. The acceptance
callback must synchronously return a byte handler. A throw from either
callback ends the call. Each `write` takes a Uint8Array of at most 2,048
bytes and returns whether the modem accepted it. On hangup the signal
aborts and old callbacks lose access to the line. Never use a node ID as
a substitute for authenticating a caller.

## IPX datagrams

Use `room.port({node, ipx: true})` on each participant. The worker loads
`D:\TAFIPX.COM` before launching the program. Use the normal IPX mode of
a trusted DOS program. For a custom real-mode client, call INT 2Fh with
AX=7A00h. AL=FFh returns the far entry point in ES:DI. Save that pointer
and set up the registers for each far call. Direct INT 7Ah is also available.

| BX (hex) | Operation |
| --- | --- |
| 0000, 0001 | Open or close the network-order socket in DX. Open with DX=0 for a dynamic socket. AL=0 indicates success |
| 0002 | Resolve the 12-byte destination at ES:SI to a six-byte immediate address at ES:DI on this network |
| 0003, 0004, 0006 | Send, post a listen or cancel a pending listen using the ECB at ES:SI |
| 0008 | Write the four-byte network and six-byte node at ES:SI |
| 000A, 000B | Poll for callbacks or read the low 16 bits of the BIOS tick count in AX |

- The host stamps the network and source address. A node occupies the
  low four bytes of its six-byte address in big-endian order. Destination
  network zero selects the local room. Six FF bytes broadcast to all
  other active IPX nodes in the room. Directed packets use the target node.
- Open a socket and post a receive **before** the peer sends. IPX is
  connectionless. A missing listener loses a packet. A successful send
  does not acknowledge a matching receive. Add retries or acknowledgements
  in the DOS protocol when needed.
- Each VM supports 64 open sockets and 64 outstanding listens or callbacks.
  Use an event control block (ECB) in conventional memory. Offset 4 holds
  an optional far event service routine (ESR), 8 the in-use byte, 9 the
  completion code, 10 the network-order socket and 28 the six-byte immediate
  address. At 34 put the little-endian fragment count, followed at 36 by
  1–16 descriptors, each three little-endian words for offset, segment
  and length. Keep fragments disjoint. The first includes the full 30-byte
  IPX header. Total size is at most 576 bytes including that header.
- Leave the ECB and its buffers intact until in-use returns to zero.
  Completion codes are 00h for success, FCh for cancellation, FDh for
  malformed buffers and FEh for undeliverable work. The receive immediate
  address identifies the sender. Explicitly cancel unused listens and
  close sockets before exiting.
- The driver dispatches up to eight ESRs after an API call or on a BIOS
  tick. The handler enters with AL=FFh, ES:SI pointing to the ECB,
  interrupts disabled and a 1 KiB resident stack. Preserve the stack,
  avoid DOS calls, finish quickly and return with RETF. SPX, routing,
  timed events and IPX checksum calculation are outside this subset.

## Limits and teardown

Networking rejects maintenance and checkpoint profiles. This includes
the resumable [personal desktop](desktop.md). A clean warm boot is fine.
A network session cannot be suspended, migrated or restored. Choose
[drive persistence](virtual-disk.md) independently. Linking players
does not share a writable C drive.

The switch bounds outstanding messages and rate-limits each IPX sender
to a burst of 128 packets, replenishing 256 per second. It can drop
datagrams under load. Workers allow 32 outstanding sends. The host limits
messages to 64 per guest and stops forwarding IPX at 48. UART batches
carry up to 2,048 bytes, with up to 65,536 unread bytes per guest. A
connected UART queue overflow fails the guest. Drain input promptly.
`room.stats()` reports bound nodes, routed packets, copies forwarded,
drops and guest serial bytes. The `delivered` counter measures copies
forwarded by the switch. Only the receiving application can confirm a read.

On disconnect call `guest.drop()` to detach the port and lower carrier.
Allow the DOS program time to exit, then enforce a deadline with
`guest.kill()` if necessary. A forced stop risks unsaved changes.
`room.close()` disconnects every endpoint and listener and permanently
stops admission. It does not terminate guest processes. Hold all host
slots until the corresponding `guest.done` promises resolve.

## Repeat the checks

After provisioning the guest assets, run these from the project root.

```sh
node --test test/network.test.js test/ipx.test.js
node --test --test-concurrency=1 test/network-serial-live.test.js test/ipx-live.test.js
```

The serial probes transfer every byte value both ways over a cable and
a dialed connection. The IPX probes check driver absence without a grant,
fragmented broadcast and directed reply, source addresses and callbacks.
These are local FreeDOS probes. Compatibility with a specific program,
physical devices and external links requires separate evaluation.
