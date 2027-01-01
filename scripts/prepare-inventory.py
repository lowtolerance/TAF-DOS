"""Prepare local DOSBox BMP captures for inventory-replay.mjs (Pillow)."""
from pathlib import Path
import json
import sys
from PIL import Image

root = Path(sys.argv[1])


def capture(name, size):
    image = Image.open(root / (name + '.bmp')).convert('RGB')
    if image.size != size:
        raise ValueError(f'Expected unscaled {size} {name} capture')
    return image


def mask(image, cell):
    x, y = cell % 80 * 8, cell // 80 * 16
    return bytes(int(max(image.getpixel((x+i, y+j))) > 0)
                 for j in range(16) for i in range(8))


# DOSBox 0.74 text calibration, one row plus 15 cells. Dollar is reserved
# by DOS function 09h. Do not substitute an unknown glyph.
chart = capture('calib', (640, 400))
alphabet = {mask(chart, 22*80+c-32): c for c in range(32, 127) if c != 36}
if len(alphabet) != 94:
    raise ValueError('Invalid VGA calibration chart')
for name in ('sword', 'unarmed'):
    screen = capture(name, (640, 400))
    cells = bytes(alphabet[mask(screen, i)] for i in range(2000))
    (root / (name+'.txt')).write_bytes(cells)

# Read the supplied local IVAN typeface. No item names in the calibration.
font = Image.open(root / 'FONT.PCX')
glyphs = {}
for ch in ' abcdefghijklmnopqrstuvwxyz0123456789[]':
    x, y = ord(ch) % 16 * 16, (ord(ch)//16-2)*16
    glyphs[ch] = ''.join(str(int(font.getpixel((x+i, y+j)) == 200))
                         for j in range(8) for i in range(8))
colors = [(0, 0, 0), (144, 148, 144), (48, 48, 48)]
for name in ('scroll', 'again'):
    screen = capture(name, (800, 600))
    pixels = screen.get_flattened_data() if hasattr(screen, "get_flattened_data") else list(screen.getdata())
    colors.extend(sorted(set(pixels)-set(colors)))
    if len(colors) > 256:
        raise ValueError('Capture needs more than 256 colors')
    lut = {rgb: i for i, rgb in enumerate(colors)}
    (root / (name+'.idx')).write_bytes(bytes(lut[c] for c in pixels))
(root / 'pal.rgb').write_bytes(bytes(v for c in colors for v in c).ljust(768, b'\0'))
grid = dict(icon=dict(x=38, y=85, w=16, h=16, step=20, count=1),
            caption=dict(x=63, y=89, length=26, shadow=2,
                         font=dict(w=8, h=8, ink=1, paper=0, glyphs=glyphs)))
(root / 'grid.json').write_text(json.dumps(grid), encoding='ascii')
