# Running a shared game

One host process owns each game directory. All callers of that game
must use the same broker and backend. Keep external editors, DOSBox-X and
maintenance out of the directory until the last seat drains. Use dedicated
local paths on a filesystem that honors exclusive creates, flushes and renames.
Back up the entire game before enabling shared play. A door must use record
locks when several callers can update the same records.

Set `shared: true` when calling `startTafDos`. Each caller sees the same live data on C: and a private D: for
caller files. The broker serializes calls, tracks sharing modes and byte-range
locks, and supplies each new guest with a consistent initial disk image.
A caller disconnect releases its handles after the final writes drain.
No guest receives a host filesystem path as a DOS mount.

## DOS behavior

The resident TAFSHARE.COM driver extends the real-mode INT 21h adapter. It supports standard 8.3 handle I/O and searches,
directory creation and removal, C: working directories, extended open/create
(6Ch), temporary file creation (5Ah), duplicate (45h), selected forced duplicates (46h), commit (68h/6Ah),
timestamps, renames and byte-range locks (5Ch). An inherited handle shares
its position and locks with the parent. Opening a private handle suppresses
inheritance. A commit flushes the host file and keeps all aliases alive.
Closing the last alias releases its locks. FreeCOM redirection can reopen
a standard handle such as stdout on the shared drive.

Use absolute executable paths if the program changes directory. The guest
loader and read-only BAT, COM and EXE loads still use the private boot copy.
Use shared files for data only. An executable or script replaced during play
may be stale until the next boot. Forced duplication supports redirected
handles 100–249 and free or previously redirected standard handles 0–2.
The adapter does not install a general-purpose DOS network drive. FCBs,
direct disk writes, long filenames, directory renames, protected-mode
filesystem drivers and private disk changes bypassing the adapter are
unsupported. Test each door and restrict incompatible games to one caller.

## Live backup

From the same process that runs the game, call
`await backupWorld(directory, target)` with the exact game path and a new
destination outside it. The broker clones its file view between operations,
then the host stages and renames a new directory. Existing destinations are
refused. This is a consistent filesystem view at one point in time. It may
capture a game halfway through a multi-file update. For an application-level
checkpoint, drain the game first. Restore only while it is offline.

## Interrupted writes

An in-place write, including truncation, first persists a checksummed redo
record at the sibling path `.taf-dos-<game>`. It writes just the changed
range, flushes the file and removes the record. Creates use a staged empty
file and rename. Metadata changes use individual filesystem operations.
Unix hosts also flush affected directories. Node on Windows cannot guarantee
the same directory flush. This protocol covers one DOS write, with no
multi-file rollback or general guarantee against power loss.

If a journal remains, admissions stop. Take the board offline, stop all
writers and preserve copies of the entire game and the pending path.
Check whether the pending path is a file or directory.

- For a file, call `recoverWorld(directory)` offline on the original local
  filesystem. It checks the record, DOS path, file identity and size before
  replaying the write, flushing it and clearing the gate. Inspect the game
  before reopening. A missing or replaced target, incomplete record or failed
  flush requires operator inspection and may require restoring a full backup.
- A directory belongs to private snapshot publication. Follow the private
  recovery procedure for its old and next subdirectories. The journal recovery
  function refuses directories.

Temporary-file creation (INT 21h, AH=5Ah) appends an eight-character name in the shared directory. Supply space for a separator if needed and 13 bytes for the name and terminator. The returned path must fit the 127-byte DOS path limit. The broker supports CX=0 and CX=20h (archive). Requests for other attributes return access denied before creating a file.

Use `node --test test/shared*.test.js test/world.test.js test/temp.test.js` from the standalone
project after provisioning assets. Live tests run real FreeDOS probes for
directory operations, extended opens, aliases, commits, child EXEC and shell
redirection. The suite simulates an interrupted partial write and failed
flush. On Linux x86-64 with GNU binutils it also checks compiled bytes against
the assembly sources.
