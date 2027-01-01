"""Convert three unscaled local DOSBox BMPs to a shared, lossless indexed palette."""
import sys
from pathlib import Path
from PIL import Image

root = Path(sys.argv[1])
colors = []
for name in ('intro', 'scroll', 'again'):
    with Image.open(root / (name + '.bmp')) as image:
        if image.size != (800, 600):
            raise ValueError('Expected unscaled IVAN capture')
        frame = image.convert('RGB')
        pixels = frame.get_flattened_data() if hasattr(frame, 'get_flattened_data') else list(frame.getdata())
        colors.extend(sorted(set(pixels)-set(colors)))
        if len(colors) > 256:
            raise ValueError('Too many colors for lossless replay')
        lut = {rgb: i for i, rgb in enumerate(colors)}
        (root / (name+'.idx')).write_bytes(bytes(lut[c] for c in pixels))
(root / 'pal.rgb').write_bytes(bytes(v for c in colors for v in c).ljust(768, b'\0'))
