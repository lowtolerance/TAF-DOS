# Optional temporary and resource drives

The standalone `startTafDos` adapter keeps D as the caller's private drop volume. Two additional logical FAT16 drives are available on the same virtual disk.

| Option | Drive | Lifetime |
| --- | --- | --- |
| `tempDrive: true` | E | A newly formatted scratch disk for this caller. Both TEMP and TMP point to its root. |
| `resourceDir` | F | A read-only snapshot of a trusted directory. This option also enables E. |

Choose an absolute local resource path outside the game and drop directories. Include only content that every player of the door may read. The adapter copies the directory at launch. It never mounts a host directory inside DOS. Changes made to the original resource files are visible on subsequent launches. Finish replacing a resource pack before accepting new callers.

```js
const session = startTafDos({
  directory: gameDirectory,
  drops: callerFiles,
  command: 'PLAY.EXE',
  resourceDir: resourceDirectory,
}, onBytes);
```

Drop files must leave the reserved names `TAFBOOT.BAT` and `TAFRO.COM` free. Resource files follow the same ordinary DOS 8.3 path, FAT capacity and directory entry limits as game files. E provides about 8.6 MiB of usable space. F uses the smaller FAT geometry when possible and grows to the normal game disk size for larger packs. These options require a cold boot even if a warm launch was requested. Each guest needs its own memory for the added volumes.

The DOS guard rejects ordinary F drive mutations, including relative paths when F is current. Individual files carry the DOS read-only attribute. A second check at the virtual IDE layer rejects raw writes crossing the protected boundary. Such a write can terminate the session. The caller's D, E and F volumes are never included in game save publication.

Run `node --test test/extras.test.js` after provisioning boot assets. Run `node scripts/extras-build.mjs --check` on Linux with GNU binutils to check the resident write guard against its assembly source.
