# D13 · Local DOS application catalog

Use a trusted, offline collection of DOS software. A package names one
entry point and the files needed to run it. A sysop reviews each change.
Callers can browse and launch installed applications without managing
the collection.

## Try it

After [setup](../README.md#get-started), run `npm run demo:catalog` in
an ANSI terminal. It installs three original example packages under a
temporary directory and removes the directory on exit.

1. Press **/**, type **run**, then press **Enter** to keep the filter.
2. Press **Enter** to read package details and **Enter** again to play.
3. Choose **2**, then **1** to bring the boat home. Press **Q** to return.
4. **Esc** clears the filter. Select Caller Report to see TAF.COM without
   a granted SDK session. Night Ledger is a searchable catalog entry
   containing a short ferry handbook.

The browser starts at 40×14. Arrow keys move or scroll, **Alt + arrows**
pan oversized text screens, **F12** stops a guest and **Q** leaves the
browser. The standalone browser admits VGA scratch apps only, grants no
host privileges and stops a guest after ten minutes. For a plain listing,
set `NO_COLOR` or redirect output. Serial and private-disk apps need a
host session.

## Build a package

Create a dedicated staging directory containing a DOS batch file
`HELLO.BAT` with CRLF line endings and the following `app.json`.

```json
{
  "manifest": {
    "schema": 1,
    "id": "harbor.hello",
    "version": "1.0.0",
    "title": "Hello Harbor",
    "description": "A short greeting from the pier.",
    "author": "Harbor Radio",
    "entry": "HELLO.BAT",
    "display": "vga",
    "storage": "scratch",
    "grants": []
  },
  "files": ["HELLO.BAT"]
}
```

```bat
@echo off
echo Hello Harbor
pause
```

With existing directories named `stage` and `incoming`, run these
commands from the repository root. Use a new, dedicated directory for
the catalog. The output file must be new.

```sh
node scripts/catalog.mjs pack stage/app.json incoming/hello.tafdos
node scripts/catalog.mjs inspect incoming/hello.tafdos
node scripts/catalog.mjs discover my-catalog incoming
node scripts/catalog.mjs plan my-catalog incoming/hello.tafdos
```

Only explicitly listed files are packed, relative to the descriptor.
Use slash-separated DOS 8.3 components made of letters, digits, hyphens
and underscores. Use the exact source case on case-sensitive systems.
Paths normalize to uppercase. Links, traversal, device names, ambiguous
FAT names, noncanonical headers and files that do not fit the disk fail
validation. The entry must be a nonempty BAT, COM or EXE file, at most
60 characters including its path.

- IDs have at least two lowercase dotted labels and at most 48 characters.
  Each label starts with a letter. Use letters, digits and internal hyphens.
- Versions use three decimal components from 0 through 65535 without
  redundant leading zeros. Title, description and author are trimmed,
  printable ASCII up to 48, 240 and 64 characters respectively.
- Display is `vga` or `serial`. Storage is `scratch` or `private`.
  Optional `xms` and `fossil` flags default to false. Optional `grants`
  lists requested [D12 permissions](sdk.md) and defaults to empty.
- An archive holds up to 4,096 files, 32 MiB of payload and a 1 MiB index,
  subject to the guest disk layout. Discovery reads up to 128 .tafdos
  files from one local directory. A catalog tracks up to 128 identities,
  including removed apps, in a registry of at most 1 MiB.

## Review and activate

Check the full SHA-256 against a trusted independent source, verify
redistribution rights, review all files and look at the old and new
profiles, added grants and removed grants. A checksum detects corruption.
It cannot establish who wrote an application or whether it is safe to run.
Only admit trusted DOS programs. Keep the catalog, its parent directories
and staging files under operator control. Stop writers while packing.

Replace `REVIEW_ID` below with the 64-character `reviewId` printed by
the plan. Each operation has its own review. Previewing or installing
a package never runs guest code. A changed root, candidate or catalog
revision makes the review stale.

```sh
node scripts/catalog.mjs install my-catalog incoming/hello.tafdos REVIEW_ID
node scripts/catalog.mjs list my-catalog hello
node scripts/catalog.mjs browse my-catalog
node scripts/catalog.mjs remove my-catalog harbor.hello
node scripts/catalog.mjs remove my-catalog harbor.hello REVIEW_ID
node scripts/catalog.mjs rollback my-catalog harbor.hello
node scripts/catalog.mjs rollback my-catalog harbor.hello REVIEW_ID
```

An update uses the same plan and install commands with a higher version.
Every known version stays bound to its original digest. Discovery reports
`available`, `installed`, `older`, `update` or `conflict`. An install
writes the immutable archive before switching the active pointer by atomic
registry rename. A running VM continues with its old files. Rollback swaps
the active and previous versions. Immediately after removal, rollback
restores the removed version. Removal keeps archives and private saves.
There is no automatic migration or garbage collection.

A single `.writer` directory excludes concurrent commits. On an abandoned
lock stop all writers, back up the store, verify the registry and packages
and confirm no writer is active before removing the empty lock directory.
Keep package storage separate from incoming files, writable shares and
shared-world games.

## Host integration

```js
import {createDosCatalog} from '@lowtolerance/taf-dos';

const catalog = createDosCatalog({root: catalogPath});
const selected = catalog.list('hello')[0];
// Authenticate, authorize and confirm this exact selection in the host.
const guest = catalog.launch(selected.manifest.id, {
  expected: selected.sha256,
  onFrame: paint,
  owner: account.id,
  generation: String(account.createdAt)
});
await guest.done;
```

Use `onData` for serial output. A stale digest fails at launch. Supply
`api: {grants, handler, signal}` only after rechecking the host's current
grant policy, including after rollback. The allowed set must be a subset
of the manifest. Omission leaves the guest offline. The catalog passes no
network room, shared save path or arbitrary launch command from the package.

For private storage, supply an authenticated positive integer owner and
a stable, nonempty account generation. [Private disks](virtual-disk.md)
are separated by package digest and account. Rollback reopens the earlier
disk. A disk can retain guest changes to executables as well as documents.
The digest authenticates the original seed only. Use scratch storage when
every launch must start from that seed.

## D14 launch settings

`catalog.launch` now tries a matching clean boot snapshot by default.
It can still cold boot without a snapshot. A session with the TAF.SYS
driver boots from its own configuration. Pass `warmBoot: false` to force a
cold boot. The low-level `startTafDos` function still defaults to cold.

For timing problems, try `idleKeys: false` to disable keyboard polling
sleep. If the application depends on the older FreeDOS time-slice
setting, try `idleHalt: 1`. These are host launch options. See the
[upgrade notes](video.md) before restoring an old session.

## File format

Version 1 starts with bytes `54 41 46 44 4f 53 1a 01`, followed by a
four-byte little-endian header length, the canonical UTF-8 JSON object
`{manifest, files}`, then the file bytes in uppercase path order. File
records carry path, size and SHA-256. A final 32-byte SHA-256 covers all
preceding bytes. The digest used by the catalog covers the complete file,
including that trailer. The public helpers `packDosPackage` and
`inspectDosPackage` produce and inspect this format.

## D17 display profiles

VGA packages can include an optional [enhancement profile](enhancement.md) in the manifest. Review its screen matches, extracted lines and key labels with each release.
