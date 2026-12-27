#!/usr/bin/env python3
"""Lists what games ask of the class library that core/api does not declare.

    refs.py DIR... [--top N] [--jars]

Reads the constant pool of every class in every JAR, without running anything, and resolves
each class, method and field it names against core/gen_api.blood. What is left over is counted
by the number of distinct games that name it, which is the order to implement things in.
"""

import collections
import hashlib
import os
import re
import struct
import sys
import zipfile
import zlib

here = os.path.dirname(os.path.abspath(__file__))
table = open(os.path.join(here, "..", "..", "core", "gen_api.blood")).read()
api = "\n".join(  # the table and those of the capabilities, packed by gen_api.py
    zlib.decompress(bytes.fromhex(b.replace("\\x", "")), -15).decode()
    for b in re.findall(r'priv const API\w*: \[u8; \d+\] = b"([^"]*)"', table)
)
sup, ifs, members = {}, {}, collections.defaultdict(set)
for line in api.split("\n"):
    w = line.split(" ")
    if w[0] == "C":
        cur = w[2]
        sup[cur] = w[3]
        ifs[cur] = [] if w[4] == "-" else w[4].split(",")
    elif w[0] in "MF" and len(w) > 3:
        members[cur].add((w[2], w[3]))


def alias(s):
    s = s.replace("com/siemens/mp/color_game/", "javax/microedition/lcdui/game/").replace(
        "com/siemens/mp/media/", "javax/microedition/media/"
    )
    return s.replace("java/lang/StringBuilder", "java/lang/StringBuffer")


def pool_of(d):
    if d[:4] != b"\xca\xfe\xba\xbe":
        return None
    n = struct.unpack_from(">H", d, 8)[0]
    p, i, at = [None] * n, 1, 10
    while i < n:
        t = d[at]
        if t == 1:
            l = struct.unpack_from(">H", d, at + 1)[0]
            p[i] = (1, d[at + 3 : at + 3 + l].decode("utf8", "replace"))
            at += 3 + l
        elif t in (3, 4):
            at += 5
        elif t in (5, 6):
            at += 9
            i += 1
        elif t in (7, 8):
            p[i] = (t, struct.unpack_from(">H", d, at + 1)[0])
            at += 3
        elif t in (9, 10, 11, 12):
            p[i] = (t,) + struct.unpack_from(">HH", d, at + 1)
            at += 5
        else:
            return None
        i += 1
    this, parent, n_if = struct.unpack_from(">HHH", d, at + 2)
    at += 8 + 2 * n_if
    own = set()
    for _ in range(2):  # fields, then methods
        n = struct.unpack_from(">H", d, at)[0]
        at += 2
        for _ in range(n):
            _, name, desc, n_a = struct.unpack_from(">HHHH", d, at)
            at += 8
            own.add((p[name][1], alias(p[desc][1])))
            for _ in range(n_a):
                at += 6 + struct.unpack_from(">I", d, at + 2)[0]
    return p, this, parent, own


def has(cls, key, own, seen=None):
    """Whether `cls` or anything above it declares member `key`. Game classes count as open."""
    seen = seen or set()
    while cls and cls != "-" and cls not in seen:
        seen.add(cls)
        if cls in own:
            if key in own[cls][1]:
                return True
            # Interfaces a game class implements are not followed; only its line of parents is.
            cls = own[cls][0]
            continue
        if cls not in sup:
            return None
        if key in members[cls]:
            return True
        if any(has(i, key, own, seen) for i in ifs[cls]):
            return True
        cls = sup[cls]
    return False


def scan(path):
    out = set()
    try:
        z = zipfile.ZipFile(path)
    except Exception:
        return out
    own, pools = {}, []
    for n in z.namelist():
        if not n.endswith(".class"):
            continue
        try:
            d = z.read(n)
        except Exception:
            continue
        try:
            r = pool_of(d)
        except Exception:
            r = None
        if not r:
            continue
        p, this, parent, mine = r

        def name(i, p=p):
            return alias(p[p[i][1]][1]) if i and p[i] else ""

        own[name(this)] = (name(parent), mine)
        pools.append((p, name))
    for p, name in pools:
        for c in p:
            if not c:
                continue
            if c[0] == 7:
                n = alias(p[c[1]][1]).lstrip("[")
                if n.startswith("L") and n.endswith(";"):
                    n = n[1:-1]
                if len(n) > 1 and n not in own and n not in sup:
                    out.add("class " + n)
            elif c[0] in (9, 10, 11):
                cls = name(c[1])
                if cls.startswith("["):
                    continue
                nt = p[c[2]]
                key = (p[nt[1]][1], alias(p[nt[2]][1]))
                # Walk up through the game's own classes to the first library class.
                top, hops = cls, 0
                while top in own and hops < 64:
                    top, hops = own[top][0], hops + 1
                if top in own or top not in sup:
                    continue
                if has(cls, key, own) is False:
                    out.add(
                        ("field " if c[0] == 9 else "method ")
                        + top
                        + "."
                        + key[0]
                        + (key[1] if c[0] != 9 else " " + key[1])
                    )
    return out


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    top = int(sys.argv[sys.argv.index("--top") + 1]) if "--top" in sys.argv else 80
    if "--top" in sys.argv:
        args.remove(str(top))
    seen, count, who = set(), collections.Counter(), collections.defaultdict(list)
    jars = 0
    for root in args:
        for d, _, fs in os.walk(root):
            for f in sorted(fs):
                if not f.lower().endswith(".jar"):
                    continue
                path = os.path.join(d, f)
                h = hashlib.md5(open(path, "rb").read()).digest()
                if h in seen:
                    continue
                seen.add(h)
                jars += 1
                for k in scan(path):
                    count[k] += 1
                    who[k].append(f)
    print(jars, "games")
    pk = collections.Counter()
    for k, n in count.items():
        if k.startswith("class "):
            pk["/".join(k[6:].split("/")[:-1])] += n
    print("\nmissing classes by package (sum of games per class):")
    for k, n in pk.most_common(40):
        print(f"{n:6} {k}")
    for kind in ("class ", "method ", "field "):
        print(f"\nmissing, by games naming it ({kind.strip()}):")
        for k, n in [x for x in count.most_common() if x[0].startswith(kind)][:top]:
            print(f"{n:6} {k[len(kind) :]}" + ("   " + ", ".join(who[k][:3]) if "--jars" in sys.argv else ""))
