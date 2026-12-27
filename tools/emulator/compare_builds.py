#!/usr/bin/env python3
"""Checks that two builds of the headless player draw the same pictures and make the same sound.

    same.py JASM_A JASM_B GAME.jar... [--ms 30000] [--every 500] [--jobs 3]

Each game is played by both on the virtual clock with the key script in tools/emulator/keys.txt. Every
frame taken, the sound track and the log are compared; any difference is listed. Sound that is
off by one step of its 16 bits in under a thousandth of the samples counts as the same and is
noted (`--exact` forbids that). Exit status 1 when something differs. Give the same binary twice to check that a game is deterministic at all."""

import array
import concurrent.futures as cf
import hashlib
import os
import re
import subprocess
import sys
import tempfile

args = sys.argv[1:]
exact = "--exact" in args
if exact:
    args.remove("--exact")


def opt(name, default):
    if name in args:
        i = args.index(name)
        v = int(args[i + 1])
        del args[i : i + 2]
        return v
    return default


ms, every, jobs = opt("--ms", 30000), opt("--every", 500), opt("--jobs", 3)
a, b, jars = args[0], args[1], args[2:]
keys = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "keys.txt")).read().strip()
tmp = tempfile.mkdtemp()
SIZE = re.compile(r"(?<!\d)(\d{3})[xX_](\d{3})(?!\d)")


def play(binary, jar, tag):
    raw = os.path.join(tmp, hashlib.md5((tag + jar).encode()).hexdigest())
    size = []
    m = SIZE.search(os.path.basename(jar))
    if m:
        size = ["--size", f"{m[1]}x{m[2]}"]
    try:
        p = subprocess.run(
            [
                binary,
                jar,
                "--ms",
                str(ms),
                "--keys",
                keys,
                "--every",
                str(every),
                "--frames",
                raw,
                "--sound",
                raw + ".wav",
            ]
            + size,
            capture_output=True,
            timeout=600,
        )
    except subprocess.TimeoutExpired:
        return None, "timeout", b"", b""
    e = p.stderr.decode("utf8", "replace")
    m = re.search(r"^(\d+)x(\d+) (\d+) ms played in (\d+) ms, (\d+) frames", e, re.M)
    shots = []
    if m and os.path.exists(raw):
        d, n = open(raw, "rb").read(), int(m[1]) * int(m[2]) * 4
        shots = [hashlib.md5(d[i : i + n]).hexdigest() for i in range(0, len(d) - n + 1, n)]
        os.remove(raw)
    snd = b""
    if os.path.exists(raw + ".wav"):
        snd = open(raw + ".wav", "rb").read()
        os.remove(raw + ".wav")
    log = "\n".join(l for l in e.split("\n") if "ms played" not in l)
    return (
        shots,
        (m[5] if m else "no result") + " frames, " + (m[4] if m else "?") + " ms",
        snd,
        hashlib.md5(log.encode()).digest(),
    )


def sound(x, y):
    """'' when the tracks match, a note when they are as good as the same, else what is wrong."""
    if x == y:
        return ""
    if len(x) != len(y):
        return f"DIFF sound: {len(x)} and {len(y)} bytes"
    p, q = array.array("h"), array.array("h")
    p.frombytes(x[44 : 44 + (len(x) - 44) // 2 * 2])
    q.frombytes(y[44 : 44 + (len(y) - 44) // 2 * 2])
    off = [abs(u - v) for u, v in zip(p, q) if u != v]
    if not off:
        return ""
    if exact or max(off) > 1 or len(off) * 1000 > len(p):
        return f"DIFF sound: {len(off)} of {len(p)} samples, by up to {max(off)}"
    return f", {len(off)} of {len(p)} samples off by 1"


def one(jar):
    ra, rb = play(a, jar, "a"), play(b, jar, "b")
    name = os.path.basename(jar)[:40]
    if ra[0] is None or rb[0] is None:
        return name, f"DIFF {ra[1]} / {rb[1]}"
    bad = [i for i, (x, y) in enumerate(zip(ra[0], rb[0])) if x != y]
    if len(ra[0]) != len(rb[0]) or bad:
        return (
            name,
            f"DIFF pictures: {len(bad)} of {len(ra[0])}/{len(rb[0])} differ, first at {bad[0] * every if bad else 'end'} ms ({ra[1]} / {rb[1]})",
        )
    if ra[3] != rb[3]:
        return name, f"DIFF log ({ra[1]} / {rb[1]})"
    note = sound(ra[2], rb[2])
    if note.startswith("DIFF"):
        return name, f"{note} ({ra[1]} / {rb[1]})"
    return name, f"same {len(ra[0])} pictures{note} ({ra[1]} / {rb[1]})"


with cf.ThreadPoolExecutor(jobs) as ex:
    rows = list(ex.map(one, jars))
for name, r in rows:
    print(f"{name:40} {r}")
bad = sum(r.startswith("DIFF") for _, r in rows)
print(f"{len(rows) - bad} same, {bad} differ")
sys.exit(1 if bad else 0)
