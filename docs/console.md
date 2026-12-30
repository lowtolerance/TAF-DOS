# Offline sysop console

This local command boots a FreeDOS text shell for trusted setup programs such as a game's configuration editor. It requires a TTY and access to the game files under the operator's OS account. It has no user login, remote listener or networking. Run it without elevated OS privileges.

Use a separate, offline copy of the game directory. Keep a backup elsewhere. Never point the console at an active door, production tree, caller folder or the only copy of a game. The console rejects pending transactions, journals and occupied node lock directories. It cannot detect every external writer or every live door.

After installing TAF-DOS and its boot assets, run this command from the project directory for a disposable session.

```sh
node scripts/console.js --copy ../offline-game
```

For a session that can save, add the explicit option.

```sh
node scripts/console.js --copy ../offline-game --allow-save
```

1. At the DOS prompt, run the editor from the virtual C drive. Type the executable name as you would on a DOS PC.
2. Save inside the editor and quit back to the shell. Type `EXIT` and press Enter.
3. When the host status line says **Finished**, press **Ctrl+S** to save the private disk to the offline copy and exit. Saving requires `--allow-save`. Press **Ctrl+]** at any time to quit and discard the disk.

The shell sees a boot floppy and a private FAT copy of the game. There are no host paths, live shared files or caller drop files in the guest. Saving uses the normal validated private-disk transaction. If another program changes the folder, inspect the failure and start over with a fresh offline copy. The console never promotes a copy to a running board.

Use an ANSI terminal with UTF-8 and at least 80 columns by 25 rows. An extra row shows the status line during setup. The console translates CP437 text and VGA colors to terminal cells. It handles US keyboard text, arrows, navigation keys, F1 through F12 and terminal-reported modifiers. Graphics, mouse input and custom fonts are unavailable. Use **Ctrl+]** if a program switches to an unusable graphics mode.
