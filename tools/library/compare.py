"""Whether two names are one game: how many pictures and sounds their files share, and who made them.
What is decided from it goes into doubles.txt by hand.
    compare.py WORK FILE        FILE has a pair a line: One name | Another name"""

import json
import sqlite3
import sys

WORK, FILE = sys.argv[1:3]
at = {j["sha"]: g for g in json.load(open(WORK + "/groups.json")) for j in g["jars"]}
by = {}
for g in json.load(open(WORK + "/picks.json")):
    for t in {g["title"].lower(), *(x.lower() for x in g.get("also", ()))}:
        by.setdefault(t, []).append(g)
db = sqlite3.connect(f"file:{WORK}/jars.db?mode=ro", uri=True)


def info(t):
    t = t.strip().lower()
    gs = [g for g in by.get(t, []) if g["title"].lower() == t] or by.get(t, [])
    js = {j["sha"]: j for g in gs for s in g["jars"] if s["sha"] in at for j in at[s["sha"]]["jars"]}
    return {h for s in js for (h,) in db.execute("select h from res where sha=?", (bytes.fromhex(s),))}, sorted(
        {j["vendor"] for j in js.values() if j["vendor"]}
    )[:4]


for l in open(FILE):
    if "|" not in l:
        continue
    a, b = l.strip().split("|")
    (A, x), (B, y) = info(a), info(b)
    n = min(len(A), len(B))
    print(
        "%3d%%" % (100 * len(A & B) / n if n else 0),
        f"{a.strip()} | {b.strip()}: {len(A & B)} of {len(A)} and {len(B)}",
        x,
        y,
        "" if A and B else "NOT FOUND",
    )
