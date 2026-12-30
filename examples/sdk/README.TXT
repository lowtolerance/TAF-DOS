TAF-DOS    Guest developer kit    INT 2Fh    API 1.0
=====================================================

Start with TAF.COM in a disposable TAF-DOS guest. It displays a caller
report and exits. It makes no changes and never reads clipboard contents.
Run it without an API to see Offline. Use a synthetic caller in development.
For a serial door, run TAF.COM /S to mirror output to COM1. Never use /S
with a modem or a cable. Your caller report could go to the peer.

Only load TAF.SYS inside TAF-DOS with a host doorApi binding. Do not put
it on physical hardware or install it on your own boot disk. The driver
uses a private emulated port. Set apiDriver to 'sys' in the host launcher
to load it at boot. The default binding installs TAFAPI.COM instead.
Use just one driver. Let the host manage installation and permissions.

Building the examples
---------------------
Run the following commands in the kit directory. Use separate working
copies for the high-level examples because their output names overlap.

GNU binutils for x86
  as --32 DEMO.S -o DEMO.O
  ld -m elf_i386 -Ttext=0x100 --oformat=binary -e start DEMO.O -o TAF.COM

Turbo C for 16-bit DOS
  TCC DEMO.C

Turbo Pascal 6 or 7
  TPC /M DEMO.PAS

Microsoft QuickBASIC 4.5
  QB /L QB DEMO.BAS
  Supply QB.BI through INCLUDE. The program includes TAF.BI and TAF.BAS.

DEMO.S builds the full report. The other examples show a single identity
read with a fallback. Compilers and vendor libraries are separate.

Writing a door
--------------
Use TAF.INC, TAF.H, TAF.PAS or the two BASIC files in your program.
The wrappers probe AX=D600h, BX=4154h and require AX=D6FFh, CX=0100h.
A successful probe identifies the API version. Check every call's status.
For assembly use taf_call TAF_USER after setting up the buffers below.

  AX      Function D601h through D614h. Returns status.
  BX      4154h. The wrapper supplies this signature.
  DS:SI   Input address. CX is input size from 0 to 8196 bytes.
  ES:DI   Output address. DX is capacity from 0 to 1024 bytes.
  CX      Bytes returned on success. Zero on error.

Use conventional memory outside the interrupt stack. Do not wrap a 64 KiB
segment. A zero length ignores that pointer. Use explicit counts even when
the payload contains zero bytes. Text is CP437 without a trailing NUL.
Treat responses as data, strip controls and never replay uncertain writes.

  0 Success           1 Unknown function    2 Denied        3 Invalid
  4 Buffer too small  5 Unavailable         6 Rate limited  7 Failed

D601h lists grants. D602h identifies the caller and D603h reports seconds
remaining. D611h and D612h describe the virtual network and guest session.
D613h and D614h access a private, per-guest text buffer when authorized.
Consult docs/door-api.md and docs/sdk.md in TAF-DOS for the full contract.
