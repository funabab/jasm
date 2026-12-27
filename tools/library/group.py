"""Puts every JAR of jars.db with the others of the same game, and names the game.  group.py WORK
Same name -> same game. Another name -> same game when they share most of their pictures and sounds and no number tells them apart."""

import sys, re, json, sqlite3, collections, base64, unicodedata
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import doubles

WORK = sys.argv[1]
OUT = WORK + "/groups.json"
db = sqlite3.connect(WORK + "/jars.db")
have = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "looked.json")))["games"]
listed = {base64.urlsafe_b64decode(g["sum"] + "=="): g for g in have}
PHONE = r"nokia|motorola|moto|siemens|sony ?ericsson|samsung|se [a-z]\d+|lg|zte|sharp|sagem|alcatel|panasonic|blackberry|htc|s\d0(v\d)?|series ?\d0|multiscreen|touch ?screen|multitouch|s40v\d|s60v\d"


def sizes(t):
    return re.sub(r"(?:\b|_|(?<=\D))\(?\d{2,3}\s?[xX*]\s?\d{2,3}(?:[xX*]?\d{2,3})*.*$", "", t)


# Who passed it on, and which phone it was cut for, are no part of a name.
PUBLISHERS = r"gameloft|glu|ea|ea mobile|thq|player x|playerx|infospace|activision|sprite interactive|mr\.? ?goodliving|ozura|m games|jamdat|jamdat sports|sony pictures|digital chocolate|dchoc|namco|sega|taito|disney|i-?play|ifone|living mobile|hands-?on|vivendi|konami|capcom|ubisoft|inlogic|fishlabs|handygames|in-?fusio|superscape|twistbox|real|realarcade"


def tags(t):
    t = re.sub(r"\b3A ", ": ", t.strip(" -_")).replace(" : ", ": ")
    t = re.sub(rf"^({PUBLISHERS})\s+-\s+(?=\w)", "", t, flags=re.I)
    t = re.sub(r"(?<=\w{3}) SE$", "", t)
    t = re.sub(r"^\s*(leo\d+\s*-|copia de|copy of|game\s*-|c2s |a?java -|\d\d - )\s*", "", t, flags=re.I)
    t = re.sub(
        r"\s*[/|(-]*\s*(\b(by|from|on)\s+[\w.@ -]*(team|mobi|mober|wap|\.\w{2,4}|x-|kowal|konno|leo|diodor|piguro)[\w.@ -]*|\bkonno\b|\bmobers?\b|x-?mobila|leo\d+|full-?kowal|\d?mobile\.ws|\w+\.(ru|com|net|org|ws|mobi|in|ua|cn))\s*$",
        "",
        t,
        flags=re.I,
    )
    t = re.sub(
        r"\s+(N\d0|MIDP ?\d|J2ME|CLDC|SE ?\d|K\d{3}|W\d{3}|V\d{3}|L\d|E\d{3,4}|(Motorola|Nokia|Samsung) ?\w*\d+\w*)(\s+\d+)*\s*$",
        "",
        t,
        flags=re.I,
    )
    t = re.sub(r"\s+(\w+ ?Game )?\d+\.\d+(\.\d+)+$|(?<=\w{3})\s+[a-z]{3,}\d{3,}$", "", sizes(t))
    u = re.sub(
        r"\s*/\s*\S.*$|\s+(supplied )?by\s+\S.*$|\s*-\s*(\w*[a-z]\w*\d{2,}|[NEKWV]\d{2,4}\w*)$|\s+(srv|wap|primebia|qwerty\d*|serviak|rus|full|free)$|\s*[-:]?\s*the (official )?(mobile )?game$|\s+mobile game$",
        "",
        t,
        flags=re.I,
    )
    t = u if len(u.strip()) > 3 else t
    t = re.sub(r"\b(\d)\.0\b", r"\1", t)
    return re.sub(r"\s+", " ", t).strip(" -.,:&_/")


