#!/usr/bin/env python3
"""Runs every JAR below a directory and reports what stops them.

    survey.py JASM DIR OUT.json [--ms 40000] [--limit N] [--skip N] [--step N] [--frames DIR] [--work N]
              [--jobs 6] [--timeout 25] [--only NAMES.txt] [--jads DIR]

Each game gets a scripted player that presses soft keys, fire and arrows. A soft key is Exit in
many games, so a game that ends early or stays on one screen is played again by scripts that
leave keys out, and its best run counts (`try` says which). Every result is
appended to OUT.json.part as soon as it is known, and a run that finds that file carries on
from it, so a survey can be stopped and resumed, or done a slice at a time. `--report` only
prints the summary of what OUT.json (or its .part) holds.
"""

import argparse
import collections
import concurrent.futures as cf
import hashlib
import json
import os
import re
import subprocess
import sys
import tempfile
import threading

TURNS = [
    ["-5", "-6", "53", "-5", "-7", "-2"],
    ["-5", "-6", "53", "-5", "-2", "-6"],
    ["-5", "-7", "53", "-5", "-2"],
    ["-5", "53", "-2", "-5", "49", "-4"],
    ["-2", "-5", "-2", "-6", "53", "48"],
    ["-6", "-6", "-5", "-1", "-6", "42", "35"],
    ["-1", "52", "55", "50", "-5", "-7", "54", "56", "-6"],
]
# Screens that cannot be worked out from the JAR.
KNOWN = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "known.json")))


def keys(ms, turn, late):
    t, out, i = 9000 if late else 3000, [], 0
    while t < ms * 0.6:
        out.append(f"{t}:{turn[i % len(turn)]}")
        i += 1
        t += 1100
    while t < ms:
        k = ["-4", "-5", "-1", "-3", "53"][i % 5]
        out += [f"{t}:d{k}", f"{t + 500}:u{k}"]
        i += 1
        t += 650
    return " ".join(out)


def run(a, path):
    best = None
    for i, turn in enumerate(TURNS + TURNS[:4]):
        r = once(a, path, turn, i >= len(TURNS))
        r["try"] = i
        if best is None or rank(r) > rank(best):
            best = r
        if verdict(best) in ("plays", "crash"):
            break
    return best


def jad(a, path, md5):
    """The game's descriptor: next to the JAR, or MD5.jad in the --jads folder. What is known of the game goes on the end."""
    more = KNOWN.get(md5, {}).get("attrs", {})
    for p in (path[:-4] + ".jad", os.path.join(a.jads or "", md5 + ".jad")):
        if os.path.exists(p):
            if not more:
                return ["--attrs", p]
            break
    else:
        if not more:
            return []
        p = os.devnull
    out = os.path.join(a.tmp, md5 + ".jad")
    with open(out, "wb") as f:
        f.write(open(p, "rb").read() + b"\n" + "".join(f"{k}: {v}\n" for k, v in more.items()).encode())
    return ["--attrs", out]


def rank(r):
    return (verdict(r) == "plays", r["code"] == 0, r.get("views", 0), r.get("at", 0), r.get("colors", 0))


