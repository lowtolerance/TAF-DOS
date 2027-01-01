# D18 · Profile designer

For automatic capture and recognition of an existing application, see [Auto study](automatic.md).

For counters drawn as pixels, see [D21 bitmap font recognition](ocr.md).

See [D20 HUDs](hud.md) for role detection, manual binding, the examples and optional role suggestions.

Use [Screen Study](generate.md) to generate a draft from multiple captured screens.

Create a [D17 enhancement profile](enhancement.md) from an actual FreeDOS
screen, then export a new package for [catalog review](catalog.md).
The display order is ANSI 16, ANSI 256, truecolor and Kitty. Editing is
local. The designer never needs a model to open, select, preview or export.

## Start locally

Use the [guest setup](../README.md#get-started) first. For the designer
only, make a TAF 1.7 checkout available to Node as `@lowtolerance/taf`.
The tested revision is [1b16045](https://github.com/lowtolerance/TAF/commit/1b16045fffa70924a2eedfc2c044cf9fd0e122db).
For example, with that checkout next to TAF-DOS, run the following after
`npm ci` in TAF-DOS.

```sh
npm install --no-save --package-lock=false --ignore-scripts ../taf17
npm run designer
```

Open the printed address on the same computer. It contains a private
session token. Use one tab. The server listens on IPv4 loopback and checks
the origin and token for each operation. Ctrl+C stops the guest and removes
its scratch catalog. Guests have a 30-minute time limit. Run only trusted
programs under a restricted account. Guest isolation is not an authorization
system. The designer provides no upload, live board installation or login.

| Launch option | Exercises |
| --- | --- |
| `npm run designer` | Signal Run with its existing text profiles |
| `npm run designer -- --probe` | Beacon Point, an original 320×200 indexed DOS landscape |
| `npm run designer -- --file ../sample.tafdos` | One operator-selected VGA scratch package with no grants |

## First profile

1. Start Beacon Point. Drag around the lighthouse or enter X 220, Y 21,
   W 55, H 102. Select **Focus**. Compare **Enhanced** and **Original**.
   Select **Undo** to remove the crop. Previewing the original does not
   discard your work.
2. Click a color and choose **Recolor** to override that palette index in
   ANSI 16. The other three tiers retain the original color. For a horizontal
   meter select a single row starting at the filled end, type its label in
   the action label field and choose **Meter**. The reader reports the
   percentage of pixels matching the first index.
3. Edit the title and description. **Suggest locally** replaces the current
   scene with a deterministic draft. Verify every anchor and remove unstable
   matches. Add an anchor using a single point in graphics or an ASCII span
   in text. Use **Profile JSON** to edit individual rules, reorder scenes,
   remove mappings or import a saved profile. Choose **Validate & load**.
4. Switch to **Reader**, check 40×14 and full size, and compare the four
   previews. The first matching scene in package order wins, even if a
   different scene is selected for editing. On a mismatch the source is
   shown. Check the status before saving.
5. Choose **Save JSON** for reusable metadata or **Build package** with a
   newer version. Only the profile, version and archive metadata change.
   The DOS files, grants and storage settings are preserved. The browser
   downloads a separate file. Use the catalog's plan, review and install
   workflow to activate it.

For text mode, start Signal Run. Choose **Read rows** to append lines from a
selection. To describe a control, enter a single supported key and label,
then **Add key**. This does not press the key. Enter `2` under the source
and choose **Send key & capture** to move south. Use **Capture** again for
slow screens. Selecting pixels never sends a DOS key. The capture is a
frozen view while the program continues to run. For a new screen choose
**+ Scene**, edit the draft and verify the match. Changes are held in memory
until downloaded. Refreshing the browser loses unsaved edits.

## Optional TAF 1.8 assistance

The tested [TAF 1.8 checkout](https://github.com/lowtolerance/TAF/commit/6a4ea6bedff625ba407f05ea12d69bbc09d1330a)
can live alongside the 1.7 runtime. No change to either checkout is needed.

```sh
npm run designer -- --taf18 ../taf18
npm run designer -- --probe --taf18 ../taf18 --model YOUR_LOCAL_VISION_MODEL
```

With only the checkout, **Review for 1.8** shows A9's local evidence.
With an installed Ollama model, the same button prepares a request using
only the selected text or cropped image. Review the question, evidence and
crop. The separate send button authorizes a single request to the local
Ollama service on port 11434. Use a local model you trust. A service may
retain its inputs. Do not select sensitive text or images.

The model can propose a description with evidence references. It cannot
send keys, edit anchors, export or install software. Select **Use description**
to apply a suggestion. Switching selections or captures discards pending
suggestions in the editor. No requests are made on the rendering path.
Missing references, unavailable models and unsuitable answers leave the
manual editing path available.

## Preview limits

The cell previews use the DOS cell renderer and TAF color conversion.
Kitty uses the RGB565 pixel source for graphics and custom fonts, and
native text for conventional screens and the reader. These are browser
simulations with browser font metrics. Terminal-specific glyphs, blinking,
cursor, link speed and input latency need separate review. The editor
targets text and indexed graphics. It does not infer program semantics or
recognize arbitrary images. Verify rules against multiple captures before
using them with third-party applications.

## D18 verification

| x64 host | Standalone tests | Browser workflow | Four catalog transports |
| --- | --- | --- | --- |
| Linux, Node 24.24.0 | 219 passed | Headless Chromium passed | Passed |
| Windows 11, Node 26.15.1 | 214 passed, 5 skipped | Headless Chrome passed | Passed |

Windows skipped five x86 GNU binutils rebuild checks that passed on
Linux. An initial Edge process exited before the Windows test could
start. Edge compatibility remains unverified.

After setup, make Playwright available to Node for the browser check.
Use an isolated checkout with no live BBS configuration.

```sh
node --test --test-concurrency=2 "test/*.test.js"
node scripts/catalog-tiers.mjs
node scripts/designer-check.mjs ../taf18 /path/to/chromium
```

The browser check launches FreeDOS, edits Signal Run, sends a key, downloads
a new archive, compares every file digest, launches the result without 1.8,
and checks the narrow reader. Beacon Point produces four distinct canvas
captures. Dragging a crop changes each preview. Undo restores each previous
capture. A synthetic A9 provider verifies a single approved request and
rejection of stale and reused reviews. No live model quality claim is made.

The separate catalog check uses ANSI 16, ANSI 256, truecolor and Kitty
memory transports, decoding 400,800 Kitty pixels per host. It does not
measure internet latency or physical terminal fidelity.
