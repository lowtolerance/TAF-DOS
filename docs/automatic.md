# D30 · Automatic recognition profiles

After [designer setup](designer.md#start-locally), choose a trusted standalone
DOS program or a package containing all required guest files.

```sh
npm run designer -- --program /path/to/APP.EXE
npm run designer -- --file /path/to/app.tafdos
```

The first command opens a single DOS 8.3 COM or EXE. The designer builds
a temporary VGA scratch package with no host grants using only that file.
Sibling files are excluded. Programs that require data files, configuration
or a batch launcher need the second command and a prepared scratch package.
The generated local application ID is based on the filename. Check it for
collisions before installing a package in another catalog.

## Study a run

1. Wait for the program screen you want to recognize. Select **Auto study**.
2. Use the ordinary DOS controls in the designer to visit menus and change
   values. Pause briefly on each screen. The observer sends no keystrokes.
   Keep logins, private messages and personal data out of the session.
3. Select **Finish & generate**. The designer groups captures into scenes,
   finds stable anchors, suggests reader lines, menu actions, HUD bindings
   and graphical focus areas, then checks the rules against the captures.
4. Inspect the proposed rules and sample assignments. Single-sample scenes
   have no evidence of stability. **Replace draft with proposal** applies
   the result to the editor. Undo restores the previous draft. Clear removes
   the study samples. If captures conflict, drop unwanted captures or
   recapture the scene instead of accepting a guess.
5. Start with ANSI 16. Check narrow mode, ANSI 256, truecolor, Kitty and
   the original display. Try previously unseen values and unrelated screens.
   Save JSON for a profile alone or build a new package version for the
   catalog. Packaging preserves the guest file bytes. Check distribution
   rights before sharing a package containing third-party software.

## Recognition and limits

Observation starts with the current screen and includes the final screen.
It samples settled screens after 180 ms and moving graphics periodically
after 650 ms. Identical cell or index planes are deduplicated. Manual and
automatic captures share a local budget of 16 samples and 8,388,608 cells
or pixels. The designer does not search the host for programs or record
input events. Text visible on screen may become a title, anchor or action.
Review those strings before exporting. Screenshots are not embedded.

The text reader handles ordinary labeled values including whitespace
separators. Graphics detection covers bordered meters, known fixed bitmap
labels and supported one- or two-color proportional labels at 1× to 3×.
It infers ink indices, row height and the value region from pixels.
The proportional scan is bounded to 1,048,576 pixels and a finite search
budget per frame. Each proposed binding must produce a reading on every
sample assigned to its scene. Unsupported fields are omitted. A successful
match is evidence for the captured screens only. Unfamiliar fonts, moving
layouts and ambiguous screens may need manual training or adjustment.

Generation is deterministic and local. TAF 1.8 remains optional for explicit
profile-authoring assistance. Auto study never invokes a model. The runtime
uses the existing declarative profile format and no new guest hooks.
Multi-frame confirmation remains an explicit [D29 setting](confirmation.md).

## Verification

Run `node --test test/automatic.test.js` for collection limits, duplicate
suppression, changing text values, palette discovery, label loss and file
isolation. The catalog and browser checks extract the existing FreeCOM
COMMAND.COM from the provisioned FreeDOS boot image into a temporary
SHELL.COM. They exercise direct import, recognition, export, byte comparison
and relaunch. No FreeCOM binary is committed. The graphical checks use the
included Tide Watch demo. The catalog checks use decoded in-memory terminal
output. Neither test establishes compatibility with every external title.
