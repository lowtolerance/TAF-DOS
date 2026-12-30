# D10 · Personal FreeDOS desktop

The launcher, command prompt and file manager run inside FreeDOS. The 80×25 home screen uses CP437 and 16 colors. A DOS program can switch to graphics and back. The host can change its terminal renderer on the next visit, even while a program is suspended.

## Try it locally

Complete [setup](../README.md#get-started), then run this command in an interactive ANSI terminal. Use at least 80 columns and 25 rows for the whole screen.

```sh
node examples/desktop.mjs
```

The demo creates a dedicated folder called `.taf-dos-demo` in your home directory. It seeds a C drive with one guide and keeps the saved drive and suspended session in separate subdirectories. Keep each local user on a separate OS account. The demo refuses extra files in its seed folder. Use the host API below to provide your own applications.

1. Press **1** to open the guide, then press a key to return.
2. Press **C**. Enter `echo hello>NOTE.TXT`, then type `EXIT`.
3. Press **F**, highlight `NOTE.TXT` and press **V** to read it. Escape returns to the list.
4. Press **F11**. After the demo reports suspension, start it again. The same selection should be active.
5. Press **Esc**, then **Q**. Start again to confirm that the file survived a normal exit.

| Where | Key | Action |
| --- | --- | --- |
| Desktop | ↑ / ↓, Home / End, Enter | Select and open an item |
| Desktop | C, F, 1–9 | Open FreeCOM, Files or a configured application |
| Desktop | Q | Exit DOS and request a save |
| Prompt | EXIT | Return to the desktop |
| Files | Enter, Backspace | Enter a folder, run a program or read a file. Backspace goes up |
| Files | PgUp / PgDn, Home / End | Navigate a long directory |
| Files | V | Preview up to 4 KiB as text. Press a key for the next page or Esc to return |
| Files | M, C, R, D | Make a folder, copy a file, rename an entry or confirm deletion |
| Files | Esc | Return to the desktop |
| Anywhere | F11 | Suspend the running VM. Relaunch the same profile to resume |
| Anywhere | F12 | Stop the VM. Uncommitted changes can be lost. The local demo also accepts Ctrl+] |

Files works within C and accepts simple DOS 8.3 names using letters, digits, hyphen and underscore. Copy and rename use a new name in the same folder. A copy never replaces an existing file. Remove only empty folders. Use the prompt for commands such as moving a file between directories.

## Embed the desktop

Supply a trusted seed directory, separate absolute paths for the disk and session stores, a synchronous frame handler and an authenticated account. Recheck access before each launch. Use dedicated door and generation identifiers that remain stable across visits and change when an account is recycled.

```js
import { startTafDesktop } from './src/index.js';

export function openDesktop({ directory, disks, sessions, account, draw }) {
  const generation = String(account.createdAt);
  return startTafDesktop({
    directory, warmBoot: true, onFrame: draw,
    apps: [{ name: 'Editor', path: 'TOOLS/EDIT.EXE' }],
    virtualDisk: {
      mode: 'private', root: disks, door: 'desktop',
      owner: account.id, generation, quotaBytes: 32 * 1024 ** 2
    },
    checkpoint: {
      root: sessions,
      owner: JSON.stringify(['desktop', account.id, generation]),
      policy: [account.permissionsRevision]
    }
  });
}
```

The sample assumes `TOOLS/EDIT.EXE` exists in the seed. Use `apps: []` for just Files and the prompt. Each of up to nine shortcuts takes a printable ASCII name of 1–27 characters and a relative DOS path of up to 60 characters ending in COM, EXE or BAT. The launcher changes into the containing directory before starting a program. The temporary D drive holds the boot batch, launcher, file manager and optional [keyboard idle driver](video.md#idle-programs). It contains no caller drop files.

Forward keys through `guest.key(name, modifiers)`. F11 and F12 are reserved by this wrapper. Hosts may instead consume them and call `guest.suspend()` or `guest.kill()`. Release input on focus loss. Apply a host deadline and keep the admission slot until `await guest.done` resolves. A non-null result is an error. Only report suspension when the result is null and `guest.suspended` is true.

## Operational limits

- Restrict access to trusted users. A real shell gives callers control of their DOS environment, including programs on their writable C drive. Menu shortcuts do not restrict execution. Run the worker under a restricted OS account and apply host resource limits.
- The DOS free-space readout measures FAT clusters. The save limit applies to the entire stored sector delta, including metadata and deleted sectors. The default is 8 MiB and the example host requests 32 MiB. A full or heavily rewritten disk can exceed the save limit. A failed save preserves the previous committed drive. See [storage and offline recovery](virtual-disk.md).
- A suspended VM has a separate 160 MiB limit. A successful restore consumes the image. Changing the launcher, app list, policy, seed or disk can invalidate a suspended session. Drain callers before changing those inputs and back up both stores with the original seed. Retain seed timestamps and the host time zone. See [suspend and resume](resume.md).
- This profile is silent and excludes shared worlds, scratch drives, custom drop files, extra drives and the door API. Existing serial and VGA profiles continue to use `startTafDos`.

## Verify or rebuild

After provisioning, run `node --test test/desktop.test.js test/desktop-live.test.js`. With GNU x86 binutils, run `node scripts/desktop-build.mjs --check` and `node scripts/desktop-files-build.mjs --check`. Omit `--check` to rebuild the generated JavaScript from the two assembly sources.
