#!/usr/bin/env python3
"""Puts the pictures compat.mjs took side by side, a row for each game and a column for each
emulator, to be judged by eye. usage: sheet.py OUTDIR GAMES.txt SHEETS-PREFIX ID... [--rows 10]
Each cell has the pictures after two thirds and all of the time. Needs Pillow."""

import os
import sys

from PIL import Image, ImageDraw

args = sys.argv[1:]
rows = int(args.pop(args.index("--rows") + 1)) if "--rows" in args else 10
args = [a for a in args if a != "--rows"]
out, games, prefix, *ids = args
names = [os.path.basename(l.strip().split(" ", 1)[1])[:-4] for l in open(games) if l.strip()]
W, H, TOP = 124, 168, 16
for s in range(0, len(names), rows):
    part = names[s : s + rows]
    sheet = Image.new("RGB", (len(ids) * (2 * W + 10), len(part) * (H + TOP) + 14), "#333")
    d = ImageDraw.Draw(sheet)
    for x, i in enumerate(ids):
        d.text((x * (2 * W + 10) + 4, 1), i, fill="#fc8")
    for y, g in enumerate(part):
        d.text((4, 14 + y * (H + TOP) + 2), f"{s + y + 1} {g}", fill="#fff")
        for x, i in enumerate(ids):
            for n in (2, 3):
                try:
                    p = Image.open(f"{out}/{i}/{g}-{n}.png").convert("RGB")
                except OSError:
                    continue
                p.thumbnail((W, H))
                sheet.paste(p, (x * (2 * W + 10) + (n - 2) * (W + 2), 14 + y * (H + TOP) + TOP))
    sheet.save(f"{prefix}{s // rows + 1}.png")
