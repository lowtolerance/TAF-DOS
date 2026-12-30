# DOS input in experimental 1.7

Use the [VGA profile](video.md) for keyboard, mouse and gameport input. COM1 doors retain their serial behavior. No DOS-side TAF driver is required. A game still needs native support or a suitable DOS mouse or joystick driver.

## Keyboard

Classic callers get set 1 make and break sequences from a US keyboard layout. On a terminal with negotiated key reports the board forwards held keys, repeats, releases, keypad positions and separate right-side modifiers. Choose a host shortcut to leave the session. Browser or operating system shortcuts can intercept some keys.

```js
guest.key('rightctrl', {down:true});
guest.key('numpad4');
guest.key('rightctrl', {down:false});
guest.key('up', {alt:true});
```

The enhanced navigation keys use the E0 prefix. Keypad digits use ordinary make codes. Additional keypad names include `numpadenter`, `decimal`, `multiply`, `divide`, `subtract` and `add`.

## PS/2 mouse

```js
guest.pointer({dx:12,dy:-3,left:true});
guest.pointer({});
```

Each sample describes relative movement and the complete button state. Positive Y points down on the host. The adapter reverses Y for PS/2 and limits each axis to 255 counts per packet. For terminal mouse reports translate SGR positions to a 640×400 coordinate range and split long moves. The first position after entry, resize or suspension establishes a fresh origin. An out-of-bounds release clears pressed buttons.

## Game port

```js
guest.gamepad({x:-0.75,y:0.5,buttons:5});
guest.releaseInput();
guest.gamepad({connected:false});
```

The adapter presents one two-axis, four-button controller at I/O port 201h. The axes range from −1 to +1, with left and up negative. Bits 0 through 3 of the host button mask correspond to active-low bits 4 through 7 on the port. An unplugged controller reads FFh. A write charges both axes, then each bit clears according to the position sampled at the write. The virtual timers count guest instructions to reduce sensitivity to scheduling pauses. Calibrate inside the program. Games that demand physical RC timing or a second stick may behave differently.

Keep controller sampling opt-in. Limit browser input to normalized positions and button states. On blur or suspension release keys, mouse buttons and the stick with `guest.releaseInput()`. Signal unplug with `guest.gamepad({connected:false})`. The standalone runtime accepts these events through its API. The web client and transport are supplied by the embedding application.

`test/gamepad.S` checks active-low buttons and axis timing through DOS IN/OUT instructions. `test/gamepad.test.js` also covers the v86 I/O hooks, wraparound, modifier order and PS/2 release.