def tidy(t):
    t = re.sub(
        r"(_-_|[\s-]+)?-?\s*\w+\.com\s*$|\s*-?\s*mastiwap.*$", "", re.sub(r"\.jar$", "", t, flags=re.I), flags=re.I
    )
    t = re.sub(r"^[\w .&]{2,24}?\.-\.", "", t)  # Gameloft.-.Gangstar.SE.K750
    if t.count(".") > 1 and " " not in t.strip():
        t = re.sub(r"\.(SE|N|S\d0|K|W)\b.*$", "", t.replace("_", ".")).replace(".", " ")
    t = t.replace("\u2122", "").replace("\u00ae", "")
    t = re.sub(r"\.jar$", "", t, flags=re.I)
    t = re.sub(r"[_+]+", " ", t)
    t = re.sub(r"\[.*?\]|\((?!\d{4}\)).*?\)", " ", t)
    t = re.sub(
        r"\b(retail|cracked|multilang\w*|bluetooth|for (nokia|motorola|siemens|sony|samsung))\b.*$", "", t, flags=re.I
    )
    t = re.sub(r"\b(v|ver|version)\.?\s?\d+(\.\d+)*\b.*$", "", t, flags=re.I)
    if len(t) > 6:
        t = re.sub(rf"(?<=\w)\s+\b(?:{PHONE})\b.*$", "", t, flags=re.I)
    t = re.sub(r"\*\*.*?\*\*|<\w+>|[*<>]+", " ", t).strip()
    t = (
        re.sub(
            r"\s-[A-Za-z]\w+$|\s*[/-]?\s*(supplied )?\bby [\w.]+$|\s*[/-]?\s*\b(serviak|spydergames|kryak|masyaka)$",
            "",
            t,
        )
        if len(t) > 8
        else t
    )
    return tags(t)


def m24(n):
    t = re.sub(r"\.jar$", "", n, flags=re.I)
    t = re.sub(r"-\d+$", "", t)
    t = re.sub(r"-\d+(\.\d+)+\w*$", "", t)
    t = re.sub(r"_(?:Multiscreen|Touchscreen).*$", "", t, flags=re.I)
    t = re.sub(r"(?<=[a-z])(Multiscreen|Touchscreen)+.*$", "", t)
    return tags(sizes(t).replace("_", " ")) or t


def camel(t):
    if " " not in t.strip() and t.count(".") > 1:
        t = t.replace(".", " ")
    if " " in t.strip():
        return t
    t = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[a-z]{3})(?=\d)", " ", t)
    return re.sub(r" (Gameloft|EA(?: ?Mobile)?|Glu|THQ)$|^(EA ?SPORTS|EA|AMA|GL) (?=[A-Z\d])", "", t)


ROMAN = {
    "ii": "2",
    "iii": "3",
    "iv": "4",
    "vi": "6",
    "vii": "7",
    "viii": "8",
    "ix": "9",
    "xi": "11",
    "xii": "12",
    "xiii": "13",
}
STOP = {
    "the",
    "a",
    "an",
    "of",
    "and",
    "n",
    "in",
    "to",
    "for",
    "mobile",
    "game",
    "java",
    "edition",
    "deluxe",
    "new",
    "official",
    "from",
    "by",
    "with",
    "de",
    "la",
    "el",
    "le",
}
SHORT = [
    (re.compile(r"\bnfs\b", re.I), "need for speed"),
    (re.compile(r"\bNeedForSpeed\b", re.I), "need for speed"),
    (re.compile(r"(speed.*)\bmw\b", re.I), r"\1most wanted"),
    (re.compile(r"\bpop\b(?=.*\b(sot|ww|t2t|sands|warrior|two))", re.I), "prince of persia"),
    (re.compile(r"(persia.*)\bww\b", re.I), r"\1warrior within"),
    (re.compile(r"(persia.*|prince-)\bsot\b", re.I), r"\1sands of time"),
]


def full(t):
    for r, x in SHORT:
        t = r.sub(x, t)
    return t


def flat(t):
    return (
        "".join(c for c in unicodedata.normalize("NFKD", t.lower()) if not unicodedata.combining(c))
        .replace("'", "")
        .replace("’", "")
        .replace("&", " and ")
    )


SPORT = re.compile(
    r"fifa|\bpes\b|nba|nhl|nfl|madden|football|soccer|tennis|golf|ufc|wwe|moto ?gp|cricket|evolution|rally|racing|\bf1\b|formula|euro\b|olympic|championship|manager",
    re.I,
)


