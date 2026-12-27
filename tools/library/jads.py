"""What the descriptor beside a JAR says that the JAR itself does not, for every pick.  jads.py WORK        Those asked about before (asked.json) are left out."""

import collections
import io
import json
import multiprocessing as mp
import os
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import packs

P, OUT = (sys.argv[1] + x for x in ("/picks.json", "/attrs.json"))
PRIVATE = re.compile(
    r"^MIDlet-Jar-|^MIDlet-Version|^MIDlet-(Install|Delete)-Notify|pass|user|entry|portal|unity|licen|key$", re.I
)


def lines(t):
    t = re.sub(r"\n ", "", re.sub(r"\r\n?", "\n", t.lstrip("\ufeff")))
    return {k.strip(): v.strip() for k, v in (l.split(":", 1) for l in t.split("\n") if ":" in l)}


def attrs(jad, jar):
    try:
        with zipfile.ZipFile(io.BytesIO(jar)) as z:
            own = lines(
                z.read(next(n for n in z.namelist() if n.upper() == "META-INF/MANIFEST.MF")).decode("utf8", "replace")
            )
            code = b"".join(z.read(n) for n in z.namelist() if n.endswith(".class"))
    except Exception:
        return None
    said = lines(jad.decode("utf8", "replace"))
    if not any(k.lower().startswith("midlet-") for k in said):
        return None
    return {
        k: v
        for k, v in said.items()
        if own.get(k) != v
        and len(v) < 400
        and re.fullmatch(r"[\w.-]+", k)
        and (k == "MIDlet-1" or len(k) > 3 and k.encode() in code)
        and not PRIVATE.search(k)
        and not re.search(r"://|\.(com|de|net|org|ru|mobi)\b(?!\.)", "" if k == "MIDlet-1" else v)
    } or None


def one(a):
    k, L = a
    out = []
    z = packs.pack(sys.argv[1], *k)
    names = [n for n in z.namelist() if n.lower().endswith(".jad")]
    exact = {n[:-4].lower(): n for n in names}
    ids = {m[1]: n for n in names if (m := re.search(r"-(\d{3,})\.jad$", n))} if k[0].startswith("mobiles24") else {}
    hit = 0
    for sha, n in L:
        m = re.search(r"-(\d{3,})\.jar$", n)
        j = exact.get(n[:-4].lower()) or m and ids.get(m[1])
        if j:
            hit += 1
            r = attrs(z.read(j)[:60000], packs.jar(sys.argv[1], sha, (*k, n)))
            if r:
                out.append((sha, r))
    return k, len(L), hit, out


if __name__ == "__main__":
    os.nice(5)
    R = json.load(open(OUT)) if os.path.exists(OUT) else {}
    A = OUT.replace("attrs", "asked")
    asked = set(json.load(open(A))) if os.path.exists(A) else set()
    by = collections.defaultdict(list)
    for g in json.load(open(P)):
        for j in g["jars"]:
            if j["sha"] not in asked and not j["at"][2].startswith("https:"):
                by[j["at"][0], j["at"][1]].append((j["sha"], j["at"][2]))
    with mp.Pool(3) as p:
        for k, n, hit, out in p.imap_unordered(one, by.items()):
            R.update(out)
            print(k, n, "jars", hit, "with a jad", len(out), "say more")
    json.dump(R, open(OUT, "w"), ensure_ascii=False)
    json.dump(sorted(asked | {s for L in by.values() for s, _ in L}), open(A, "w"))
    print(len(R), collections.Counter(k for a in R.values() for k in a).most_common(40))
