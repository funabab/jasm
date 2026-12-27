#!/usr/bin/env python3
"""Prints the tables of docs/benchmarks.md from what the tools beside it measured.

usage: table.py bench  ROUND.json ROUND.json ...   the best of the rounds, for each emulator
       table.py visit  VISIT.json                  (measure.mjs)
       table.py reply  REPLY.json                  (reply.mjs)
"""

import json
import sys

NAMES = {
    "jasm": "Jasm",
    "j2meweb": "j2me-web",
    "freej2me": "freej2me-web",
    "plus": "FreeJ2ME-Plus",
    "wie": "wie",
    "loader": "J2ME-Loader",
}
TESTS = [
    "ints",
    "arrays",
    "calls",
    "objects",
    "longs",
    "floats",
    "strings",
    "fill",
    "sprites",
    "turned",
    "pixels",
    "text",
    "scene",
]


def show(head, rows):
    print("| " + " | ".join(head) + " |")
    print("| --- |" + " ---: |" * (len(head) - 1))
    for r in rows:
        print("| " + " | ".join(r) + " |")


def table(rows, ids, name, get, best):
    """One row: the best value in bold."""
    v = [get(i) for i in ids]
    known = [x for x in v if x is not None]
    top = best(known) if known else None
    rows.append([name] + ["–" if x is None else f"**{x:,}**" if x == top else f"{x:,}" for x in v])


what, files = sys.argv[1], [json.load(open(f)) for f in sys.argv[2:]]
rows = []
ids = [i for i in NAMES if any(i in f for f in files)]
if what == "bench":

    def rate(i, t):
        got = [f[i]["tests"][t] for f in files if t in f.get(i, {}).get("tests", {})]
        ok = [g["rate"] for g in got if g["ok"] == "ok"]
        return round(max(ok)) if ok else None

    for t in TESTS:
        table(rows, ids, t, lambda i, t=t: rate(i, t), max)
else:
    f = files[0]
    value = (lambda i, k: f[i]["middle"].get(k)) if what == "visit" else (lambda i, k: f[i].get(k))
    if what == "visit":
        lines = [
            ("Page ready, s", "ready", 1000, 1),
            ("JAR chosen to first picture, s", "start", 1000, 1),
            ("Downloaded, MB", "total", 1e6, 1),
            ("Memory, MB", "memory", 1, 0),
        ]
    else:
        lines = [
            ("Processor, % of one core", "load", 0.01, 0),
            ("Key to picture, ms", "key", 1, 0),
            ("Longest gap between pictures, ms", "longest", 1, 0),
            ("Memory, MB", "memory", 1, 0),
        ]
    for name, k, unit, places in lines:
        table(
            rows,
            ids,
            name,
            lambda i, k=k, unit=unit, places=places: (
                None
                if value(i, k) is None
                else (round(value(i, k) / unit, places) if places else round(value(i, k) / unit))
            ),
            min,
        )
show([""] + [NAMES[i] for i in ids], rows)
