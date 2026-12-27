"""The bus ride above the landing page's last lines, from its drawn pieces (pieces.md).

    python3 tools/website/art/ride.py PIECES [OUT]      PIECES/ride/{wall,rider,billboard,lamp,town}.png, PIECES/shore/{palm-tall,palm,grass}.png,
                                                PIECES/games/0.png ... : one frame of each game of web/src/landing/billboard-games.ts

Writes OUT/ride.webp, every piece under the other, OUT/boards.webp, the games' pictures at the size
of a billboard, and OUT/ride.ts, where each piece lies."""

import json
import os
import sys

import numpy as np
from dots import big, cover, curve, raw
from PIL import Image

IN = sys.argv[1]
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__)) + "/../../../web/src/landing/art"
WALL, BOARD, RIDER = 0.36, 0.17, 0.3  # dots for one of the drawn pictures' pixels
PW, PH = 84, 95  # a billboard's panel
ON_TOP = {2: 0, 5: 0}  # games whose picture is cut from its top, not from its middle


def piece(path, scale, box=None, flip=False, tone=lambda g: g, cut=0.5):
    im = raw(f"{IN}/{path}.png", box, flip)
    a = cover(im, 0.2)
    grey = im.mean(-1) * a
    size = (round(im.shape[1] * scale), round(im.shape[0] * scale))
    A = big(a, size)
    G = np.clip(big(grey, size) / np.maximum(A, 1e-4), 0, 1)
    M = A > cut
    if not box or box[2] - box[0] < 1536:
        ys, xs = np.where(M)
        y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        G, M = G[y0:y1, x0:x1], M[y0:y1, x0:x1]
    return np.clip(tone(G), 0, 1), M


P = {
    "wall": piece("ride/wall", WALL, (512, 70, 1021, 1024), tone=curve(0.0, 1.0, 1.25)),  # one window, which repeats
    "rider": piece("ride/rider", RIDER, tone=lambda g: np.where(g > 0.86, 1, np.clip(g, 0, 1) ** 1.25 * 0.95)),
    "board": piece("ride/billboard", BOARD, tone=curve(0.02, 0.5, 1.3)),
    "palm": piece("shore/palm-tall", 0.19, tone=curve(0, 0.3, 2), cut=0.42),
    "palm2": piece("shore/palm", 0.15, flip=True, tone=curve(0, 0.3, 2), cut=0.42),
    "lamp": piece("ride/lamp", 0.24, tone=lambda g: np.where(g > 0.75, 1, g * 0.5), cut=0.35),
}
G, M = piece("ride/town", 0.3, (0, 0, 1536, 1024), tone=lambda g: np.where(g > 0.6, 0.75, g * 0.7))
ys = np.where(M.any(1))[0]
P["town"] = G[ys[0] : ys[-1] + 1], M[ys[0] : ys[-1] + 1]
G, M = piece("shore/grass", 0.1, (0, 430, 640, 1024), tone=curve(0, 0.25, 2), cut=0.4)
P["verge"] = np.hstack([G[:, ::-1], G])[-26:], np.hstack([M[:, ::-1], M])[-26:]
P["verge"][1][-5:] = True

at, W, table, rows = 0, max(p[0].shape[1] for p in P.values()), {}, []
for k, (G, M) in P.items():  # red holds the tone, green what is there
    h, w = G.shape
    im = np.zeros((h, W, 3))
    im[:, :w, 0] = np.round(G * 63) * 4 * M
    im[:, :w, 1] = 255 * M
    rows.append(im)
    table[k] = [0, at, w, h]
    at += h
Image.fromarray(np.vstack(rows).astype("uint8")).save(OUT + "/ride.webp", lossless=True, quality=100, method=6)

games = sorted(os.listdir(IN + "/games"), key=lambda f: int(f.split(".")[0]))
sheet = Image.new("RGB", (PW * len(games), PH))
for i, f in enumerate(games):
    im = Image.open(f"{IN}/games/{f}").convert("RGB")
    w, h = im.size
    ch = min(h, round(w * PH / PW))
    top = ON_TOP.get(i, (h - ch) // 2)
    sheet.paste(im.crop((0, top, w, top + ch)).resize((PW, PH), Image.BOX), (i * PW, 0))
sheet.save(OUT + "/boards.webp", quality=92, method=6)

b = raw(IN + "/ride/billboard.png")
ys, xs = np.where(np.asarray(Image.open(IN + "/ride/billboard.png").convert("L")) > 240)
by, bx = np.where(cover(b, 0.2))
T = {
    "pieces": table,
    "panel": [PW, PH],
    "at": [round((np.percentile(xs, 0.5) - bx.min()) * BOARD), round((np.percentile(ys, 0.5) - by.min()) * BOARD)],
    "high": 262,
    "sea": 150,
    "foot": 204,
    "sink": 12,
    "moon": [104, 46],
    "lamp": 40,
    "wall": [-104, 0],
    "rider": [-70, 52],
}
open(OUT + "/ride.ts", "w").write(
    "// Written by tools/website/art/ride.py.\nexport const TABLE = " + json.dumps(T) + " as const;\n"
)
