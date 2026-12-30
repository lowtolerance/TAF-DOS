# Private DOS drives on experimental 1.7

Use a private virtual C: for a single-user program that writes beside its executable. Multiple callers can use the same operator-provided installation. Each gets a separate FAT16 disk, with changes saved under the caller's account. A scratch C: starts fresh every time.

Existing doors retain their current disk behavior when `virtualDisk` is absent. Keep shared-world games such as LORD and Usurper on their existing shared-file broker.

## Standalone host

```js
const virtualDisk = {
  mode: 'private',
  root: storageDirectory,
  owner: authenticatedAccount.id,
  generation: String(authenticatedAccount.createdAt),
  door: 'editor',
  quotaBytes: 8 * 1024 ** 2,
};
const guest = startTafDos({
  directory: installedEditor,
  command: 'EDITOR.EXE',
  virtualDisk,
  display: 'vga',
  onFrame: draw,
});
```

- Supply the absolute path to a dedicated local store, writable only by the service account. TAF-DOS creates missing folders. Keep this store outside every game and resource tree. Symlinks in the storage path and hard-linked save files are refused.
- Use a positive integer account ID from the authenticated host and a stable door ID of up to 64 ASCII letters, digits, underscores or hyphens. Supply a stable account generation of up to 256 characters if IDs can be recycled. A handle, connection node or current login time is unsuitable.
- Set `virtualDisk: {mode:'scratch'}` to discard C: on every exit. Scratch mode creates no save or lease. D: remains a separate temporary drop-file drive in both modes. Optional E: scratch and F: resources use their existing rules.
- Choose an isolated guest. Combining either mode with shared files, node-file writeback or maintenance is rejected. Clean warm boot images remain usable. Only a private C drive supports [suspension](resume.md).

## What gets saved

The initial C: is built from a sorted snapshot of the seed installation. Pending sector writes stay in the VM's memory overlay. After a successful DOS exit and host writeback acknowledgement, the worker validates the FAT, checks the seed and existing save for changes, and flushes a staged file before a same-directory rename. Failed commands and forced kills before writeback leave the previous save intact. A serial carrier drop can still lead to a clean DOS exit and save.

One `.td8` file holds the difference from the original installation. The 68-byte header includes a format tag, seed and account binding, and checksum. Each changed sector costs 514 bytes including its index. The per-save limit defaults to 8 MiB and accepts integer byte counts from 1 through 32 MiB. The quota applies to the serialized changes at commit time. DOS reports the space available in its FAT image. Allow additional host space for a staged copy during writeback. If quota is exceeded, the save fails and the last committed copy remains available.

## Backups and recovery

Drain the door before copying both the seed and storage directory. Preserve timestamps and the DOS host time zone. A changed seed image is rejected because the same sector numbers can refer to different data. Keep the previous installation with its saves when upgrading, or use a distinct door ID for the new version. Treat save files as private disk images. They can contain personal documents, deleted sectors and executable code. Checksums detect accidental corruption. Restrict access with operating system permissions.

Only one host process can own a private disk at a time. Normal worker exit releases the lease even after a guest failure. If the host itself crashes, stop admissions, confirm the old VM has exited, back up the store and use `recoverVirtualDisk(installedEditor, virtualDisk)` from the standalone API. This offline operation refuses a live owner, verifies the last committed image and discards an abandoned stage. It returns `{saved,discarded,released}` as booleans. A corrupt committed save or ambiguous lock requires operator inspection. Recovery never promotes an incomplete write.

Run `node --test test/virtual-disk.test.js` after provisioning the verified FreeDOS media. The suite uses disposable local directories.
