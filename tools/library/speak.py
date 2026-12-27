"""Which languages a file with several of them can be had in.  speak.py WORK JOBS [SECONDS]
A file has words of a language in it, but a visitor may never get to see them: some games go by the language of the phone,
some ask for one themselves, and many do neither, because what else they have is a leftover. Each file is started once for
every language (ask.mjs), to see whether its pictures change; and it is looked through for the names of languages, as a
game that asks has them. Writes [sha, {"follows": [...], "asks": [...]}] to WORK/speak.jsonl, and goes on where it stopped."""

import concurrent.futures as cf
import json
import os
import re
import subprocess
import sys
import threading
import time
import zipfile

WORK = os.path.abspath(sys.argv[1])
JOBS = int(sys.argv[2])
END = time.time() + float(sys.argv[3]) if len(sys.argv) > 3 else 9e18
H = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [H + "/..", H]
import packs
import survey

# As their own speakers write them, with and without the accents that a phone's font may lack.
NAMES = dict(
    en="English",
    de="Deutsch",
    fr="Français Francais",
    es="Español Espanol Castellano",
    it="Italiano",
    pt="Português Portugues",
    pl="Polski",
    ru="Русский",
    nl="Nederlands",
    tr="Türkçe Turkce",
    cs="Čeština Cestina Česky Cesky",
    hu="Magyar",
    zh="中文 简体",
    vi="Việt",
    id="Bahasa",
)
WAYS = {
    k: {
        x.encode(e)
        for w in v.split()
        for x in (w, w.upper(), w.lower())
        for e in ("utf8", "utf-16-be", "latin1", "cp1250", "cp1251")
        if x.encode(e, "ignore").decode(e) == x
    }
    for k, v in NAMES.items()
}
MEDIA = re.compile(r"\.(png|gif|jpe?g|midi?|mmf|wav|amr|mp3|m3g|ott|mld|bmp|spf)$", re.I)


def look(path):
    """Whether it asks the phone for its language at all, and whose names it has."""
    asks = False
    names = set()
    with zipfile.ZipFile(path) as z:
        for i in z.infolist():
            if i.is_dir() or i.file_size > 900000 or MEDIA.search(i.filename):
                continue
            try:
                b = z.read(i)
            except Exception:
                continue
            asks = asks or b"microedition.locale" in b
            names |= {k for k, v in WAYS.items() if k not in names and any(x in b for x in v)}
    return asks, names


if __name__ == "__main__":
    os.nice(5)
    OUT = WORK + "/speak.jsonl"
    done = dict(json.loads(l) for l in open(OUT)) if os.path.exists(OUT) else {}
    SAID = json.load(open(WORK + "/attrs.json")) if os.path.exists(WORK + "/attrs.json") else {}
    plays = {r["sha"]: r for r in map(json.loads, open(WORK + "/plays.jsonl"))}
    GROUPS = {j["sha"]: j["at"] for g in json.load(open(WORK + "/groups.json")) for j in g["jars"]}
    turn = {}
    for g in json.load(open(WORK + "/picks.json")):
        for j in g["jars"]:
            L = [l for l in j.get("langs") or () if l != "?"]
            r = plays.get(j["sha"])
            if (
                len(L) > 1
                and r
                and (r["verdict"] == "plays" or survey.KNOWN.get(r["md5"], {}).get("plays"))
                and j["sha"] not in done
            ):
                turn[j["sha"]] = (j, L, r)
    print(len(turn), "files with several languages,", len(done), "known", flush=True)
    out = open(OUT, "a")
    lock = threading.Lock()
    mine = threading.local()
    n = [0, 0, 0]

    def ask(q):
        if getattr(mine, "n", 0) % 40 == 0:
            if getattr(mine, "p", None):
                mine.p.kill()
                mine.p.wait()
            mine.p = subprocess.Popen(
                ["node", H + "/ask.mjs"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
            )
        mine.n = getattr(mine, "n", 0) + 1
        try:
            mine.p.stdin.write((json.dumps(q) + "\n").encode())
            mine.p.stdin.flush()
            l = mine.p.stdout.readline()
        except BrokenPipeError:
            l = b""
        if not l:
            mine.n = 0
            return dict(bad="no answer")
        return json.loads(l)

    def one(x):
        j, L, r = x
        if time.time() > END:
            return
        packs.jar(WORK, j["sha"], next((a for a in GROUPS.get(j["sha"], [j["at"]]) if a[2].isascii()), j["at"]))
        p = f"{WORK}/jars/{j['sha']}.jar"
        reads, names = look(p)
        k = survey.KNOWN.get(r["md5"], {})
        at = "".join(f"{a}: {b}\n" for a, b in {**SAID.get(j["sha"], {}), **k.get("attrs", {})}.items())
        a = ask(dict(speak=p, screen=list(map(int, r["screen"].split("x"))), attrs=at, langs=L)) if reads else {}
        s = dict(
            follows=[l for l in L if l in a.get("follows", ())],
            asks=[l for l in L if l in names] if len(names & set(L)) > 1 else [],
        )
        if a.get("bad"):
            s["bad"] = a["bad"]
        with lock:
            out.write(json.dumps([j["sha"], s]) + "\n")
            out.flush()
            n[0] += 1
            n[1] += bool(s["follows"])
            n[2] += bool(s["asks"])
            if n[0] % 100 == 0:
                print(time.strftime("%H:%M:%S"), n[0], "files,", n[1], "go by the phone,", n[2], "ask", flush=True)

    with cf.ThreadPoolExecutor(JOBS) as x:
        for f in [x.submit(one, t) for t in turn.values()]:
            f.result()
    print(n[0], "files,", n[1], "go by the phone,", n[2], "ask")
