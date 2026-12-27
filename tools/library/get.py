"""Downloads the collections the list is made from into WORK/zips, and checks each file against the Archive's own checksum.

    get.py WORK        16 GB; can be stopped and started again

Packs that ingest.py has read are not fetched again unless the Archive has other ones now, so WORK/zips
may be deleted after that step: what is needed later comes from the Archive piece by piece (packs.py).

WORK/zips.json then has size and SHA-1 of every pack, for `packs` in the list. The loose files of the
first list go into a zip of their own, so that the next step reads everything alike."""

import concurrent.futures as cf
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import time
import urllib.parse
import zipfile

WORK = sys.argv[1]
Z = WORK + "/zips/"
os.makedirs(Z, exist_ok=True)
J = []


def notes(i):
    for _t in range(5):
        m = json.loads(
            subprocess.run(["curl", "-sL", "-m", "60", "https://archive.org/metadata/" + i], capture_output=True).stdout
            or "{}"
        )
        if "files" in m:
            return m["files"]
        time.sleep(5)
    raise SystemExit("no notes on " + i)


def row(i, f):
    return dict(item=i, name=f["name"], size=int(f["size"]), md5=f["md5"], sha1=f["sha1"], mtime=int(f["mtime"]))


# How many files of each at a time.
N = {
    "mobiles24j2me": 3,
    "HugeJavaMobileGameDump": 3,
    "dump_waptrick_240x320_128x160": 2,
    "java-games-collection-4500": 1,
    "1000_J2ME_Games_Pack": 1,
}
for i, fs in zip(N, cf.ThreadPoolExecutor(5).map(notes, N)):
    J += [row(i, f) for f in fs if f["name"].endswith(".zip")]
# Files of the first list that are in no pack.
C = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../web/catalog/")
GAMES = [
    g for g in json.load(open(os.path.dirname(os.path.abspath(__file__)) + "/looked.json"))["games"] if "file" in g
] + json.load(open(C + "showcase.json"))


def inside(u):
    return re.sub(r"^https://archive\.org/(download|cors)/", "", urllib.parse.unquote(u))


names = [inside(g["file"]) for g in GAMES if g["file"].startswith("https:")]
loose = [n for n in names if not re.match(r".+?\.zip/", n)]
if os.path.exists(
    WORK + "/jars.db"
):  # and those an earlier run read: another file may play better today and worse tomorrow
    try:
        loose = sorted(
            {
                *loose,
                *(
                    inside(n)
                    for (n,) in sqlite3.connect(WORK + "/jars.db").execute("select name from place where item='loose'")
                ),
            }
        )
    except sqlite3.OperationalError:
        pass
L = [row(i, f) for i in {n.split("/")[0] for n in loose} for f in notes(i) if i + "/" + f["name"] in loose]
json.dump(J + L, open(WORK + "/zips.json", "w"), indent=1)
SUM = hashlib.sha1(" ".join(sorted(l["sha1"] for l in L)).encode()).hexdigest()
json.dump(
    {**{j["item"] + "/" + j["name"]: j["sha1"] for j in J}, "loose/loose.zip": SUM},
    open(WORK + "/packs.json", "w"),
    indent=1,
)  # what ingest.py is to read
READ = set()
if os.path.exists(WORK + "/jars.db"):
    try:
        READ = {
            (i + "/" + z, s) for i, z, s in sqlite3.connect(WORK + "/jars.db").execute("select item,zip,sum from zips")
        }
    except sqlite3.OperationalError:
        pass  # nothing read yet


def md5(p):
    h = hashlib.md5()
    with open(p, "rb") as f:
        while b := f.read(1 << 22):
            h.update(b)
    return h.hexdigest()


def go(j):
    d = Z + j["item"]
    os.makedirs(d, exist_ok=True)
    p = d + "/" + j["name"].replace("/", "_")
    if (j["item"] + "/" + j["name"], j["sha1"]) in READ:
        return "read before: " + j["name"]
    if os.path.exists(p):
        if os.path.getsize(p) == j["size"] and md5(p) == j["md5"]:
            return "have " + j["name"]
        os.remove(p)  # the Archive has another one now
    for _t in range(8):
        subprocess.run(
            [
                "curl",
                "-sLf",
                "--retry",
                "5",
                "--retry-delay",
                "5",
                "-C",
                "-",
                "--speed-time",
                "60",
                "--speed-limit",
                "2000",
                "-o",
                p + ".part",
                "https://archive.org/download/" + j["item"] + "/" + urllib.parse.quote(j["name"]),
            ]
        )
        if os.path.exists(p + ".part") and os.path.getsize(p + ".part") >= j["size"]:
            break
        time.sleep(10)
    else:
        return "UNFINISHED " + j["name"]
    if md5(p + ".part") != j["md5"]:
        return "WRONG MD5 " + j["name"]
    os.rename(p + ".part", p)
    return f"ok {j['size'] // 10**6} MB {j['item']} {j['name']}"


X = [cf.ThreadPoolExecutor(n) for n in N.values()]
F = [x.submit(go, j) for x, i in zip(X, N) for j in J if j["item"] == i]
bad = 0
for r in cf.as_completed(F):
    print(time.strftime("%H:%M:%S"), r.result(), flush=True)
    bad += r.result()[0] in "UW"
if bad:
    raise SystemExit("Not everything came. Start it again.")
os.makedirs(Z + "loose", exist_ok=True)
if ("loose/loose.zip", SUM) not in READ:

    def one(l):
        d = subprocess.run(
            [
                "curl",
                "-sLf",
                "--retry",
                "4",
                "https://archive.org/download/" + l["item"] + "/" + urllib.parse.quote(l["name"]),
            ],
            capture_output=True,
        ).stdout
        return l, d if hashlib.sha1(d).hexdigest() == l["sha1"] else None

    with zipfile.ZipFile(Z + "loose/part", "w") as z:
        for l, d in cf.ThreadPoolExecutor(4).map(one, L):
            if d:
                z.writestr(l["item"] + "/" + l["name"], d)
            else:
                print("WRONG", l["name"])
    os.rename(Z + "loose/part", Z + "loose/loose.zip")