def words(t):
    w = [ROMAN.get(w, w) for w in re.findall(r"[^\W\d_]+|\d+", flat(full(t)))]  # 06 is 2006, and in sports so is 10
    return [
        "20" + x if re.fullmatch(r"0[1-9]", x) and i or re.fullmatch(r"1[0-7]", x) and i and SPORT.search(t) else x
        for i, x in enumerate(w)
    ]


def key(t):
    t = re.sub(r"\s*[-:]\s*the (official )?(mobile )?game$", "", t, flags=re.I)
    return "".join(w for w in words(t) if w not in ("the", "mobile", "and", "n")) or "".join(words(t))


def nums(t):
    w = words(t)
    return frozenset(
        str(int(x))
        for i, x in enumerate(w)
        if x.isdigit() and x != "1" and not (x == "3" and w[i + 1 : i + 2] == ["d"])
    )


def good(t):
    return (
        len(t) > 1
        and re.fullmatch(r"[\x20-\x7eÀ-ž’–]+", t)
        and not re.search(
            r"midlet|midp-ota|www|http|\.(com|ru|net|org)\b|^\d{4,}$|^(game|main|app|test|unknown|start|untitled)$",
            t,
            re.I,
        )
    )


J = {}
for sha, md5, size, m, classes, cls, big in db.execute("select * from jar"):
    J[sha] = dict(sha=sha, md5=md5, size=size, m=json.loads(m), classes=classes, cls=cls, big=big, at=[])
for item, z, name, size, sha in db.execute("select item,zip,name,size,sha from place"):
    J[sha]["at"].append((item, z, name))
RULES = doubles.rules()
for j in J.values():
    n = []
    for item, z, name in j["at"]:
        if item == "mobiles24j2me":
            n.append((m24(name.split("/")[-1]), 3))
    if j["sha"] in listed:
        n.append((listed[j["sha"]]["title"], 2.5))
    t = tidy(j["m"].get("midlet-name", ""))
    if good(t):
        n.append((camel(t), 2))
    for item, z, name in j["at"]:
        if item not in ("mobiles24j2me", "loose", "1000_J2ME_Games_Pack"):
            t = tidy(camel(sizes(re.sub(r"(\.\d)?\.jar$", "", name.split("/")[-1], flags=re.I))))
            if good(t):
                n.append((t, 1))
    if not n:  # nothing that says what it is, midp-ota.jar say: then the folder it is in may
        p = j["at"][0][2].split("/")
        n = [(camel(tidy(p[-2])) if len(p) > 1 and "midp-ota" in p[-1] else p[-1][:-4], 0)]
    j["names"] = [x for x in n if x[0]] or [(j["at"][0][2].split("/")[-1][:-4], 0)]
    # Two makers may have given two games one name; doubles.txt says what the one of them is called here.
    for a, who, b in RULES["@"]:
        if doubles.plain(j["names"][0][0]) == a and who in (j["m"].get("midlet-vendor") or "").lower():
            j["names"] = [(b, 3)]
    j["key"] = key(j["names"][0][0]) or j["names"][0][0]
G = collections.defaultdict(list)
for j in J.values():
    G[j["key"]].append(j)


def title(k):
    return max((x for j in G[k] for x in j["names"]), key=lambda x: x[1])[0]


T = {k: title(k) for k in G}
# A file that is in games of many names (a logo, a font) says nothing.
MANY = 6
where = collections.defaultdict(set)
res = collections.defaultdict(dict)
for sha, h, size in db.execute("select sha,h,size from res where size>=120"):
    where[h].add(J[sha]["key"])
    res[sha][h] = min(size, 20000)
own = {s: {h: v for h, v in r.items() if len(where[h]) <= MANY} for s, r in res.items()}
weight = {s: sum(r.values()) for s, r in own.items()}
# For each name a few of its JARs stand for all: those with the most of their own, no two with the same files.
by = collections.defaultdict(list)
for k, js in G.items():
    seen = set()
    for j in sorted(js, key=lambda j: -weight.get(j["sha"], 0)):
        f = frozenset(own.get(j["sha"], {}))
        if not f or f in seen or len(seen) >= 12:
            continue
        seen.add(f)
        for h in f:
            by[h].append(j["sha"])
share = collections.Counter()
for h, ss in by.items():
    if len(where[h]) < 2:
        continue
    for a in range(len(ss)):
        for b in range(a + 1, len(ss)):
            x, y = ss[a], ss[b]
            if J[x]["key"] != J[y]["key"]:
                share[(x, y) if x < y else (y, x)] += min(own[x][h], own[y][h])
