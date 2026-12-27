"""Tries the JARs of every game until one plays.  play.py WORK JOBS [SECONDS]        WORK/jasm is the command line player, `blood build jasm.cli.main -o WORK/jasm`
Asks each for its screen, plays it by scripted keys at that size (tools/survey.py), and finds the moment for its picture. What is known of a JAR is not asked again."""

import base64
import concurrent.futures as cf
import hashlib
import json
import os
import select
import subprocess
import sys
import tempfile
import threading
import time
import types

WORK = os.path.abspath(sys.argv[1])
P, JD, OUT = (WORK + x for x in ("/picks.json", "/jars", "/plays.jsonl"))
JOBS = int(sys.argv[2])
END = time.time() + float(sys.argv[3]) if len(sys.argv) > 3 else 9e18
SAID = json.load(open(WORK + "/attrs.json")) if os.path.exists(WORK + "/attrs.json") else {}  # by jads.py
H = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [H + "/..", H]
import resource
import signal

import packs
import survey

# A limit of processor time in place of the clock's.
real = subprocess.run


def limited(cmd, **k):
    k["timeout"] = 240
    r = real(cmd, preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_CPU, (18, 20)), **k)
    if r.returncode in (-signal.SIGXCPU, -signal.SIGKILL):
        raise subprocess.TimeoutExpired(cmd, 18, r.stdout, r.stderr)
    return r


survey.subprocess = types.SimpleNamespace(run=limited, TimeoutExpired=subprocess.TimeoutExpired)


def run(a, path):
    # Six ways in at most, and a JAR that never gets to its end in time is not asked over and over.
    best = None
    late = 0
    a.work = 0
    for i, turn in enumerate(survey.TURNS[:4] + survey.TURNS[:2]):
        r = survey.once(a, path, turn, i >= 4)
        r["try"] = i
        late += r["code"] == "timeout"
        if best is None or survey.rank(r) > survey.rank(best):
            best = r
        if survey.verdict(best) in ("plays", "crash") or late > 1:
            break
    if survey.verdict(best) == "timeout":
        # Games that never pause ask for all the phone has: once more on a slower one, as js/worker.ts does.
        a.work = 4000
        for turn in survey.TURNS[:3]:
            r = survey.once(a, path, turn, False)
            if survey.rank(r) > survey.rank(best) or best["code"] == "timeout":
                best = r
            if survey.verdict(best) == "plays":
                break
    return best


os.nice(5)
tmp = tempfile.mkdtemp()
known = {}
if os.path.exists(OUT):
    for l in open(OUT):
        r = json.loads(l)
        known[r["sha"]] = r
out = open(OUT, "a")
lock = threading.Lock()
mine = threading.local()
doing = 0


