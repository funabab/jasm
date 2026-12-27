#!/usr/bin/env python3
"""Lays the raw frames written by `jasm --frames` out as one PNG, with no libraries needed.
usage: sheet.py IN.raw OUT.png [WxH] [cols] [shrink]   (shrink 2 halves each side)"""

import struct
import sys
import zlib

src, dst = sys.argv[1:3]
w, h = map(int, (sys.argv[3] if len(sys.argv) > 3 else "240x320").split("x"))
cols = int(sys.argv[4]) if len(sys.argv) > 4 else 8
k = max(1, int(float(sys.argv[5]))) if len(sys.argv) > 5 else 2
d = open(src, "rb").read()
n = len(d) // (w * h * 4)
tw, th, gap = w // k, h // k, 4
cols = min(cols, max(n, 1))
rows = -(-max(n, 1) // cols)
W, H = cols * (tw + gap), rows * (th + gap)
out = bytearray(b"\x3c" * (W * H * 3))
for i in range(n):
    f = d[i * w * h * 4 : (i + 1) * w * h * 4]
    ox, oy = i % cols * (tw + gap), i // cols * (th + gap)
    for y in range(th):
        line = f[y * k * w * 4 : (y * k + 1) * w * 4]
        b, g, r = line[0 :: 4 * k][:tw], line[1 :: 4 * k][:tw], line[2 :: 4 * k][:tw]
        row = bytearray(tw * 3)
        row[0::3], row[1::3], row[2::3] = r, g, b
        at = ((oy + y) * W + ox) * 3
        out[at : at + tw * 3] = row


def chunk(t, b):
    return struct.pack(">I", len(b)) + t + b + struct.pack(">I", zlib.crc32(t + b))


raw = b"".join(b"\0" + bytes(out[y * W * 3 : (y + 1) * W * 3]) for y in range(H))
open(dst, "wb").write(
    b"\x89PNG\r\n\x1a\n"
    + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0))
    + chunk(b"IDAT", zlib.compress(raw, 6))
    + chunk(b"IEND", b"")
)
