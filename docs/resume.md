# Suspend a private DOS session

D9 lets an authenticated caller return to a running private DOS program. The host can change the terminal size, palette and graphics transport between visits. Reopen the same guest display type. A VGA guest stays VGA even when the next caller connection only supports ANSI 16.

## Host integration

Start with a trusted installation and separate absolute paths for persistent disks and suspended sessions. Derive the identity and policy on the server after checking access. The following example takes the directory paths, authenticated caller, door settings and display callback from the host.

```js
import { startTafDos } from './src/index.js';

export function openEditor({ directory, diskStore, sessionStore, caller, draw }) {
  const generation = String(caller.createdAt);
  return startTafDos({
    directory, command: 'EDITOR.EXE', display: 'vga', warmBoot: true,
    onFrame: draw,
    virtualDisk: {
      mode: 'private', root: diskStore,
      owner: caller.id, generation, door: 'editor'
    },
    checkpoint: {
      root: sessionStore,
      owner: JSON.stringify(['editor', caller.id, generation]),
      policy: [caller.accessLevel, caller.permissionsRevision]
    }
  });
}
```

1. Wait for the connected phase. Route input to the guest. The host chooses a suspend key or button and consumes it locally.
2. Call `guest.suspend()`. A true result means the request was accepted. Keep the admission slot until `await guest.done` returns. Confirm a null error **and** `guest.suspended === true` before telling the caller that suspension succeeded.
3. Recheck the account, permissions and time limit before reopening the same profile. A restored guest reports `restored` then `connected`. Draw the first frame using the new terminal's current capabilities. A serial guest replays up to 64 KiB of prior COM1 output instead.
4. On a normal successful exit, the private drive writes its changes to the [per-caller save](virtual-disk.md). The suspended VM has already been consumed. An ordinary exit, forced stop or lost connection does not request a new checkpoint.

A checkpoint holds v86 memory and devices, the dirty C and D disks, and either the original text font or the serial history. The guest's original D drive still contains its old drop files. Enforce the current session deadline on the host. Releasing input before suspension prevents the old controller state from taking ownership of a new connection.

## Scope and failure behavior

Each private disk allows one active owner. Distinct callers can share a read-only seed installation. Scope the account generation to the board or conference as appropriate. Use stable identifiers and a small JSON policy. Changing the launch command, guest profile, seed, committed disk, quota, policy or storage location can invalidate a pending image. A failed check leaves it available for offline inspection. Never start a fresh fallback guest in response to a rejected checkpoint.

Use an isolated guest with sound disabled. Shared file brokers, maintenance, per-node file merging, scratch guests, the optional door API and extra drives cannot be combined with suspension. The older private serial profile without `virtualDisk` still works with a dedicated, exclusive game directory.

## Recovery

Keep both stores outside the installation on trusted local filesystems with restricted permissions. The checkpoint store must support hard links. Treat memory images as private data. The 160 MiB limit per VM is independent of the saved-sector quota. There is no automatic expiry. Monitor disk space and drain the door before a backup or manual cleanup. Integrity checks detect damage and do not authenticate hostile local changes.

The runtime claims a validated checkpoint once before the guest runs. A crash after that claim can lose suspended progress. Keep backups of normal saves. A suspended session does not replace the last committed private disk. Inspect abandoned leases before using the [offline recovery procedure](virtual-disk.md#backups-and-recovery).

## Verify with a real guest

After setup, run `node --test test/vga-resume.test.js test/disk-resume.test.js test/resume.test.js`. The VGA test runs an assembly program that waits for BIOS keys. It suspends on a 320×200 indexed screen and again with a custom font. New processes compare the pixels, palette, text, colors and font, then finish the batch and check the resulting private drive.