best = collections.defaultdict(float)
for (x, y), s in share.items():
    f = s / min(weight[x], weight[y])
    f = f if s > 1500 else f * 0.3
    k = tuple(sorted((J[x]["key"], J[y]["key"])))
    best[k] = max(best[k], f)
parent = {k: k for k in G}


def root(k):
    while parent[k] != k:
        parent[k] = parent[parent[k]]
        k = parent[k]
    return k


def like(a, b):
    A, B = [w for w in words(a) if w not in STOP], [w for w in words(b) if w not in STOP]
    sa, sb = "".join(A), "".join(B)
    if not A or not B:
        return 0
    if sa in sb or sb in sa:
        return 1
    ini = lambda W: "".join(w[0] for w in W)
    if len(A) > 1 and ini(A) in B or len(B) > 1 and ini(B) in A:
        return 0.8
    S, U = set(A), set(B)
    return len(S & U) / min(len(S), len(U))


SEASON = re.compile(
    r"\b(winter|christmas|xmas|x-mas|halloween|summer|easter|valentine\w*|snow|lite|spring|santa|world cup|euro|tour)\b",
    re.I,
)


def joins(s, l, a, b):
    na, nb = nums(T[a]), nums(T[b])
    sea = set(map(str.lower, SEASON.findall(T[a]))) == set(map(str.lower, SEASON.findall(T[b])))
    if not sea:
        return False
    if na == nb:
        return s >= 0.35 and l >= 0.6 or s >= 0.88 or s >= 0.6 and l >= 0.3
    return s >= 0.95 and l >= 0.6 and (not na or not nb)


# What a person said are two games (doubles.txt) stays two, whatever they share: a bundle has the pictures of all in it.
TWO = RULES["#"]
apart = lambda a, b: frozenset((doubles.plain(T[a]), doubles.plain(T[b]))) in TWO
links = []
for (a, b), s in best.items():
    l = like(T[a], T[b])
    y = joins(s, l, a, b) and not apart(a, b)
    links.append((round(s, 3), round(l, 2), y, T[a], T[b]))
    if y:
        parent[root(a)] = root(b)
C = collections.defaultdict(list)
for k in G:
    C[root(k)].append(k)
# Many a game calls itself just Pinball or Bowling. Files under one name that have nothing in common,
# not a picture, a sound or a class, and whose file names say more than that, are other games.
PLAIN = {
    "bowling",
    "pinball",
    "tennis",
    "soccer",
    "football",
    "darts",
    "basketball",
    "poker",
    "chess",
    "sudoku",
    "solitaire",
    "blackjack",
    "snake",
    "golf",
    "cricket",
    "racing",
    "billiards",
    "pool",
    "snooker",
    "checkers",
    "memory",
    "dragon",
    "boxing",
    "hockey",
    "baseball",
    "volleyball",
    "rally",
    "puzzle",
    "mahjong",
    "domino",
    "hangman",
    "minigolf",
    "casino",
}
NOISE = set(
    "touch full screen multi new free best demo lite trial java phone mobile games version update final hd eng english rus russian ita spa ger fre pol por mod hack cheat money unlimited retail gold landscape portrait nokia samsung sony ericsson motorola siemens siemens lg by special edition plus pro sis zip copy net wap com jarbull jamba disney disneys popcap ozura sprite interactive goodliving mr living jacks jacado mfi mcs generic col mono gameloft ea glu thq namco taito sega konami capcom com2us cs exl nok ngage sie shuter sis landscape fullscreen qvga jad jar midlet vol volume original".split()
)


def said(j):
    """Its name inside, then those of the file."""
    t = camel(tidy(j["m"].get("midlet-name", "")))
    if good(t):
        yield t
    for item, z, name in j["at"]:
        n = name.split("/")[-1]
        t = m24(n) if item == "mobiles24j2me" else tidy(camel(sizes(re.sub(r"(\.\d)?\.jar$", "", n, flags=re.I))))
        if good(t):
            yield t


