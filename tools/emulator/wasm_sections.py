#!/usr/bin/env python3
"""Section sizes of a wasm file, with raw, gzip and brotli totals. usage: wasm_sections.py FILE..."""

import gzip
import subprocess
import sys

NAMES = {
    0: "custom",
    1: "type",
    2: "import",
    3: "function",
    4: "table",
    5: "memory",
    6: "global",
    7: "export",
    8: "start",
    9: "element",
    10: "code",
    11: "data",
    12: "datacount",
}
for path in sys.argv[1:]:
    d = open(path, "rb").read()

    def leb(i, d=d):
        r = s = 0
        while True:
            b = d[i]
            i += 1
            r |= (b & 127) << s
            s += 7
            if b < 128:
                return r, i

    i, parts = 8, []
    while i < len(d):
        k = d[i]
        n, j = leb(i + 1)
        name = NAMES.get(k, str(k))
        if k == 0:
            l, p = leb(j)
            name = "custom:" + d[p : p + l].decode(errors="replace")
        parts.append(f"{name} {n}")
        i = j + n
    try:
        br = len(subprocess.run(["brotli", "-q", "11", "-c", path], capture_output=True).stdout)
    except FileNotFoundError:
        br = 0
    print(f"{path}: raw {len(d)}  gzip {len(gzip.compress(d, 9))}  brotli {br}")
    print("  " + ", ".join(parts))
