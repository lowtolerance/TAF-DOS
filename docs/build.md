# Building the DOS guest

The same two DOS files work on Windows and Linux hosts. Cross-compile once on x86-64 Ubuntu 24.04 or a comparable WSL2 installation. Use Node 24 or 26, bash, Git, curl, dpkg-deb, xz, zstd, GNU make, GCC, the normal C headers and utilities, and the GMP, MPC and MPFR runtime libraries. The Ubuntu GitHub Actions image supplies them. On a minimal Ubuntu installation the relevant packages include `build-essential git curl ca-certificates dpkg xz-utils zstd libgmp10 libmpc3 libmpfr6`.

Run the following in a clean TAF-DOS checkout, with no guests running.

```sh
npm ci
out=$(mktemp -d)
bash scripts/build-freedos.sh "$out"
node scripts/setup.js --from "$out"
TAF_DOS_REQUIRE_SOURCE=1 npm test
```

To use the build on Windows, transfer only `boot.img` and `HIMEMX.EXE` from this output folder to an empty folder there. In the same TAF-DOS revision on Windows run the following in PowerShell, with the transfer folder substituted as needed.

```powershell
npm ci
node scripts/setup.js --from .\guest-output
$env:TAF_DOS_REQUIRE_SOURCE = '1'
npm test
```

The build script runs in a disposable directory without installing packages on the host. It checks the Git commits in [sources.lock](../build/sources.lock), matches the country and SYS submodules to the kernel commit, and verifies the Debian package digests in [toolchain.lock](../build/toolchain.lock) before extraction. Set `TAF_DOS_TOOL_CACHE` to a private persistent directory to keep verified compiler packages. They are read back by SHA-256 filename and verified every run. Keep a copy if an upstream package repository rotates an old version out. The script still needs the upstream Git sources.

## What gets built

| Component | Source | Build choice |
| --- | --- | --- |
| Kernel 2046 | [FDOS/kernel](https://github.com/FDOS/kernel/tree/85888ad9f63c88533aeb15fc448956b068a15bce) and [FDOS/country](https://github.com/FDOS/country/tree/006d3bd708d852a564d1b6aeea291d33f1bc2694) | 386, FAT12/16, DOS 6.22 compatibility, uncompressed |
| FAT12 boot sector | [FDOS/sys](https://github.com/FDOS/sys/tree/02a776d0b761325592f41b4649cf8716cfffeefb) | NASM, 1.44 MiB geometry |
| COMMAND.COM 0.87 | [FDOS/freecom](https://github.com/FDOS/freecom/tree/352c845032584fbda68ba7dd7df36b46c6b74f3c) | English, XMS swap, GCC IA16 |
| HIMEMX.EXE 3.40 | [HimemX](https://github.com/Baron-von-Riedesel/HimemX/tree/bbaf6b8951cdac785f1f4e9b67c25439c5bf8e75) | Standard allocation strategy, assembled by [JWasm](https://github.com/Baron-von-Riedesel/JWasm/tree/b2d472062b3f588060b94ac21507558f62791e02) built from source |

The script renames FreeCOM's private file-position truncate helper to avoid a declaration conflict with newlib. It replaces three build-time dates with source identifiers. The FreeCOM patch propagates command failures through CALL and rejects missing commands, empty executables and malformed MZ headers so a failed maintenance job cannot report success for those cases. The image contains the assembled boot sector, both FATs, KERNEL.SYS and COMMAND.COM. The runtime constructs a separate floppy for each caller, loads the selected configuration and resident tools, and includes the XMS driver only when enabled. The caller-specific launch script runs from the private D drive. It never boots the FreeDOS installer. The v86 engine, SeaBIOS and VGA BIOS are separate pinned dependencies.

## Checking a change

[Source hashes](../src/source-hashes.js) are checked before writing either output and again by provisioning. A mismatch stops the build. Verify upstream changes and tool versions, investigate any unexpected bytes, compare independent clean rebuilds and review the new pins together. Do not regenerate hashes automatically during installation. Test boot, XMS allocation, serial I/O, shared files and reconnects before changing the default.

For upstream terms and notices see kernel COPYING, country LICENSE, SYS LICENSE, FreeCOM license and HimemX Readme.txt at the revisions above. Retain corresponding sources, local changes, build instructions and notices if packaging a guest for distribution.
