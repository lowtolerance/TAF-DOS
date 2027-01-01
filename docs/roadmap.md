# TAF-DOS roadmap

| Stage | Scope | Status |
| --- | --- | --- |
| D10 | [Personal FreeDOS desktop](desktop.md), command prompt, files and shortcuts | Experimental |
| D11 | [Virtual UART, modem and IPX](network.md) | Experimental |
| D12 | [TAF.SYS, TAF.COM and developer bindings](sdk.md) | Experimental |
| D13 | [Application packages, local catalog and rollback](catalog.md) | Experimental |
| D13.1 | [Idle polling](video.md), shared temporary files and migration of D13 checkpoints | Experimental |
| D14 | [Boot, input and display measurements](performance.md), catalog launch and compatibility checks | Experimental |
| D15 | [Shared saves, reconnects and timed multiplayer checks](multiplayer.md) in disposable worlds | Experimental |
| D16 | [Windows 3.1 compatibility study](windows-31.md) | FreeDOS prerequisites tested. Windows media test pending |
| D17 | [Catalog enhancement profiles](enhancement.md) and optional offline 1.8 help trial | Experimental |
| D18 | [Profile designer](designer.md), four previews and optional A9 assistance | Experimental |
| D19 | [Multi-screen profile generator](generate.md) with capture replay and review | Experimental |
| D20 | [Semantic recognition and native HUD rows](hud.md) | Experimental |
| D21 | [Bitmap fonts and graphical OCR](ocr.md) | Experimental |
| D22 | [Proportional fonts, color separation and confidence](proportional.md) | Experimental |
| D23 | [Touching glyphs and shared ink colors](joined.md) | Experimental |
| D24 | [Overlapping glyphs and dense tiled backgrounds](layers.md) | Experimental |
| D25 | [Variable kerning over nonrepeating scenery](kerning.md) | Experimental |
| D26 | [Variable-length HUDs and obscured glyphs](veil.md) | Experimental |
| D27 | [Multi-frame HUD recognition](temporal.md) | Experimental |
| D28 | [Freshness checks for hidden readings](freshness.md) | Experimental |
| D29 | [Multi-frame OCR for unmodified apps](confirmation.md) | Experimental |
| D30 | [Automatic recognition profile generation](automatic.md) | Experimental |
| D31 | [Third-party game profile checks](games.md) | Experimental |
| D32 | [Guest input drivers and changing graphical selections](games.md) | Experimental |
| D33 | [Automatic digit learning and numerical HUD checks](numbers.md) | Experimental |
| D34 | [Semantic labels for learned numbers](semantics.md) | Experimental |
| D35 | [Icon rows, inventory and gauges](visual-hud.md) | Experimental |
| D36 | [Named items, equipped weapons, pickups and swaps](inventory.md) | Experimental |
| D37 | [Inventory caption matching and real-game replay](item-names.md) | Experimental |
| D38 | [Automatic font and inventory layout discovery](inventory-discovery.md) | Experimental |
| D39 | [Screen-trained inventory lettering](pixel-font.md) | Experimental |
| D40 | [Learn from common phrases](rbi.md) | Experimental |
| D41 | [Visible controls and dialogue](rbi.md) | Experimental |
| D42 | [RBI surface and semantic snapshots](rbi.md) | Experimental |
| D43 | [Signal Run in Relay over SSH](rbi.md) | Experimental |

## D16 goals

Start with a caller-owned private disk and installation media supplied by
the operator under their own license. Check whether Windows 3.1 can install,
start in standard mode, use VGA and mouse input, run a small application,
save a document, exit to DOS and reopen that document. Exercise ANSI 16
first and record the limitations of a graphical desktop over a terminal.
Treat 386 enhanced mode, drivers and networking as separate compatibility
questions. Keep original installation media and personal disks private.

Running a FreeDOS guest on a Windows host does not demonstrate Windows
3.1 running inside the guest. The project ships no Windows media and
makes no current Windows 3.1 compatibility claim.
