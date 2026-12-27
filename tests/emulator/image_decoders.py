#!/usr/bin/env python3
"""Compares the emulator's decoders for JPEG, GIF and BMP with Pillow, on pictures made here.

    python3 tests/emulator/image_decoders.py [JASM]

JASM is the command-line build, .blood/jasm if not said. Needs Pillow (pip install Pillow).
"""

import argparse
import random
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageDraw
except ImportError:
    sys.exit("Pillow is missing: pip install Pillow")

WIDTH, HEIGHT = 157, 101
MOST_MEAN_DIFFERENCE_OF_JPEG = 0.9
MOST_MEAN_DIFFERENCE = 0.001


def draw_picture():
    numbers = random.Random(4)
    picture = Image.new("RGB", (WIDTH, HEIGHT))
    for y in range(HEIGHT):
        for x in range(WIDTH):
            picture.putpixel((x, y), (x * 255 // WIDTH, y * 255 // HEIGHT, (x + y) * 255 // (WIDTH + HEIGHT)))
    draw = ImageDraw.Draw(picture)
    for _ in range(12):
        x, y = numbers.randrange(WIDTH), numbers.randrange(HEIGHT)
        draw.ellipse((x, y, x + 30, y + 20), fill=tuple(numbers.randrange(256) for _ in range(3)))
    return picture


def save_pictures(folder):
    picture = draw_picture()
    grey = picture.convert("L")
    palette = picture.quantize(64)
    files = []

    def save(name, image, **options):
        files.append(folder / name)
        image.save(files[-1], **options)

    for quality in (60, 95):
        for subsampling in (0, 1, 2):
            for progressive in (False, True):
                name = f"quality{quality}-subsampling{subsampling}{'-progressive' if progressive else ''}.jpg"
                save(name, picture, quality=quality, subsampling=subsampling, progressive=progressive)
    save("grey.jpg", grey)
    save("grey-progressive.jpg", grey, progressive=True)
    save("restart-markers.jpg", picture, restart_marker_blocks=3)
    save("plain.gif", palette, interlace=0)
    save("interlaced.gif", palette, interlace=1)
    save("transparent.gif", palette, transparency=5)
    save("24-bit.bmp", picture)
    save("8-bit.bmp", picture.quantize(200))
    save("1-bit.bmp", picture.convert("1"))
    return files


def on_white(picture):
    return Image.alpha_composite(Image.new("RGBA", picture.size, "white"), picture).convert("RGB")


def decode(jasm, file):
    output = file.with_suffix(file.suffix + ".raw")
    subprocess.run([jasm, file, "--image", "--frames", output], check=True)
    return Image.frombytes("RGBA", (WIDTH, HEIGHT), output.read_bytes(), "raw", "BGRA")


def is_decoded_right(jasm, file):
    try:
        decoded = decode(jasm, file)
    except (subprocess.CalledProcessError, ValueError) as error:
        print(f"FAIL {file.name}: {error}")
        return False
    difference = ImageChops.difference(on_white(decoded), on_white(Image.open(file).convert("RGBA"))).tobytes()
    mean = sum(difference) / len(difference)
    is_right = mean < (MOST_MEAN_DIFFERENCE_OF_JPEG if file.suffix == ".jpg" else MOST_MEAN_DIFFERENCE)
    print(f"{'ok  ' if is_right else 'FAIL'} {file.name}: mean {mean:.3f}, most {max(difference)}")
    return is_right


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("jasm", nargs="?", default=Path(__file__).resolve().parents[2] / ".blood" / "jasm")
    jasm = parser.parse_args().jasm
    with tempfile.TemporaryDirectory() as folder:
        results = [is_decoded_right(jasm, file) for file in save_pictures(Path(folder))]
    print(f"{sum(results)} of {len(results)} pictures are decoded right")
    sys.exit(0 if all(results) else 1)


main()