def once(a, path, turn, late):
    d = open(path, "rb").read()
    size = []
    raw = os.path.join(a.tmp, hashlib.md5(path.encode()).hexdigest())
    r = {"path": os.path.relpath(path, a.dir), "md5": hashlib.md5(d).hexdigest(), "size": len(d)}
    known = KNOWN.get(r["md5"])
    if known:
        size = ["--size", known["screen"]]
    try:
        p = subprocess.run(
            [a.jasm, path, "--ms", str(a.ms), "--keys", keys(a.ms, turn, late), "--every", "2000", "--frames", raw]
            + size
            + (["--work", str(a.work)] if a.work else [])
            + jad(a, path, r["md5"]),
            capture_output=True,
            timeout=a.timeout,
        )
        e = p.stderr.decode("utf8", "replace")
        r["code"] = p.returncode
    except subprocess.TimeoutExpired as x:
        e, r["code"] = (x.stderr or b"").decode("utf8", "replace"), "timeout"
    m = re.search(r"^(\d+)x(\d+) (\d+) ms played in (\d+) ms, (\d+) frames", e, re.M)
    if m:
        r.update(w=int(m[1]), h=int(m[2]), at=int(m[3]), spent=int(m[4]), frames=int(m[5]))
    r["log"] = [l[:300] for l in e.split("\n") if l.strip() and "ms played" not in l][-40:]
    if os.path.exists(raw):
        b, n = open(raw, "rb").read(), r.get("w", 0) * r.get("h", 0) * 4
        os.remove(raw)
        shots = [b[i : i + n] for i in range(0, len(b) - n + 1, n)] if n else []
        kinds = {hashlib.md5(s).digest() for s in shots}
        r["views"] = len(kinds)
        # The richest late picture stands for the game; any picture, when it ended early.
        best, score = None, 0
        for i, s in enumerate(shots):
            c = len({s[k : k + 4] for k in range(0, len(s), 52)})
            if (i >= 3 or len(shots) < 6) and c * (1 + i / len(shots)) > score:
                best, score = s, c * (1 + i / len(shots))
        r["colors"] = round(score)
        if best and a.frames:
            os.makedirs(a.frames, exist_ok=True)
            open(os.path.join(a.frames, r["md5"] + ".raw"), "wb").write(best)
    return r


def verdict(r):
    l = " ".join(r["log"])
    return (
        "timeout"
        if r["code"] == "timeout"
        else "fault"
        if re.search(r"(^| )fault: ", l)
        else "crash"
        if r["code"]
        else "blank"
        if r.get("views", 0) <= 1 or r.get("colors", 0) < 4
        else "still"
        if r["views"] < 4
        else "plays"
    )


def report(rs):
    c = collections.Counter(verdict(r) for r in rs)
    print(len(rs), dict(c))
    why = collections.Counter()
    for r in rs:
        for l in {
            re.sub(r"\d{3,}", "#", x)[:150]
            for x in r["log"]
            if re.search(r"fault|Error|Exception|missing|no native|not found", x)
        }:
            why[l] += 1
    for k, n in why.most_common(60):
        print(n, k)


if __name__ == "__main__":
    q = argparse.ArgumentParser()
    q.add_argument("jasm")
    q.add_argument("dir")
    q.add_argument("out")
    q.add_argument("--ms", type=int, default=40000)
    q.add_argument("--limit", type=int, default=0)
    q.add_argument("--frames")
    q.add_argument("--step", type=int, default=1)
    q.add_argument("--skip", type=int, default=0)
    q.add_argument("--jobs", type=int, default=6)
    q.add_argument("--timeout", type=int, default=25)
    q.add_argument("--jads", help="folder of descriptors named after the MD5 of their JAR")
    q.add_argument("--only")
    q.add_argument("--report", action="store_true")
    q.add_argument(
        "--work", type=int, default=0, help="calls and loops allowed per millisecond; the web player allows 20000"
    )
    a = q.parse_args()
    a.tmp = tempfile.mkdtemp()
    part, done = a.out + ".part", {}
    for f in (a.out, part):
        if os.path.exists(f):
            for r in json.load(open(f)) if f == a.out else [json.loads(l) for l in open(f) if l.strip()]:
                done[r["md5"]] = r
    if a.report:
        report(list(done.values()))
        sys.exit(0)
    seen, js = set(), []
    for d, _, fs in os.walk(a.dir):
        for f in sorted(fs):
            if f.lower().endswith(".jar"):
                p = os.path.join(d, f)
                h = hashlib.md5(open(p, "rb").read()).hexdigest()
                if h not in seen:
                    seen.add(h)
                    js.append((p, h))
    js = sorted(js)[a.skip :: a.step]
    if a.limit:
        js = js[: a.limit]
    if a.only:
        want = {l.strip() for l in open(a.only) if l.strip()}
        js = [x for x in js if os.path.basename(x[0]) in want or x[1] in want]
    todo = [p for p, h in js if h not in done]
    lock, log = threading.Lock(), open(part, "a")

    def one(p):
        r = run(a, p)
        with lock:
            log.write(json.dumps(r) + "\n")
            log.flush()
            done[r["md5"]] = r

    with cf.ThreadPoolExecutor(a.jobs) as ex:
        list(ex.map(one, todo))
    rs = [done[h] for _, h in js if h in done]
    json.dump(rs, open(a.out, "w"))
    report(rs)
