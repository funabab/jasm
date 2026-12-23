#!/usr/bin/env python3
"""Lays the raw frames written by `jasm --frames` out as one PNG. usage: sheet.py IN.raw OUT.png [WxH] [cols] [scale]"""
import sys
from PIL import Image
src, dst = sys.argv[1:3]
w, h = map(int, (sys.argv[3] if len(sys.argv) > 3 else '240x320').split('x'))
cols = int(sys.argv[4]) if len(sys.argv) > 4 else 8
scale = float(sys.argv[5]) if len(sys.argv) > 5 else 0.6
d = open(src, 'rb').read()
n = len(d) // (w * h * 4)
tw, th = int(w * scale), int(h * scale)
cols = min(cols, max(n, 1))
out = Image.new('RGB', (cols * (tw + 4), -(-n // cols) * (th + 4)), (60, 60, 60))
for i in range(n):
    f = Image.frombytes('RGBA', (w, h), d[i * w * h * 4:(i + 1) * w * h * 4], 'raw', 'BGRA').convert('RGB')
    out.paste(f.resize((tw, th), Image.LANCZOS), (i % cols * (tw + 4), i // cols * (th + 4)))
out.save(dst)
