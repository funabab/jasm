"""Reads every JAR in the zips once and writes what tells games apart to jars.db.  ingest.py WORK  (zips already read are skipped, and read again when the Archive has others)"""

import hashlib
import io
import json
import multiprocessing as mp
import os
import re
import sqlite3
import struct
import sys
import time
import zipfile

Z, DB = (sys.argv[1] + x for x in ("/zips", "/jars.db"))
MEDIA = re.compile(r"\.(png|gif|jpe?g|mid|midi|mmf|wav|amr|mp3|m3g|mbac|mtra|bmp|spf|bin|dat|pak|txt|lng|lang)$", re.I)


def manifest(z, names):
    n = next((n for n in names if n.upper().replace("\\", "/").lstrip("/") == "META-INF/MANIFEST.MF"), None)
    if not n:
        return {}
    b = z.read(n)
    try:
        t = b.decode("utf8")
    except UnicodeDecodeError:
        t = b.decode("cp1251" if sum(192 <= c for c in b) > 4 else "latin1", "replace")
    t = re.sub(r"\r\n?", "\n", t.lstrip("\ufeff"))
    t = re.sub(r"\n ", "", t)
    return {k.strip().lower(): v.strip()[:300] for k, v in (l.split(":", 1) for l in t.split("\n") if ":" in l)}


def png(b):
    return struct.unpack(">II", b[16:24]) if b[:8] == b"\x89PNG\r\n\x1a\n" and len(b) > 24 else None


def jar(d):
    z = zipfile.ZipFile(io.BytesIO(d))
    L = [i for i in z.infolist() if not i.is_dir()][:4000]
    names = [i.filename for i in L]
    m = manifest(z, names)
    res, cls, big = [], [], (0, 0)
    for i in L:
        if i.filename.upper().startswith("META-INF"):
            continue
        if i.filename.lower().endswith(".class"):
            cls.append(f"{i.CRC:08x}")
            continue
        if i.file_size >= 60:
            res.append((f"{i.CRC:08x}{i.file_size:x}", i.file_size))
        if i.filename.lower().endswith(".png") and i.file_size < 400000:
            try:
                with z.open(i) as f:
                    s = png(f.read(32))
                if s and s[0] * s[1] > big[0] * big[1] and s[0] < 1300 and s[1] < 1300:
                    big = s
            except Exception:
                pass
    keep = {
        k: m[k]
        for k in m
        if k
        in (
            "midlet-name",
            "midlet-vendor",
            "midlet-version",
            "midlet-1",
            "midlet-2",
            "midlet-description",
            "midlet-jar-url",
            "midlet-info-url",
            "nokia-midlet-original-display-size",
            "microedition-profile",
            "microedition-configuration",
            "midlet-touch-support",
            "nokia-midlet-category",
        )
        or "size" in k
        and "jar" not in k
        or "permission" in k
        or "push" in k
    }
    return keep, res, cls, big


def one(a):
    p, item, zname, name, size = a
    global H
    try:
        if H[0] != p:
            H = (p, zipfile.ZipFile(p))
        d = H[1].read(name)
    except Exception as e:
        return dict(name=name, bad="zip: " + str(e)[:80])
    r = dict(name=name, size=len(d), sha=hashlib.sha256(d).digest()[:16], md5=hashlib.md5(d).hexdigest())
    try:
        r["m"], r["res"], r["cls"], r["big"] = jar(d)
    except Exception as e:
        r["bad"] = "jar: " + str(e)[:80]
    return r


H = (None, None)
if __name__ == "__main__":
    os.nice(10)
    db = sqlite3.connect(DB)
    db.executescript(
        """create table if not exists place(id integer primary key,item,zip,name,size int,sha blob);create table if not exists jar(sha blob primary key,md5,size int,m,classes int,cls,big);create table if not exists res(sha blob,h,size int);create table if not exists zips(item,zip,jars int,bad int,sum);create index if not exists p1 on place(sha);"""
    )
    done = set(db.execute("select item,zip,sum from zips"))
    want = {tuple(k.split("/", 1)): s for k, s in json.load(open(sys.argv[1] + "/packs.json")).items()}
    for item, f in {x[:2] for x in done} - set(want):
        print(item, f, "is gone from the Archive")
        db.execute("delete from place where item=? and zip=?", (item, f))
        db.execute("delete from zips where item=? and zip=?", (item, f))
    for (item, f), s in sorted(want.items()):
        if (item, f, s) in done:
            continue
        db.execute("delete from place where item=? and zip=?", (item, f))
        db.execute("delete from zips where item=? and zip=?", (item, f))
        t = time.time()
        p = f"{Z}/{item}/{f}"
        with zipfile.ZipFile(p) as z:
            J = [
                (p, item, f, i.filename, i.file_size)
                for i in z.infolist()
                if i.filename.lower().endswith(".jar") and i.file_size < 40e6
            ]
        bad = 0
        have = {r[0] for r in db.execute("select sha from jar")}
        with mp.Pool(4) as pool:
            for r in pool.imap_unordered(one, J, chunksize=16):
                if "sha" not in r or "bad" in r:
                    bad += 1
                    continue
                db.execute(
                    "insert into place(item,zip,name,size,sha) values(?,?,?,?,?)",
                    (item, f, r["name"], r["size"], r["sha"]),
                )
                if r["sha"] in have:
                    continue
                have.add(r["sha"])
                db.execute(
                    "insert into jar values(?,?,?,?,?,?,?)",
                    (
                        r["sha"],
                        r["md5"],
                        r["size"],
                        json.dumps(r["m"], ensure_ascii=False),
                        len(r["cls"]),
                        ",".join(sorted(r["cls"])),
                        "%dx%d" % tuple(r["big"]),
                    ),
                )
                db.executemany("insert into res values(?,?,?)", [(r["sha"], h, s) for h, s in r["res"]])
        db.execute("insert into zips values(?,?,?,?,?)", (item, f, len(J), bad, s))
        db.commit()
        print(
            f"{item}/{f}: {len(J)} jars, {bad} unreadable, {time.time() - t:.0f}s, {len(have)} different so far",
            flush=True,
        )
    # Files that are in no pack any more.
    for t in ("res", "jar"):
        db.execute(f"delete from {t} where sha not in(select sha from place)")
    db.commit()
