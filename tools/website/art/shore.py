"""The scene at the top of the landing page, from its drawn pieces (pieces.md). It is 880 x 330 dots.

    python3 tools/website/art/shore.py PIECES [OUT]     PIECES/shore/{sky,hills,sea,beach,shelter,person,palm,palm-tall,grass}.png

Writes OUT/day.webp, the layers' tones under each other, which web/src/landing/hero-scene.ts lights and
turns into dots while they move, and OUT/day.png, the finished picture for browsers without WebGL.
Prints where each layer lies (`[row in the sheet, row in the scene, height]`): the table in scene.ts."""

import json
import os
import sys

import numpy as np
from dots import big, cover, curve, raw
from PIL import Image

IN = sys.argv[1] + "/shore/"
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__)) + "/../../../web/src/landing/art"
W, H, STOP, HORIZON, FLOOR = 880, 330, 590, 260, 291
SX, SY, R = 597, 216, 56  # the sun
RAMP = np.array([23, 44, 64, 106, 146, 190, 236], float)  # the greys of docs/design.md, darkest first
RED = np.array([190, 92, 86], float)
B4 = np.array([[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]])
B = (np.block([[B4 * 4, B4 * 4 + 2], [B4 * 4 + 3, B4 * 4 + 1]]) + 0.5) / 64
yy, xx = np.mgrid[0:H, 0:W].astype(float)


def blur(v, r):
    k = np.exp(-(np.arange(-3 * r, 3 * r + 1) ** 2) / (2 * r * r))
    k /= k.sum()
    p = np.pad(v, 3 * r, "edge")
    p = np.apply_along_axis(lambda m: np.convolve(m, k, "valid"), 0, p)
    return np.apply_along_axis(lambda m: np.convolve(m, k, "valid"), 1, p)


def piece(name, scale, key=True, box=None, flip=False):
    """Tone and cover, both 0..1, of a piece at `scale`, averaged down with clean edges."""
    im = raw(IN + name + ".png", box, flip)
    a = cover(im, 0.28) if key else np.ones(im.shape[:2])
    grey = np.where(a > 0, im[..., 1] if key else im.mean(-1), 0)
    size = (max(1, round(im.shape[1] * scale)), max(1, round(im.shape[0] * scale)))
    A = big(a, size)
    return np.clip(big(grey * a, size) / np.maximum(A, 1e-4), 0, 1), A


def new():
    return np.zeros((H, W)), np.zeros((H, W))


def place(layer, p, x, y, tone=lambda g: g, cut=0.5):
    """Lays a piece's top left corner at x, y."""
    L, M = layer
    G, A = p
    h, w = G.shape
    x, y = round(x), round(y)
    x0, y0, x1, y1 = max(x, 0), max(y, 0), min(x + w, W), min(y + h, H)
    if x1 <= x0 or y1 <= y0:
        return
    g, a = tone(G)[y0 - y : y1 - y, x0 - x : x1 - x], A[y0 - y : y1 - y, x0 - x : x1 - x] > cut
    L[y0:y1, x0:x1][a] = g[a]
    M[y0:y1, x0:x1][a] = 1


def sky():
    """The drawn clouds, lit around the sun, and plain dark ground where the words stand."""
    s, _ = piece("sky", 0.6, key=False)
    s = s[-HORIZON:, :W]
    s = np.pad(s, ((0, H - s.shape[0]), (0, 0)), "edge")
    cloud = np.clip(s / np.maximum(blur(s, 9), 0.02), 0.4, 1.3)
    cloud = 1 + (cloud - 1) * 1.5
    d = np.hypot((xx - SX) / 1.7, yy - (SY + 24))
    L = np.clip(
        np.exp(-((d / 62) ** 2)) * 0.62
        + np.exp(-((d / 105) ** 2)) * 0.22
        + np.clip(1 - (HORIZON - yy) / 100, 0, 1) ** 2.2 * 0.66
        - 0.03,
        0,
        0.9,
    )
    return np.clip(L * cloud * np.clip((yy - 112) / 80, 0, 1) ** 1.5, 0, 1), np.ones((H, W))


def hills():
    lay = new()
    G, A = piece("hills", 0.42, box=(0, 560, 1536, 1000))
    h = 19
    place(
        lay,
        (big(np.roll(G, 150, 1), (W, h)), big(np.roll(A, 150, 1), (W, h))),
        0,
        HORIZON - h + 1,
        curve(0.04, 0.4, 1.5),
    )
    lay[1][HORIZON:] = 0
    return lay