def ask(q, limit=400):
    mine.n = getattr(mine, "n", 0) + 1
    if mine.n % 80 == 0 and getattr(mine, "p", None):
        mine.p.kill()
        mine.p.wait()
        mine.p = None  # its memory only grows
    if getattr(mine, "p", None) is None or mine.p.poll() is not None:
        mine.p = subprocess.Popen(
            ["node", H + "/ask.mjs"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )
    try:
        mine.p.stdin.write((json.dumps(q) + "\n").encode())
        mine.p.stdin.flush()
        if not select.select([mine.p.stdout], [], [], limit)[0]:
            raise TimeoutError
        l = mine.p.stdout.readline()
        if l:
            return json.loads(l)
    except (TimeoutError, BrokenPipeError):
        pass
    mine.p.kill()
    mine.p.wait()
    mine.p = None
    return dict(bad="no answer")


def jar(sha):
    if (
        sha in known
        and (sha not in SAID or known[sha].get("said"))
        and (known[sha]["verdict"] != "timeout" or known[sha].get("slow"))
    ):
        return known[sha]
    p = f"{JD}/{sha}.jar"
    d = packs.jar(WORK, sha, AT[sha])
    md5 = hashlib.md5(d).hexdigest()
    k = survey.KNOWN.get(md5, {})
    k = dict(k, attrs={**SAID.get(sha, {}), **k.get("attrs", {})})
    at = "".join(f"{a}: {b}\n" for a, b in k.get("attrs", {}).items())
    t = time.time()
    s = (
        dict(sizes=[list(map(int, k["screen"].split("x")))], how="known")
        if "screen" in k
        else ask(dict(size=p, attrs=at))
    )
    w, h = (s.get("sizes") or [[240, 320]])[0]
    survey_known = dict(k, screen=f"{w}x{h}")
    with lock:
        survey.KNOWN[md5] = survey_known
    a = types.SimpleNamespace(
        jasm=WORK + "/jasm", dir=JD, ms=40000, timeout=20, work=0, frames=None, jads=None, tmp=tmp
    )
    r = run(a, p)
    v = survey.verdict(r)
    q = dict(
        sha=sha,
        md5=md5,
        slow=1 if a.work else None,
        said=1 if sha in SAID else None,
        size=len(d),
        screen=f"{w}x{h}",
        how=s.get("how") or s.get("bad"),
        others=s.get("sizes", [])[1:4],
        verdict=v,
        views=r.get("views"),
        colors=r.get("colors"),
        frames=r.get("frames"),
        turn=r.get("try"),
        log=[l[:140] for l in r["log"][-3:]] if v != "plays" else None,
    )
    if v == "plays" or k.get("plays"):
        q.update(ask(dict(still=p, screen=[w, h], attrs=at)))
    q["secs"] = round(time.time() - t, 1)
    with lock:
        out.write(json.dumps(q) + "\n")
        out.flush()
        known[sha] = q
    return q


# What the present list has was tried before.
SHOW = {
    base64.urlsafe_b64decode(g["sum"] + "==").hex() for g in json.load(open(H + "/../../web/catalog/showcase.json"))
}
LIST = {
    base64.urlsafe_b64decode(g["sum"] + "==").hex(): g["screen"] for g in json.load(open(H + "/looked.json"))["games"]
}


def plays(j):
    return j["sha"] in LIST or jar(j["sha"])["verdict"] == "plays"


def game(g):
    if time.time() > END:
        return
    try:
        sizes(g)
        tongue(g)
        others(g)
    except Exception as e:
        print("not tried:", g["title"], repr(e)[:160], flush=True)


def sizes(g):
    for j in g["jars"]:  # the landing page's own file is the one to be listed
        if j["sha"] in SHOW and j["sha"] not in LIST:
            jar(j["sha"])
    # A small edition is not the last word when another may be larger.
    got = max((int(LIST[j["sha"]].split("x")[0]) for j in g["jars"] if j["sha"] in LIST), default=None)
    if got == 240:
        return
    for j in [j for j in g["jars"] if j["sha"] not in LIST and not j.get("more")][:3]:
        w = int(j["said"].split("x")[0])
        if got and (got >= 200 or 95 <= w < 230 or j.get("less", 0) > 1):
            continue
        r = jar(j["sha"])
        if r["verdict"] == "plays":
            got = max(got or 0, int(r["screen"].split("x")[0]))


def tongue(g):
    # One that plays in English, and one in each language that it does not have.
    if any("langs" not in j for j in g["jars"]):
        return
    has = set()
    for l, js in tongues.wanted(g["jars"], lambda j: j["score"] + (1.5 if j["sha"] in LIST else 0)):
        if l in has:
            continue
        for j in js[:4]:
            if plays(j):
                has |= set(j["langs"])
                break


def others(g):
    """When none of its files plays: up to four more that go by its name, which then belong to the ones that were picked."""
    if any("last" in j or plays(j) for j in g["jars"]):
        return
    have = {j["sha"] for j in g["jars"]}
    more = {
        j["sha"]: j
        for s in have
        for j in GROUP.get(s, ())
        if j["sha"] not in have and j["classes"] and any(a[2].isascii() for a in j["at"])
    }
    for j in sorted(more.values(), key=lambda j: (-pick.score(j), j["sha"]))[:4]:
        L = tongues.tongues(j, SAY, g["title"], [a[2] for a in j["at"]])
        x = dict(
            sha=j["sha"],
            size=j["size"],
            at=next(a for a in j["at"] if a[2].isascii()),
            lang=L[0],
            langs=L,
            score=round(pick.score(j), 2),
            less=0,
            vendor=j["vendor"],
            inside=j["inside"],
            said="%dx%d" % pick.dims(j)[:2],
            more=1,
            last=1,
        )
        AT[j["sha"]] = x["at"]
        g["jars"].append(x)
        if plays(x):
            break


import re

import pick
import tongues

GROUP = {j["sha"]: g["jars"] for g in json.load(open(WORK + "/groups.json")) for j in g["jars"]}
SAY = dict(json.loads(l) for l in open(WORK + "/tongues.jsonl")) if os.path.exists(WORK + "/tongues.jsonl") else {}
G = json.load(open(P))
ALL = G[:]
t = time.time()
AT = {j["sha"]: j["at"] for g in G for j in g["jars"]}
WISH = re.compile(
    r"assass?ins?.?s? creed|brothers in arms|\bcops?\b|police|gangsta|^24\b|mission.?imp|die hard|samurai jack|need for speed",
    re.I,
)
LETTERS = os.environ.get("LETTERS", "")


def loft(g):
    return any("gameloft" in (j["vendor"] or "").lower() for j in g["jars"])


G.sort(
    key=lambda g: (
        0 if WISH.search(g["title"]) else 1 if loft(g) else 2 if g["title"][:1].upper() in LETTERS or not LETTERS else 3
    )
)
if LETTERS:
    G = [g for g in G if WISH.search(g["title"]) or loft(g) or g["title"][:1].upper() in LETTERS]
print(len(G), "games to try", flush=True)
with cf.ThreadPoolExecutor(JOBS) as x:
    list(x.map(game, G))
json.dump(ALL, open(P + ".new", "w"), ensure_ascii=False)
os.replace(P + ".new", P)
import collections

print(len(known), "JARs known", collections.Counter(r["verdict"] for r in known.values()), round(time.time() - t), "s")
