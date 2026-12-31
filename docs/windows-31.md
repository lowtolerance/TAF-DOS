# D16 · Windows 3.1 compatibility study

**Windows 3.1 is unverified.** The hardware probe boots FreeDOS. The
installation tests run a small original DOS program to check drive
mounts, launch arguments and persistence. The repository includes no
Windows binaries, disk images, product keys or installed private drives.
Nothing registers a Nightline door or exposes a network listener.

## Try the hardware probe

Complete [setup](../README.md#get-started), then run the following in an
interactive ANSI terminal with UTF-8 support. Use at least 40×14. At
80×26 the full 80×25 DOS text screen fits above the controls.

```sh
npm run win31 -- probe
```

1. Verify the XMS and protected-mode messages. The program allocates
   1 MiB, moves a four-byte value to the end of the block and back,
   releases the block, enters 16-bit protected mode and returns.
2. Press **Enter**. A 640×480 planar VGA scene appears above a 16-color strip.
3. In the fitted view, press **F11**, **Right**, **Down**, then **Enter**.
   A green square at upper left acknowledges the PS/2 motion and left
   button press and release. Press **F11** again for keyboard input.
4. Try **F9** and **Alt+arrows**. Press **Enter** to exit the probe.

The probe uses a scratch drive. It needs no installation media.

| Control | Function |
| --- | --- |
| F9 | Cycle fit, 2×, 4× and 1:1 pixel inspection |
| Alt+arrows | Pan magnified graphics or a clipped text screen |
| F8 then a key | Send an Alt chord, for example F8 then F4 |
| F8 twice | Send Alt alone |
| F11 | Switch between keyboard and PS/2 pointer controls |
| Pointer arrows | Move, with Shift for fine or Ctrl for coarse steps |
| Pointer Enter, R, D | Left click, right click, toggle left drag |
| F12 or Ctrl+] | Interrupt the guest. Uncommitted changes can be lost |

The fitted ANSI 16 view reduces many pixels to two color samples per cell.
Small text and thin lines can disappear. Use zoom and pan for labels.
At 1:1 an 80×26 terminal shows an 80×50 pixel region. A key chord
intercepted by the local OS never reaches the guest.

## Operator test with a licensed copy

Use a trusted Windows 3.1 setup set and a new private store outside
the repository and outside every media directory. The CLI uses a
single offline identity. Give each installation a separate store.
Restrict the host and its temporary directory to the operator.

Pass one flat directory of extracted setup files, one directory per
disk, or a list of raw 720, 1200 or 1440 KiB FAT12 images with `.img`
or `.ima` extensions. Expand archives first. Up to 16 inputs, 4096
file entries and 24 MiB of cumulative file data are accepted. Only
ordinary DOS 8.3 files in each root are read. Duplicate names on
different disks must contain identical bytes. The structural check
requires a nonempty `SETUP.EXE`. It cannot authenticate a distribution
or establish that a particular edition is complete.

```sh
npm run win31 -- check ../win31-media
npm run win31 -- setup ../private-win31 ../win31-media
npm run win31 -- status ../private-win31
npm run win31 -- desktop ../private-win31
npm run win31 -- notepad ../private-win31
npm run win31 -- reopen ../private-win31
```

For loose floppy images replace the media argument to both `check`
and `setup` with the full ordered list of image paths. The installer
runs from a temporary, flattened read-only copy on `F:\WINSETUP`.
The host removes its temporary copy when the guest closes. A host
crash can leave private temporary files behind. No boot code from
the installation floppies runs. Setup is the only action that accepts
media. Keep the originals available if a later experiment needs them.

The guest cold boots the pinned FreeDOS system from read-only A: with
16 MiB RAM and HIMEMX. C: is the private FAT16 volume. D: is temporary.
Changes to CONFIG.SYS on C: do not change the startup floppy. The setup
command uses `SETUP.EXE /I` to select hardware manually. The desktop and
application commands request standard mode with `WIN.COM /S`. See
[Microsoft’s Windows 3.1 Getting Started, chapter 4](https://bitsavers.trailing-edge.com/pdf/microsoft/windows_3.1/Microsoft_Windows_3.1/PC21670-0492_Windows_3.1_Getting_Started_Apr92.pdf#page=77).

### What to verify

1. Choose `C:\WINDOWS`, VGA and the appropriate PS/2 mouse driver.
   Include Notepad. Choose to return to DOS instead of rebooting.
   The worker needs to observe a clean DOS exit to commit the installation.
   A canceled setup without `WIN.COM` is rejected. Keep an unsuccessful
   installation separate and use a fresh store for any retry.
2. Check the flags from `status` for WIN.COM, KRNL286.EXE, SYSTEM.INI,
   WIN.INI and Notepad. The command shows file presence and the test
   document length only. Presence alone cannot verify an installation.
3. Run `desktop`. Confirm Program Manager opens, check the running
   mode in About, try keyboard navigation and move and click the mouse.
   Exit Windows normally and wait for the host to finish writeback.
4. Run `notepad`. Type a distinctive nonprivate sentence and save to
   `C:\D16.TXT`. Exit the application and Windows. Confirm that the
   reported document length is positive.
5. Run `reopen` in a fresh guest. Compare the sentence visually, then
   exit normally. Use `npm run win31 -- dos ../private-win31` for a
   local FreeCOM prompt on this disk. Type `EXIT` to finish.

Record each step separately. Document the first blocked screen and
the edition tested without including names or license details. A
forced restart, a different setup layout, or a driver that needs a
different boot configuration may prevent completion. Enhanced mode,
Windows for Workgroups, sound and networking are outside this study.

## Private host API

The standalone package exports `reviewWin31Media(paths)`,
`inspectWin31({root, owner, generation})` and `startWin31(options)`.
Keep setup restricted to the operator. Bind the root and identity on
the host and enforce access at each launch. Supply a positive integer
account ID and a nonempty, stable generation string. A reused account
number needs a new generation.

```js
const scope = {root: absolutePrivateStore, owner: account.id,
  generation: String(account.createdAt)};
const guest = startWin31({...scope, action: 'desktop', onFrame: draw});
const error = await guest.done;
if (error) throw Error(error);
const status = inspectWin31(scope);
```

Actions are `setup`, `desktop`, `notepad`, `reopen` and `dos`.
Only setup takes a `media` array. The host owns timeouts, keyboard and
pointer forwarding and disconnect handling. The profile excludes
shared storage, networking, arbitrary commands and caller-supplied
drop files. A distinct [private drive](virtual-disk.md) namespace
binds each save to the owner and generation with a 32 MiB delta quota.
Inspect only while the drive is closed. Treat the entire store as
private, including deleted guest sectors.