def sea():
    """The water, its bright column under the sun."""
    rows = FLOOR + 8 - HORIZON
    G, _ = piece("sea", 0.5, key=False)
    mid = round(G.shape[1] * 0.565)
    G = np.pad(G, ((0, 0), (max(0, SX - mid), max(0, W - SX - G.shape[1] + mid))), "reflect")[:, max(0, mid - SX) :][
        :, :W
    ]
    G = big(G[: rows * 5], (W, rows))
    side = np.exp(-((np.abs(xx[:rows] - SX) / 120) ** 2))
    t = np.linspace(0, 1, rows)[:, None]
    lay = new()
    lay[0][HORIZON : HORIZON + rows] = np.clip(G - 0.16, 0, 1) * (1.1 + side * 1.6) + (0.12 + 0.5 * side) * (
        1 - t * 0.6
    )
    lay[1][HORIZON:] = 1
    return lay


def stop():
    """The beach, the shelter and the person on its bench."""
    lay = new()
    G, A = piece("beach", 0.4167, box=(0, 610, 1536, 1024))
    h = 58
    fall = np.exp(-((np.abs(np.arange(W) - SX) / 190) ** 2))[None, :]
    place(
        lay,
        (big(G, (W, h)), big(A, (W, h))),
        0,
        277,
        lambda g: np.clip((g - 0.28) * 1.9, 0, 1) ** 1.3 * (0.62 + 0.5 * fall),
    )
    lay[1][300:] = 1
    place(lay, piece("shelter", 0.125), STOP - 76, FLOOR - 116, curve(0.0, 0.42, 2.6), 0.45)
    G, A = piece("person", 0.073, box=(430, 100, 1010, 920))
    place(
        lay, (G, A), STOP - 34, FLOOR - G.shape[0] + 1, lambda g: np.where(g > 0.8, 1.0, np.clip(g, 0, 1) ** 1.9 * 0.6)
    )
    return lay


def front():
    """Palms and grass, nearest to the eye and so the darkest."""
    lay = new()
    t = curve(0.0, 0.3, 2)
    s = 0.165
    place(lay, piece("palm-tall", s), 698, FLOOR + 14 - 985 * s, t, 0.42)
    s = 0.09
    place(lay, piece("palm", s, flip=True), 250, FLOOR + 5 - 940 * s, t, 0.42)
    for x, k in (
        (262, 0.12),
        (290, 0.08),
        (110, 0.16),
        (742, 0.16),
        (716, 0.1),
        (W - 30, 0.2),
    ):  # two halves, back to back
        for f in (False, True):
            p = piece("grass", k, box=(0, 430, 640, 1024), flip=f)
            w = p[0].shape[1]
            place(lay, p, x - w + 1 if f else x, H + 3 - p[0].shape[0], t, 0.4)
    return lay


def dotted(L):
    """Tones to the ramp with the 8 x 8 pattern: what the page's shader does."""
    n = len(RAMP) - 1
    D = np.tile(B, (H // 8 + 1, W // 8 + 1))[:H, :W]
    return np.repeat(RAMP[np.clip(np.floor(np.clip(L, 0, 1) * n + D), 0, n).astype(int)][..., None], 3, -1)


rows, table, at, full, red = [], {}, 0, np.zeros((H, W)), np.zeros((H, W), bool)
for f in (sky, hills, sea, stop, front):  # red holds the tone, green what is there
    G, M = f()
    ys = np.where(M.max(1) > 0)[0]
    y0, y1 = int(ys[0]), int(ys[-1]) + 1
    rows.append(np.dstack([np.round(np.clip(G, 0, 1) * 63) * 4 * M, M * 255, M * 0])[y0:y1])
    table[f.__name__] = [at, y0, y1 - y0]
    at += y1 - y0
    full = np.where(M > 0, G, full)
    red = np.hypot(xx - SX, yy - SY) < R if f is sky else red & (M == 0)
Image.fromarray(np.vstack(rows).astype("uint8")).save(OUT + "/day.webp", lossless=True, quality=100, method=6)
rgb = dotted(full)
rgb[red] = RED
Image.fromarray(rgb.astype("uint8")).quantize(16, dither=Image.NONE).save(OUT + "/day.png", optimize=True)
print(json.dumps(table))
