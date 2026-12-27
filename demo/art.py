"""Renders the pictures and the tune of Red Route, the demo game: art.py OUT_DIR
Everything is made here from shapes, in the pre-rendered style phone games had around 2008."""

import math
import os
import struct
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)


def V(*a):
    return np.array(a, float)


# A little ray marcher over a list of (distance, colour, glow, shine).
def box(p, c, h, r=0.03):
    q = np.abs(p - V(*c)) - (V(*h) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r


def cap(p, a, b, r):
    a, b = V(*a), V(*b)
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - r


def ball(p, c, r):
    return (np.linalg.norm((p - V(*c)) / V(*r), axis=-1) - 1) * min(r)


def drop(p):
    q = np.abs(p[..., 2] + 0.188) - 0.012
    y = np.clip((p[..., 1] - 1.2) / 0.24, 0, 1)
    return (
        np.maximum(
            np.hypot(p[..., 0], np.where(p[..., 1] < 1.2, p[..., 1] - 1.2, 0))
            - 0.125 * np.where(p[..., 1] < 1.2, 1, (1 - y) ** 0.75),
            q,
        )
        * 0.6
    )


def wheel(p, c, r, w):
    q = p - V(*c)
    d = np.stack([np.hypot(q[..., 1], q[..., 2]) - r + 0.04, np.abs(q[..., 0]) - w + 0.04], -1)
    return np.linalg.norm(np.maximum(d, 0), axis=-1) + np.minimum(d.max(-1), 0) - 0.04


def render(shapes, w, h, eye, at, wide, lean=0, ss=4):
    W, H = w * ss, h * ss
    eye, at = V(*eye), V(*at)
    f = at - eye
    f /= np.linalg.norm(f)
    s = np.cross(V(0, 1, 0), f)
    s /= np.linalg.norm(s)
    u = np.cross(f, s)
    x, y = np.meshgrid((np.arange(W) + 0.5) / W * 2 - 1, 1 - (np.arange(H) + 0.5) / H * 2)
    k = wide / np.linalg.norm(at - eye) / 2
    d = f + s * (x * k)[..., None] + u * (y * k * H / W)[..., None]
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    d = d.reshape(-1, 3)
    c, si = math.cos(lean), math.sin(lean)
    turn = np.array([[c, si, 0], [-si, c, 0], [0, 0, 1]])

    def world(p):
        q = p @ turn.T
        ds = np.stack([g(q) for g, *_ in shapes])
        return ds

    t = np.full(len(d), np.linalg.norm(at - eye) * 0.35)
    live = np.arange(len(d))
    far = np.linalg.norm(at - eye) * 3
    for _ in range(70):
        m = world(eye + d[live] * t[live, None]).min(0)
        t[live] += m
        live = live[(m > 0.002) & (t[live] < far)]
        if not len(live):
            break
    hit = np.where(t < far)[0]
    p = eye + d[hit] * t[hit, None]
    ds = world(p)
    i = ds.argmin(0)
    hit, p, i = hit[ds.min(0) < 0.02], p[ds.min(0) < 0.02], i[ds.min(0) < 0.02]
    e = 0.004
    n = np.stack([world(p + V(*a) * e).min(0) - world(p - V(*a) * e).min(0) for a in np.eye(3)], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    col = np.array([V(*s[1]) for s in shapes])[i]
    glow = np.array([s[2] if len(s) > 2 else 0 for s in shapes])[i]
    shine = np.array([s[3] if len(s) > 3 else 0.15 for s in shapes])[i]
    sun = V(0.75, 0.75, 0.35)
    sun /= np.linalg.norm(sun)
    back = V(-0.4, 0.5, -0.8)
    back /= np.linalg.norm(back)
    occ = np.clip(np.min([world(p + n * r).min(0) / r for r in (0.08, 0.2)], 0), 0, 1) * 0.55 + 0.45
    lit = (
        np.clip(n @ sun, 0, 1)[:, None] * V(1.35, 0.85, 0.55)
        + (np.clip(n @ back, 0, 1)[:, None] * V(0.42, 0.45, 0.62) + (n[:, 1:2] * 0.5 + 0.5) * V(0.42, 0.36, 0.55))
        * occ[:, None]
    )
    spec = np.clip(((d[hit] - 2 * np.sum(d[hit] * n, -1, keepdims=True) * n) @ sun), 0, 1) ** 24
    rim = np.clip(1 + np.sum(d[hit] * n, -1), 0, 1) ** 3
    c = (
        col * lit
        + spec[:, None] * shine[:, None] * V(1.6, 1.2, 0.9)
        + rim[:, None] * shine[:, None] * V(1.1, 0.55, 0.45)
    )
    c = np.where(glow[:, None] > 0, col * (1 + glow[:, None]), c)
    o = np.zeros((W * H, 4))
    o[hit, :3] = np.clip(c, 0, 1) ** 0.85
    o[hit, 3] = 1
    o = o.reshape(h, ss, w, ss, 4)
    a = o[..., 3:].mean((1, 3))
    rgb = (o[..., :3] * o[..., 3:]).mean((1, 3)) / np.maximum(a, 1e-6)
    return Image.fromarray((np.concatenate([rgb, (a > 0.5) * 1.0], -1) * 255).astype(np.uint8), "RGBA")


def strip(im, name, steps, low=0.07):
    """One sprite at many sizes side by side: phones could not scale."""
    sizes = [max(low, 1) if i == 0 else (low ** (i / (steps - 1))) for i in range(steps)]
    w = sum(max(2, round(im.width * s)) for s in sizes)
    o = Image.new("RGBA", (w, im.height))
    x = 0
    row = []
    for s in sizes:
        a, b = max(2, round(im.width * s)), max(2, round(im.height * s))
        t = np.asarray(im).astype(float)
        t[..., :3] *= t[..., 3:] / 255
        t = [Image.fromarray(t[..., k].astype(np.float32)).resize((a, b), Image.BOX) for k in range(4)]
        t = np.stack([np.asarray(k) for k in t], -1)
        al = t[..., 3:]
        t = np.concatenate([np.where(al > 0, t[..., :3] / np.maximum(al, 1) * 255, 0), (al > 110) * 255.0], -1)
        o.paste(Image.fromarray(np.clip(t, 0, 255).astype(np.uint8), "RGBA"), (x, 0))
        row.append((x, a, b))
        x += a
    o.quantize(200, method=2).save(f"{OUT}/{name}.png", optimize=True)
    META[name] = row


META = {}
RED, DARK, SKIN = (0.86, 0.05, 0.09), (0.07, 0.07, 0.09), (0.75, 0.5, 0.38)
GREY = (0.3, 0.31, 0.35)


def bike():
    j = (0.17, 0.18, 0.25)
    s = [
        (lambda p: wheel(p, (0, 0.32, 0), 0.32, 0.1), DARK),
        (lambda p: wheel(p, (0, 0.32, 0.02), 0.19, 0.06), GREY, 0, 0.8),
        (lambda p: box(p, (0, 0.72, 0.1), (0.13, 0.07, 0.3), 0.05), RED, 0, 0.5),
        (lambda p: box(p, (0, 0.7, -0.2), (0.1, 0.035, 0.03), 0.02), (1, 0.16, 0.1), 0.6),
        (lambda p: box(p, (0, 0.5, -0.22), (0.09, 0.06, 0.015), 0.01), (0.9, 0.88, 0.7)),
    ]
    for x in (-1, 1):
        s += [
            (lambda p, x=x: cap(p, (x * 0.17, 0.42, -0.12), (x * 0.13, 0.36, 0.5), 0.055), GREY, 0, 0.9),
            (lambda p, x=x: cap(p, (x * 0.13, 0.92, 0.12), (x * 0.27, 0.78, 0.55), 0.105), j),
            (lambda p, x=x: cap(p, (x * 0.27, 0.76, 0.55), (x * 0.22, 0.36, 0.22), 0.075), j),
            (lambda p, x=x: box(p, (x * 0.22, 0.3, 0.25), (0.055, 0.06, 0.14), 0.04), DARK),
            (lambda p, x=x: cap(p, (x * 0.22, 1.42, 0.4), (x * 0.42, 1.18, 0.6), 0.075), j),
            (lambda p, x=x: cap(p, (x * 0.42, 1.18, 0.6), (x * 0.36, 1.02, 0.9), 0.06), j),
            (lambda p, x=x: box(p, (x * 0.4, 1.22, 0.92), (0.07, 0.045, 0.02), 0.02), GREY, 0, 1.2),
        ]
    s += [
        (lambda p: ball(p, (0, 0.92, 0.1), (0.2, 0.15, 0.2)), j),
        (lambda p: cap(p, (0, 0.98, 0.15), (0, 1.38, 0.4), 0.19), j),
        (lambda p: ball(p, (0, 1.68, 0.5), (0.155, 0.175, 0.18)), (0.92, 0.9, 0.88), 0, 0.9),
        (lambda p: box(p, (0, 1.7, 0.5), (0.03, 0.19, 0.2), 0.02), RED, 0, 0.6),
        (lambda p: box(p, (0, 1.25, -0.02), (0.25, 0.24, 0.17), 0.035), RED, 0, 0.3),
        (drop, (1, 0.97, 0.93), 0.02),
    ]
    return s


def car(body, tall=0, dark=(0.05, 0.06, 0.1)):
    s = [
        (lambda p: box(p, (0, 0.62, 2.1), (0.88, 0.27, 2.1), 0.12), body, 0, 0.5),
        (lambda p: box(p, (0, 1.08 + tall / 2, 2.3), (0.7, 0.3 + tall / 2, 1.3), 0.16), body, 0, 0.5),
        (lambda p: box(p, (0, 1.12 + tall / 2, 1.03), (0.58, 0.19 + tall / 2, 0.1), 0.05), dark, 0, 1.1),
        (lambda p: box(p, (0, 0.4, 0), (0.86, 0.09, 0.1), 0.05), (0.14, 0.14, 0.17)),
        (lambda p: box(p, (0, 0.66, -0.01), (0.22, 0.07, 0.02), 0.01), (0.92, 0.9, 0.75)),
    ]
    for x in (-1, 1):
        s += [
            (lambda p, x=x: box(p, (x * 0.68, 0.72, 0.0), (0.15, 0.08, 0.03), 0.02), (1, 0.12, 0.08), 0.7),
            (lambda p, x=x: wheel(p, (x * 0.72, 0.3, 0.7), 0.3, 0.13), DARK),
            (lambda p, x=x: box(p, (x * 0.93, 0.95, 2.9), (0.08, 0.05, 0.04), 0.02), body),
        ]
    return s


def truck():
    s = [
        (lambda p: box(p, (0, 1.75, 3), (1.15, 1.2, 3), 0.06), (0.9, 0.87, 0.8), 0, 0.2),
        (lambda p: box(p, (0, 1.75, -0.01), (1.02, 1.05, 0.03), 0.02), (0.78, 0.76, 0.72)),
        (lambda p: box(p, (0, 1.75, -0.05), (0.018, 1.05, 0.02), 0.01), (0.3, 0.3, 0.32)),
        (lambda p: box(p, (0, 0.5, 0.3), (1.1, 0.07, 0.1), 0.03), DARK),
        (lambda p: box(p, (0, 1.9, -0.045), (0.95, 0.22, 0.01), 0.005), (0.1, 0.3, 0.55)),
    ]
    for x in (-1, 1):
        s += [
            (lambda p, x=x: box(p, (x * 0.9, 0.62, -0.02), (0.16, 0.07, 0.03), 0.02), (1, 0.12, 0.08), 0.7),
            (lambda p, x=x: wheel(p, (x * 0.82, 0.42, 0.9), 0.42, 0.22), DARK),
            (lambda p, x=x: cap(p, (x * 0.22, 1.4, -0.07), (x * 0.22, 2.2, -0.07), 0.025), GREY),
        ]
    return s


def flat(w, h, draw, ss=4):
    im = Image.new("RGBA", (w * ss, h * ss))
    draw(ImageDraw.Draw(im), ss)
    a = np.asarray(im).astype(float).reshape(h, ss, w, ss, 4)
    al = a[..., 3:].mean((1, 3))
    c = (a[..., :3] * a[..., 3:]).mean((1, 3)) / np.maximum(al, 1)
    c = c + rng.normal(0, 5, (h, w, 1))
    return Image.fromarray(np.clip(np.concatenate([c, (al > 120) * 255.0], -1), 0, 255).astype(np.uint8), "RGBA")


def palm(d, s):
    top = (58, 34)
    pts = [(46 + 14 * math.sin(t * 1.5) - 2, 150 - 116 * t) for t in np.linspace(0, 1, 30)]
    for k, (a, b) in enumerate(zip(pts, pts[1:])):
        w = 4.6 - 2.2 * k / 30
        for o, c in ((0, (74, 44, 48)), (1.2, (150, 88, 62)), (2.4, (226, 146, 84))):
            d.line(
                [((a[0] + o * 0.8) * s, a[1] * s), ((b[0] + o * 0.8) * s, b[1] * s)],
                fill=c if k % 3 else tuple(int(v * 0.7) for v in c),
                width=int((w - o * 1.2) * s),
            )
    for i, ang in enumerate(
        np.linspace(math.pi * 1.02, math.pi * 2.1, 8).tolist() + np.linspace(math.pi * 0.93, math.pi * 2.16, 9).tolist()
    ):
        L = 40 + 9 * math.sin(i * 2.3)
        q = [
            (top[0] + L * t * math.cos(ang), top[1] + L * t * math.sin(ang) * 0.75 + 34 * t * t)
            for t in np.linspace(0, 1, 16)
        ]
        front = i >= 8
        for t, (x, y) in enumerate(q[1:], 1):
            r = 12 * math.sin(math.pi * min(1, t / 15 * 0.85 + 0.15))
            sh = 0.55 + 0.45 * (x > top[0]) + 0.15 * front
            for g in (-0.55, 0.55):
                d.line(
                    [(x * s, y * s), ((x + g * r) * s, (y + r) * s)],
                    fill=tuple(int(v * sh) for v in ((58, 104, 62) if g < 0 else (112, 150, 66))),
                    width=int(1.7 * s),
                )
        d.line([(x * s, y * s) for x, y in q], fill=(178, 186, 88) if front else (60, 92, 58), width=int(1.1 * s))
    for x, y in ((55, 37), (61, 38), (58, 41)):
        d.ellipse([(x - 3) * s, (y - 3) * s, (x + 3) * s, (y + 3) * s], fill=(118, 62, 44))


def sign(d, s):
    for x in (12, 58):
        d.rectangle([x * s, 30 * s, (x + 4) * s, 70 * s], fill=(96, 92, 104))
        d.rectangle([(x + 3) * s, 30 * s, (x + 4) * s, 70 * s], fill=(214, 160, 130))
    d.rounded_rectangle([1 * s, 1 * s, 73 * s, 35 * s], 3 * s, fill=(250, 240, 230))
    d.rounded_rectangle([3 * s, 3 * s, 71 * s, 33 * s], 2 * s, fill=(206, 14, 32))
    for x in (12, 32, 52):
        d.polygon(
            [(a * s, b * s) for a, b in ((x + 4, 7), (x + 12, 18), (x + 4, 29), (x - 3, 29), (x + 5, 18), (x - 3, 7))],
            fill=(255, 246, 236),
        )


def rock(d, s):
    for p, c in (
        (((2, 40), (8, 18), (26, 5), (48, 12), (61, 30), (64, 41)), (104, 70, 76)),
        (((26, 5), (48, 12), (61, 30), (64, 41), (40, 41), (34, 22)), (206, 128, 96)),
        (((8, 18), (26, 5), (34, 22), (18, 27)), (152, 98, 92)),
        (((2, 40), (8, 18), (18, 27), (22, 41)), (78, 54, 70)),
    ):
        d.polygon([(x * s, y * s) for x, y in p], fill=c)


def lamp(d, s):
    d.line([(8 * s, 128 * s), (8 * s, 12 * s), (12 * s, 6 * s), (30 * s, 5 * s)], fill=(84, 80, 98), width=3 * s)
    d.line([(9 * s, 128 * s), (9 * s, 12 * s)], fill=(206, 146, 122), width=s)
    d.rounded_rectangle([26 * s, 3 * s, 44 * s, 9 * s], 2 * s, fill=(70, 66, 82))
    d.rectangle([28 * s, 8 * s, 42 * s, 11 * s], fill=(255, 236, 176))


def crate(d, s):
    d.rounded_rectangle([2 * s, 2 * s, 34 * s, 32 * s], 3 * s, fill=(206, 14, 32))
    d.polygon(
        [(2 * s, 9 * s), (34 * s, 9 * s), (34 * s, 5 * s), (30 * s, 2 * s), (6 * s, 2 * s), (2 * s, 5 * s)],
        fill=(244, 78, 70),
    )
    d.ellipse([12 * s, 17 * s, 24 * s, 29 * s], fill=(255, 246, 236))
    d.polygon([(18 * s, 10 * s), (23.6 * s, 21 * s), (12.4 * s, 21 * s)], fill=(255, 246, 236))
    d.rectangle([30 * s, 9 * s, 34 * s, 30 * s], fill=(140, 6, 26))


def sky(w=480, h=150):
    y = np.linspace(0, 1, h)[:, None]
    x = np.arange(w) / w
    stops = [
        (0, (44, 26, 74)),
        (0.35, (134, 44, 92)),
        (0.62, (232, 86, 78)),
        (0.82, (255, 158, 92)),
        (1, (255, 220, 150)),
    ]
    im = np.stack([np.interp(y[:, 0], [a for a, _ in stops], [c[k] for _, c in stops]) for k in range(3)], -1)[
        :, None
    ].repeat(w, 1)
    yy, xx = np.mgrid[:h, :w]

    # clouds: stretched noise that wraps around
    def noise(fx, fy, seed):
        r = np.random.default_rng(seed)
        g = r.random((fy + 2, fx))
        u, v = x * fx, y[:, 0] * fy
        a, b = u.astype(int), v.astype(int)
        p, q = u - a, (v - b)[:, None]
        p, q = p * p * (3 - 2 * p), q * q * (3 - 2 * q)

        def G(i, j):
            return g[i][:, j % fx]

        return (G(b, a) * (1 - p) + G(b, a + 1) * p) * (1 - q) + (G(b + 1, a) * (1 - p) + G(b + 1, a + 1) * p) * q

    n = noise(6, 9, 1) * 0.5 + noise(14, 20, 2) * 0.3 + noise(40, 44, 3) * 0.2
    c = np.clip((n - 0.5) * 5, 0, 1)[..., None] * np.clip(1.25 - y * 1.1, 0, 1)[..., None] * 0.8
    edge = np.clip((np.roll(n, -2, 0) - n) * 14 + 0.4, 0, 1)[..., None]
    im = im * (1 - c) + c * ((1 - edge) * V(112, 44, 96) + edge * V(255, 166, 120))
    d = np.hypot(xx - 300, (yy - 104))
    im += np.clip(1 - d / 110, 0, 1)[..., None] ** 2 * V(90, 70, 30)
    im = np.where((d < 24)[..., None], V(255, 244, 196), im)

    def hills(base, amp, seed, c1, c2):
        nonlocal im
        r = np.random.default_rng(seed)
        t = np.zeros(w)
        for k in range(1, 26):
            t += r.normal() / k**1.05 * np.sin(2 * np.pi * (k * x + r.random()))
        top = base - amp * (t - t.min()) / np.ptp(t)
        m = yy >= top
        sh = np.clip((np.roll(top, -3) - top) * 0.45 + 0.4, 0, 1)
        f = np.clip((yy - top) / 26, 0, 1)[..., None]
        grain = noise(90, 60, seed + 9)[..., None] * 26 - 13
        im = np.where(
            m[..., None],
            (V(*c1) * (1 - sh)[None, :, None] + V(*c2) * sh[None, :, None]) * (1 - f)
            + V(214, 104, 100) * f * 0.7
            + V(*c1) * f * 0.3
            + grain,
            im,
        )

    hills(136, 46, 5, (104, 46, 96), (186, 80, 104))
    hills(146, 30, 8, (66, 30, 72), (150, 62, 84))
    im = Image.fromarray(np.clip(im + rng.normal(0, 2, im.shape), 0, 255).astype(np.uint8))
    im.quantize(160, dither=1).save(f"{OUT}/sky.png", optimize=True)


def words(text, size, name, width=122, fill=((255, 240, 214), (255, 150, 90)), edge=(120, 4, 24)):
    f = ImageFont.truetype(FONT, size * 4)
    try:
        f.set_variation_by_axes([900, width])
    except Exception:
        pass
    b = f.getbbox(text)
    w, h = b[2] - b[0] + 32, b[3] - b[1] + 32
    m = Image.new("L", (w + 8, h + 8))
    ImageDraw.Draw(m).text((16 - b[0], 16 - b[1]), text, font=f, fill=255)
    fat = m.filter(ImageFilter.MaxFilter(13))
    a = np.asarray(m) / 255.0
    q = np.maximum(np.asarray(fat), np.roll(np.asarray(fat), 8, 0)) / 255.0
    g = np.clip((np.arange(h + 8) - 16) / (h - 32), 0, 1)[:, None, None]
    c = V(*fill[0]) * (1 - g) + V(*fill[1]) * g
    c = np.where((np.abs(g - 0.52) < 0.03), c * 0.55, c)
    im = np.concatenate([a[..., None] * c + (1 - a[..., None]) * V(*edge), q[..., None] * 255], -1)
    im = Image.fromarray(im.astype(np.uint8), "RGBA").resize(((w + 8) // 4, (h + 8) // 4), Image.LANCZOS)
    p = np.asarray(im).copy()
    p[..., 3] = (p[..., 3] > 120) * 255
    Image.fromarray(p).quantize(60, method=2).save(f"{OUT}/{name}.png", optimize=True)


def midi():
    """A loop in A minor: bass, arpeggio, drums, and a lead that comes in halfway."""
    q = 96
    ev = {0: [], 1: [], 2: [], 9: []}

    def note(ch, t, d, n, v):
        return ev[ch].extend([(t, 0x90 | ch, n, v), (t + d, 0x80 | ch, n, 0)])

    chords = [(45, (0, 3, 7, 12)), (41, (0, 4, 7, 12)), (48, (0, 4, 7, 12)), (43, (0, 4, 7, 11))] * 4
    lead = [
        (0, 76, 2),
        (2, 79, 1),
        (3, 81, 3),
        (6, 79, 1),
        (7, 76, 1),
        (8, 77, 3),
        (11, 76, 1),
        (12, 72, 2),
        (14, 74, 2),
        (16, 76, 3),
        (19, 74, 1),
        (20, 72, 2),
        (22, 67, 2),
        (24, 71, 3),
        (27, 74, 1),
        (28, 71, 2),
        (30, 67, 2),
    ]
    for b, (root, ch) in enumerate(chords):
        t = b * 4 * q
        for e in range(8):
            note(0, t + e * q // 2, q // 2 - 10, root - 12 + (12 if e % 4 == 3 else 0), 100)
        for e in range(16):
            note(
                1,
                t + e * q // 4,
                q // 4 - 4,
                root + 12 + ch[(e * 3) % 4] + (12 if e % 8 > 5 else 0),
                62 if e % 4 else 78,
            )
        for e in range(4):
            note(9, t + e * q, 20, 36 if e % 2 == 0 else 38, 112)
            note(9, t + e * q + q // 2, 12, 42, 80)
            note(9, t + e * q, 12, 42, 62)
        if b % 4 == 3:
            note(9, t + 3 * q + q // 2, 20, 38, 96)
            note(9, t + 3 * q + 3 * q // 4, 20, 45, 100)
    for r in (8, 12):
        for at, n, d in lead:
            note(2, (r * 4 + at / 2) * q if 0 else int(r * 4 * q + at * q / 2), int(d * q / 2) - 8, n, 96)

    def var(n):
        o = [n & 127]
        n >>= 7
        while n:
            o.insert(0, n & 127 | 128)
            n >>= 7
        return bytes(o)

    def track(e, head=b""):
        o, last = head, 0
        for t, *m in sorted(e, key=lambda k: (k[0], k[1] & 0x10)):
            o += var(int(t) - last) + bytes(m)
            last = int(t)
        o += var(16 * 4 * q - last) + b"\xff\x2f\0"
        return b"MTrk" + struct.pack(">I", len(o)) + o

    tr = [track([], b"\0\xff\x51\x03" + struct.pack(">I", 60000000 // 138)[1:])] + [
        track(ev[c], b"" if c == 9 else b"\0" + bytes([0xC0 | c, {0: 38, 1: 81, 2: 80}[c]])) for c in ev
    ]
    open(f"{OUT}/route.mid", "wb").write(b"MThd" + struct.pack(">IHHH", 6, 1, len(tr), q) + b"".join(tr))


if __name__ == "__main__":
    FONT = sys.argv[2]
    eye, at = (0, 1.75, -4.2), (0, 0.92, 0)
    f = [render(bike(), 60, 84, eye, at, 1.55, l) for l in (-0.42, -0.2, 0, 0.2, 0.42)]
    o = Image.new("RGBA", (300, 84))
    [o.paste(k, (60 * i, 0)) for i, k in enumerate(f)]
    o.quantize(200, method=2).save(f"{OUT}/bike.png", optimize=True)
    for n, c in (("car0", (0.93, 0.72, 0.12)), ("car1", (0.16, 0.42, 0.62)), ("car2", (0.82, 0.82, 0.84))):
        strip(render(car(c, 0.12 if n == "car1" else 0), 92, 72, (0, 2.1, -5.5), (0, 0.72, 0), 2.35), n, 14)
    strip(render(truck(), 108, 132, (0, 2.5, -7), (0, 1.5, 0), 2.7), "truck", 14)
    strip(flat(112, 152, palm), "palm", 14)
    strip(flat(74, 70, sign), "sign", 14)
    strip(flat(66, 42, rock), "rock", 14)
    strip(flat(46, 128, lamp), "lamp", 14)
    strip(flat(36, 34, crate), "crate", 14)
    sky()
    words("RED", 46, "red")
    words("ROUTE", 40, "route")
    one = []
    for c in "0123456789":
        words(c, 15, "d", 100, ((255, 255, 255), (255, 214, 170)))
        one.append(Image.open(f"{OUT}/d.png").convert("RGBA"))
    os.remove(f"{OUT}/d.png")
    w, h = max(i.width for i in one) - 3, max(i.height for i in one)
    o = Image.new("RGBA", (w * 10, h))
    [o.paste(i, (k * w + (w - i.width) // 2, h - i.height), i) for k, i in enumerate(one)]
    o.quantize(40, method=2).save(f"{OUT}/digits.png", optimize=True)
    midi()
    names = ["car0", "car1", "car2", "truck", "palm", "sign", "rock", "lamp", "crate"]
    with open(f"{OUT}/sizes", "wb") as h:
        for n in names:
            for x, w, t in META[n]:
                h.write(struct.pack(">HBB", x, w, t))
