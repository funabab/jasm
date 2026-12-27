import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
ART_OF_LANDING_PAGE = ROOT / "web/src/landing/art"
TONE_STEPS = 63


def parse_folders(description):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("pieces", type=Path, help="the folder of drawn pictures that pieces.md describes")
    parser.add_argument("out", type=Path, nargs="?", default=ART_OF_LANDING_PAGE)
    return parser.parse_args()


def resize(values, size):
    is_smaller = size[0] < values.shape[1]
    image = Image.fromarray(np.ascontiguousarray(values).astype("float32"), "F")
    return np.array(image.resize(size, Image.BOX if is_smaller else Image.BICUBIC))


def tone_curve(darkest, lightest, gamma=1.0):
    return lambda tones: darkest + (lightest - darkest) * np.clip(tones, 0, 1) ** gamma


def read_picture(path, box=None, flip=False):
    picture = np.asarray(Image.open(path).convert("RGB")).astype(float) / 255
    if box:
        left, top, right, bottom = box
        picture = picture[top:bottom, left:right]
    return picture[:, ::-1] if flip else picture


def drawn_part(picture, most_magenta):
    red, green, blue = picture[..., 0], picture[..., 1], picture[..., 2]
    return (np.minimum(red, blue) - green < most_magenta).astype(float)


def shrink_drawn(tones, drawn, size):
    part = resize(drawn, size)
    return np.clip(resize(tones * drawn, size) / np.maximum(part, 1e-4), 0, 1), part


def tones_in_red_and_drawn_in_green(tones, drawn, width):
    height = tones.shape[0]
    channels = np.zeros((height, width, 3))
    channels[:, : tones.shape[1], 0] = np.round(np.clip(tones, 0, 1) * TONE_STEPS) * 4 * drawn
    channels[:, : tones.shape[1], 1] = 255 * drawn
    return channels


def save_lossless(rows, path):
    Image.fromarray(np.vstack(rows).astype("uint8")).save(path, lossless=True, quality=100, method=6)
