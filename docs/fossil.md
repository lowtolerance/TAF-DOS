# COM1 FOSSIL driver

Set `fossil: true` on a TAF-DOS session and select FOSSIL on COM1 in the door's own setup. The launcher installs `A:\FOSSIL.COM` in that caller's VM before executing the configured startup commands. Remove any other serial TSR from those commands. For doors using their own UART or BIOS routines, leave `fossil` off. Changing the backend setting alone cannot change which interface a game calls.

The driver's two 512-byte queues, IRQ4 handler and INT 14h service live in the DOS guest. COM1 connects to the same byte stream as direct UART doors. COM2 stays available for the supervisor. No character set translation takes place inside the driver. When the caller leaves, the host drops carrier. A waiting read then returns with AH bit 7 set if the receive queue is empty. A game should check DCD in AL bit 7 of function 03h and save before exiting.

## Programming a door

Use DX = 0 for COM1. Activate with AH = 04h, BX = 0. Expect AX = 1954h, BH = 5 and BL = 1Bh. Detect the resident handler without activation by checking for word 1954h six bytes into the INT 14h service routine.

The default line format is 38400 8N1. Set another virtual baud and line format with INT 14h, AH = 00h. Pass AL = E3h for 9600 8N1 or AL = 23h for 38400 8N1. The driver programs the UART divisor and line format, and reports the encoded value at offset 18 of the driver information block. The virtual baud setting does not throttle the host network.

| AH | Available functions |
| --- | --- |
| 00h–03h | Line format, blocking write, blocking read and status |
| 04h–07h | Activate, deactivate, DTR and tick information |
| 08h–0Ch | Flush, purge transmit, purge receive, nonblocking write and peek |
| 0Fh | Flow control. AL bit 0 honors XON/XOFF, bit 1 enables RTS/CTS and bit 3 sends XON/XOFF at high and low receive thresholds. All start off for binary transparency. |
| 10h | Control-C/K detection and transmitter inhibit |
| 18h–19h | Nonblocking block read and write. Pass ES:DI and CX. Advance by the count in AX and repeat on short transfers. |
| 1Ah–1Bh | Break control and bounded driver information |
| 1Ch–1Dh | Activation and deactivation aliases |

Blocking operations sleep until a UART or timer interrupt. A wait times out after about five seconds, or returns immediately if interrupts were masked by the caller. Deactivate before returning control to a direct UART program.

This driver implements the serial subset for BBS doors. Local keyboard and screen functions use BIOS services only. Avoid local keyboard waits on a headless guest. ANSI screen emulation, watchdog reboots, timer callback registration and driver extensions are outside this subset. The guest's RTS line and its software flow control requests depend on support at the other end.

## Build and test

Run `node scripts/fossil-build.mjs` from the project root with GNU binutils for i386 installed. Commit both generated JavaScript modules with their assembly sources. Use `node scripts/fossil-build.mjs --check` to verify they match. No assembler is needed at runtime.

With boot assets installed, run `node --test test/fossil.test.js`. A DOS probe verifies detection, UART divisors, status, DTR, buffer limits, CP437 and NUL bytes, flow control, queue wrap, carrier loss during a blocked read and direct output after deactivation. It does not require any third-party game.
