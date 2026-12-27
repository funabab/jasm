"""Finds games that are drawn sideways, for a phone held so.  turn.py WORK JOBS [SECONDS]
Plays the way into each file of the list, reads what is written on the pictures (read.swift) upright and turned, and keeps
[sha, {"cw": n, "ccw": n, "up": n, "views": [...]}] in WORK/turn.jsonl: how many words of games stand upright each way, and the pictures
that say so. Reading errs, so a person looks at those in WORK/turned and says in known.json what is so. Needs macOS."""

import base64
import concurrent.futures as cf
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time

WORK = os.path.abspath(sys.argv[1])
JOBS = int(sys.argv[2])
END = time.time() + float(sys.argv[3]) if len(sys.argv) > 3 else 9e18
H = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [H + "/..", H]
import packs

WORDS = set(
    "score menu select start play level game back exit options option help loading press yes no continue sound sounds resume time lives high new about settings next skip mission stage speed best music off the and you your with for pause points coins player enter quit main tap touch screen fire jump life bonus total arcade story race wave round language english enable instructions credits scores more games hi top controls cancel mode easy hard normal single".split()
)


def judge(line):
    """The words of games in it, upright and either way."""
    f = line.rstrip("\n").split("\t")
    r = {}
    for x in f[1:4]:
        k, v = x.split("=", 1)
        r[k] = sum(y in WORDS for y in re.findall(r"[a-z]+", v.split("|", 1)[1].lower()))
    return r


if __name__ == "__main__":
    os.nice(5)
    OUT = WORK + "/turn.jsonl"
    done = {json.loads(l)[0] for l in open(OUT)} if os.path.exists(OUT) else set()
    os.makedirs(WORK + "/turned", exist_ok=True)
    if not os.path.exists(WORK + "/read") or os.path.getmtime(WORK + "/read") < os.path.getmtime(H + "/read.swift"):
        subprocess.run(["swiftc", "-O", H + "/read.swift", "-o", WORK + "/read"], check=True)
    AT = {
        j["sha"]: next((a for a in j["at"] if a[2].isascii()), j["at"][0])
        for g in json.load(open(WORK + "/groups.json"))
        for j in g["jars"]
    }

    def h(s):
        return base64.urlsafe_b64decode(s + "==").hex()

    turn = {}
    for x in json.load(open(H + "/../../web/catalog/archive.json"))["games"]:
        for e in [x, *x.get("in", {}).values()]:
            if h(e["sum"]) not in done and h(e["sum"]) in AT:
                turn[h(e["sum"])] = e
    print(len(turn), "files,", len(done), "known", flush=True)
    out = open(OUT, "a")
    lock = threading.Lock()
    mine = threading.local()
    n = [0, 0]
    tmp = tempfile.mkdtemp(dir=WORK)

    def talk(name, cmd, line):
        p = getattr(mine, name, None)
        if p is None or p.poll() is not None or getattr(mine, "n", 0) % 60 == 0 and name == "ask":
            if p:
                p.kill()
                p.wait()
            p = subprocess.Popen(
                cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True
            )
            setattr(mine, name, p)
        try:
            p.stdin.write(line + "\n")
            p.stdin.flush()
            return p.stdout.readline()
        except BrokenPipeError:
            return ""

    def one(x):
        s, e = x
        if time.time() > END:
            return
        mine.n = getattr(mine, "n", 0) + 1
        try:
            packs.jar(WORK, s, AT[s])
            a = e.get("attrs") or {}
            r = json.loads(
                talk(
                    "ask",
                    ["node", H + "/ask.mjs"],
                    json.dumps(
                        dict(
                            views=f"{WORK}/jars/{s}.jar",
                            screen=list(map(int, e["screen"].split("x"))),
                            attrs="".join(f"{k}: {v}\n" for k, v in a.items()) if isinstance(a, dict) else a,
                            way="a",
                            at=[1500, 3000, 4500, 6500, 9000, 12000, 16000],
                            to=f"{tmp}/{s}-",
                        )
                    ),
                )
                or "{}"
            )
        except Exception as x:
            r = {}
        sums = dict(up=0, cw=0, ccw=0)
        keep = []
        for v in r.get("views", []):
            j = judge(talk("read", [WORK + "/read"], v))
            best = max("cw", "ccw", key=lambda k: j.get(k, 0))
            for k in sums:
                sums[k] += j.get(k, 0)
            if j.get(best, 0) > j.get("up", 0):
                os.replace(v, f"{WORK}/turned/{os.path.basename(v)}")
                keep.append(os.path.basename(v))
            else:
                os.remove(v)
        with lock:
            out.write(json.dumps([s, {**sums, "views": keep}]) + "\n")
            out.flush()
            n[0] += 1
            n[1] += max(sums["cw"], sums["ccw"]) > sums["up"]
            if n[0] % 200 == 0:
                print(time.strftime("%H:%M:%S"), n[0], "files,", n[1], "read better sideways", flush=True)

    with cf.ThreadPoolExecutor(JOBS) as x:
        for f in [x.submit(one, t) for t in turn.items()]:
            f.result()
    print(n[0], "files,", n[1], "read better sideways")