def beyond(t, base, j):
    """What `t` says more than `base`: the words, or nothing."""
    w = [x for x in words(re.sub(r"(?<=[a-z])(?=[A-Z])", " ", t)) if x not in STOP]
    b = "".join(x for x in words(base) if x not in STOP)
    v = flat(j["m"].get("midlet-vendor") or "").replace(" ", "")
    if not b or b not in "".join(w):
        return ()
    more = []
    rest = b
    for x in w:
        if rest.startswith(x):
            rest = rest[len(x) :]
        elif x in b or x[-1] == "s" and x[:-1] in b:
            continue
        elif (
            len(x) > 2 and x.isalpha() and x not in NOISE and not re.fullmatch(PHONE, x) and (b in PLAIN or x not in v)
        ):
            more.append(x)
    return tuple(sorted(more))


def split(js):
    n = len(js)
    par = list(range(n))

    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i

    name = max((x for j in js for x in j["names"]), key=lambda x: x[1])[0]
    base = min((T[j["key"]] for j in js), key=lambda t: len("".join(words(t))))
    more = [next(filter(None, (beyond(t, base, j) for t in said(j))), ()) for j in js]
    if not any(more):
        return [js]
    R = [set(own.get(j["sha"], {})) for j in js]
    K = [set(j["cls"].split(",")) if j["cls"] else set() for j in js]
    V = [
        re.sub(r"\W|gameloft(sa)?.*", "", flat(j["m"].get("midlet-vendor") or ""))
        if not re.search("gameloft", j["m"].get("midlet-vendor") or "", re.I)
        else "gameloft"
        for j in js
    ]
    for a in range(n):
        for b in range(a):
            if (
                more[a] == more[b]
                and (more[a] or V[a] == V[b])
                or len(R[a] & R[b]) >= max(1, 0.3 * min(len(R[a]), len(R[b])))
                or len(K[a] & K[b]) >= max(2, 0.25 * min(len(K[a]), len(K[b])))
            ):
                par[find(a)] = find(b)
    P = collections.defaultdict(list)
    for i in range(n):
        P[find(i)].append(i)
    keep, off = [], []
    # Where nearly half or more of the files say more, all are the game they name.
    for p in P.values():
        (off if len(P) > 1 and sum(bool(more[i]) for i in p) >= 0.4 * len(p) else keep).append(p)
    if not keep:
        keep.append(off.pop(max(range(len(off)), key=lambda i: len(off[i]))))
    for p in off:
        c = collections.Counter(camel(t) for i in p for t in said(js[i]) if beyond(t, base, js[i]))
        t = max(c, key=lambda t: (c[t], " " in t))
        for i in p:
            js[i]["names"] = [(t, 2.8)]
    return [[js[i] for p in keep for i in p]] + [[js[i] for i in p] for p in off]


parts = [p for ks in C.values() for p in split([j for k in ks for j in G[k]])]
# Those that were set apart may be a game that is there already.
home = {}
whole = []
for js in sorted(parts, key=len, reverse=True):
    k = key(collections.Counter(j["names"][0][0] for j in js).most_common(1)[0][0])
    if k in home:
        home[k] += js
    else:
        home[k] = js
        whole.append(js)
out = []
for js in whole:
    ks = {j["key"] for j in js}
    votes = collections.Counter()
    for j in js:
        for t, w in j["names"][:1] if j["names"][0][1] >= 3 else j["names"]:
            votes[t] += w**2
    top = max(votes, key=lambda t: (votes[t], -len(t)))
    out.append(
        dict(
            title=top,
            also=sorted({T[k] for k in ks} - {top}),
            jars=[
                dict(
                    sha=j["sha"].hex(),
                    size=j["size"],
                    big=j["big"],
                    vendor=j["m"].get("midlet-vendor"),
                    inside=j["m"].get("midlet-name"),
                    touch=j["m"].get("midlet-touch-support"),
                    name=j["names"][0][0],
                    classes=j["classes"],
                    at=j["at"],
                )
                for j in js
            ],
        )
    )
json.dump(out, open(OUT, "w"), ensure_ascii=False)
links.sort(reverse=True)
json.dump(links, open(OUT + ".links", "w"), ensure_ascii=False)
print(
    len(J),
    "jars",
    len(G),
    "names",
    len(out),
    "games;",
    sum(len(o["also"]) > 0 for o in out),
    "under more than one name; most names",
    sorted((len(o["also"]) for o in out), reverse=True)[:12],
)
