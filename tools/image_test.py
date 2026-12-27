#!/usr/bin/env python3
"""Compares the core's picture decoders with Pillow on generated files. usage: image_test.py PATH/TO/jasm"""

import os
import random
import subprocess
import sys
import tempfile

from PIL import Image, ImageChops, ImageDraw

random.seed(4)
w, h = 157, 101
im = Image.new("RGB", (w, h))
for y in range(h):
    for x in range(w):
        im.putpixel((x, y), (x * 255 // w, y * 255 // h, (x + y) * 255 // (w + h)))
dr = ImageDraw.Draw(im)
for _i in range(12):
    x, y = random.randrange(w), random.randrange(h)
    dr.ellipse((x, y, x + 30, y + 20), fill=tuple(random.randrange(256) for _ in range(3)))
t = tempfile.mkdtemp()
cases = []


def case(name, img, fmt, **k):
    p = os.path.join(t, name)
    img.save(p, fmt, **k)
    cases.append((name, p))


for q in (60, 95):
    for s in (0, 1, 2):
        for prog in (False, True):
            case(f"q{q}s{s}p{int(prog)}.jpg", im, "JPEG", quality=q, subsampling=s, progressive=prog)
case("grey.jpg", im.convert("L"), "JPEG")
case("greyp.jpg", im.convert("L"), "JPEG", progressive=True)
case("restart.jpg", im, "JPEG", restart_marker_blocks=3)
pal = im.quantize(64)
case("plain.gif", pal, "GIF", interlace=0)
case("laced.gif", pal, "GIF", interlace=1)
case("clear.gif", pal, "GIF", transparency=5)
case("rgb.bmp", im, "BMP")
case("pal.bmp", im.quantize(200), "BMP")
case("bit.bmp", im.convert("1"), "BMP")
bad = 0
for name, p in cases:
    o = p + ".raw"
    r = subprocess.run([sys.argv[1], p, "--image", "--frames", o])
    if r.returncode:
        print(name, "FAILED")
        bad += 1
        continue
    got = Image.frombytes("RGBA", (w, h), open(o, "rb").read(), "raw", "BGRA")
    want = Image.open(p).convert("RGBA")
    if name == "clear.gif":
        got = Image.alpha_composite(Image.new("RGBA", (w, h), "white"), got)
        want = Image.alpha_composite(Image.new("RGBA", (w, h), "white"), want)
    d = list(ImageChops.difference(got.convert("RGB"), want.convert("RGB")).tobytes())
    mean, top = sum(d) / len(d), max(d)
    ok = mean < (0.9 if "jpg" in name else 0.001)
    bad += not ok
    print(f"{name:12} mean {mean:.3f} max {top} {'' if ok else 'DIFFERS'}")
sys.exit(bad > 0)
