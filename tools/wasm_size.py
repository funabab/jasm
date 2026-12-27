#!/usr/bin/env python3
"""Largest functions of a wasm file built with --symbols, and code per namespace."""

import collections
import sys

d = open(sys.argv[1], "rb").read()


def leb(i):
    r = s = 0
    while True:
        b = d[i]
        i += 1
        r |= (b & 127) << s
        s += 7
        if b < 128:
            return r, i


i, sizes, names, imports = 8, [], {}, 0
while i < len(d):
    k = d[i]
    n, j = leb(i + 1)
    if k == 10:
        c, p = leb(j)
        for q in range(c):
            z, p = leb(p)
            sizes.append(z)
            p += z
    if k == 0:
        l, p = leb(j)
        if d[p : p + l] == b"name":
            p += l
            while p < j + n:
                t = d[p]
                z, p = leb(p + 1)
                e = p + z
                if t == 1:
                    c, q = leb(p)
                    for _ in range(c):
                        x, q = leb(q)
                        m, q = leb(q)
                        names[x] = d[q : q + m].decode(errors="replace")
                        q += m
                p = e
    i = j + n
rows = sorted(((z, names.get(q, "?")) for q, z in enumerate(sizes)), reverse=True)
g = collections.Counter()
for z, m in rows:
    g[".".join(m.split(".")[:2])] += z
for m, z in g.most_common(45):
    print(f"{z:9} {m}")
print()
for z, m in rows[: int(sys.argv[2]) if len(sys.argv) > 2 else 50]:
    print(f"{z:7} {m[:110]}")
