"""The second look at names: which entries of picks.json are one game after all, and which of its names a game goes by.
doubles.txt has what a person decided: `A = B` are one game, `A # B` are two, `A > B` names A B,
`A ~ B` are one in two languages: B is its English name, and who gets A's files sees A.
`A ~ru B` says the language too, where no script can tell.
`A @Maker > B` calls that maker's game B: two makers gave two games one name."""

import collections
import os
import re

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
    "from",
    "by",
    "with",
    "de",
    "la",
    "el",
    "le",
    "col",
    "color",
    "colour",
    "eng",
    "en",
    "free",
    "full",
}  # said on one file and not on the other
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
    "xmas": "christmas",
    "x-mas": "christmas",
}
MODEL = r"(?:NOK(?:IA)?|SE|SAM|MOT|SIE|N)?[ -]?(?:x[67]5|t610|3100|3220|3300|3410|3510i?|3650|5100|5140|6020|6030|6100|6101|6111|6230i?|6233|6260|6280|6300|6500|6600|6610i?|6630|6670|6680|6820|7210|7250i?|7260|7270|7610|7650|8800|[KWZSJ]\d{3}i?|[CMS]X?[67][05]|[NE][5-9]\d|K75|S[4-9]0(?:v\d)?|DOJA|MIDP\d?)"


def bare(t):
    """The name without the phone or the screen it was cut for."""
    u = re.sub(
        r"[\s_-]*(?:\bN|(?<=[a-z])N)?\s?(?:\b|(?<=[a-zN]))(?:240|176|128|132|208|320|360|352)[xX _](?:320|220|208|204|128|160|176|240|400|640|416)\b.*$",
        "",
        t,
    )
    u = re.sub(rf"(?:[\s_-]+|(?<=[a-z\d]))(?:ENG[ -]?)?{MODEL}\s*$", "", u)
    u = re.sub(r"\s+\d{8}$|\s+(?:ENG|EN|Portugal)$|-ENG\b.*$", "", u)
    u = re.sub(
        r"(?i)-(?:ENG|GER|CZE|MULTI|RUS|ITA|SPA|FRE)(?:-[SWK]\d+.*)?$|-?j2me(-\w+)?$|\s?-(?:kryak|Artemoff)$|\s(?:sek700.*|serviak|kamarad|HTC P\d{4}|SEC|dali360|EN GEN.*|Nokia\w+ (?=EN).*|\d{3,4}x\d{3}\S*)$|: Mastiwap\.Com$|[-\s](?:Etty|N\d0 SMPDA|N\d{2}(?: EN(?: \d)?)?|N6\d{3}|NOK N\d\d en|SEclub Team|All Screens)$|(?<=\w)-(?:taka|riolatino)$|: riolatino$|[\s-]+(?:leo5354|stuart2773)$",
        "",
        u,
    ).strip(" -_:")
    return t if len(re.sub(r"\W", "", u)) < 3 else u if u == t else bare(u)


def words(t):
    t = bare(t)
    t = re.sub(
        r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Za-z]{2})(?=\d)",
        " ",
        t.replace("'n'", " n ").replace("'", "").replace("’", "").replace("&", " and "),
    )
    return [ROMAN.get(w, w) for w in re.findall(r"[^\W\d_]+|\d+", t.lower())]


def key(t):
    w = words(t)
    s = "".join(x for x in w if x not in STOP)
    return s if len(s) > 2 else "".join(w)


def loose(t):
    w = [
        x
        for x in re.sub(r"\b[23]\s?d\b", "", " ".join(words(t))).split()
        if x not in STOP and x != "1" and not re.fullmatch(r"(19|20)\d\d", x)
    ]
    return "".join(sorted(w))


def years(t):
    return {x for x in words(t) if re.fullmatch(r"(19|20)\d\d", x)}


def plain(t):
    """A name as doubles.txt is compared with it: which file of a game is read first may change its capitals and signs."""
    return re.sub(r"[\W_]+", " ", t.casefold()).strip() or t


def rules():
    p = os.path.join(os.path.dirname(os.path.abspath(__file__)), "doubles.txt")
    R = {"=": [], "~": [], "#": set(), ">": {}, "@": []}
    for l in open(p) if os.path.exists(p) else ():
        m = re.match(r"(.+?) ([=~#>])([a-z]{2})? (.+?)\s*$", l)
        if not m or l.startswith("//"):
            continue
        if m[2] == ">" and (w := re.match(r"(.+) @(.+)", m[1])):
            R["@"].append((plain(w[1]), w[2].lower(), m[4]))
        elif m[2] in "=~":
            R[m[2]].append((m[1], m[4], m[3]))
        elif m[2] == "#":
            R["#"].add(frozenset((plain(m[1]), plain(m[4]))))
        else:
            R[">"][plain(m[1])] = m[4]
    return R


def join(P, links, maker):
    """Entries that are one game become one. What was left apart although it shares half or more is told, most alike first."""
    R = rules()
    n = len(P)
    par = list(range(n))
    at = collections.defaultdict(set)
    near = collections.defaultdict(set)

    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i

    for i, g in enumerate(P):
        for t in [g["title"], *g["also"]]:
            at[t].add(i)
            near[plain(t)].add(i)
    who = [{m for j in g["jars"] if (m := maker(j["vendor"]))} for g in P]

    def apart(i, j):
        return frozenset((plain(P[i]["title"]), plain(P[j]["title"]))) in R["#"]

    share = {}
    for s, l, y, a, b in links:
        for i in at[a]:
            for j in at[b]:
                if i != j:
                    share[min(i, j), max(i, j)] = max(s, share.get((min(i, j), max(i, j)), 0))
    keys = collections.defaultdict(list)
    for i, g in enumerate(P):
        keys[key(g["title"])].append(i)
    for v in keys.values():
        for x in range(len(v)):
            for y in range(x):
                i, j = v[y], v[x]
                if not apart(i, j) and (share.get((i, j), 0) >= 0.3 or not who[i] or not who[j] or who[i] & who[j]):
                    par[find(j)] = find(i)
    for (i, j), s in share.items():
        a, b = P[i]["title"], P[j]["title"]
        if (
            not apart(i, j)
            and s >= 0.6
            and loose(a)
            and loose(a) == loose(b)
            and (years(a) == years(b) or s >= 0.85 and not (years(a) and years(b)))
        ):
            par[find(j)] = find(i)
    called = collections.defaultdict(set)
    for i, g in enumerate(P):
        called[g["title"]].add(i)
        called[plain(g["title"])].add(i)

    # As it is written, then but for capitals and signs; a name an entry goes by, then one that a file of it says.
    def meant(t):
        return called.get(t) or called.get(plain(t)) or at.get(t) or near.get(plain(t)) or ()

    lost = [f"{a} {o} {b}" for o in "=~" for a, b, _ in R[o] if not meant(a) or not meant(b)]
    if lost:
        print(len(lost), "decisions of doubles.txt about a name that no file has:", lost)
    for a, _, l in R["~"]:
        for i in meant(a):
            for j in P[i]["jars"]:
                j["called"] = R[">"].get(plain(a), a)
                if l:
                    j["lang"] = l
                    j["langs"] = [l]
    for a, b, _ in R["="] + R["~"]:
        v = [*meant(a), *meant(b)]
        for i in v:
            par[find(i)] = find(v[0])
    C = collections.defaultdict(list)
    for i in range(n):
        C[find(i)].append(i)
    out = []
    first = {plain(b) for _, b, _ in R["="] + R["~"]}  # of two that are one, the second name stays
    for v in C.values():
        v.sort(key=lambda i: (plain(P[i]["title"]) not in first, len(words(P[i]["title"])), -len(P[i]["jars"])))
        g = P[v[0]]
        if len(v) > 1:
            g = dict(
                title=g["title"],
                also=sorted({t for i in v for t in [P[i]["title"], *P[i]["also"]]} - {g["title"]}),
                jars=sorted((j for i in v for j in P[i]["jars"]), key=lambda j: -j.get("score", 0)),
            )
        out.append(g)
    left = sorted(
        (
            (s, P[i]["title"], P[j]["title"], i, j)
            for (i, j), s in share.items()
            if s >= 0.5 and find(i) != find(j) and not apart(i, j)
        ),
        reverse=True,
    )
    return out, left


COMMON = re.compile(r"\b(com2us|c2s|smpda|gameloft|jamdat|lm|l m) +(?=\w)", re.I)


def covers(short, long):
    """Whether `long` says in full what `short` cuts: TR Underworld, Tomb Raider Underworld."""
    a = [w for w in words(short) if w not in STOP]
    b = [w for w in words(long) if w not in STOP]

    def go(i, j):
        if i == len(a):
            return j == len(b)
        if j < len(b) and a[i] == b[j] and go(i + 1, j + 1):
            return True
        return any(
            len(a[i]) == k and "".join(w[0] for w in b[j : j + k]) == a[i] and go(i + 1, j + k)
            for k in (2, 3, 4)
            if j + k <= len(b)
        )

    return a != b and go(0, 0)


def name(g, votes):
    """The best of its names; `votes` counts how often its files say each."""
    R = rules()
    t = g["title"]
    if plain(t) in R[">"]:
        return R[">"][plain(t)]
    have = [t] + [x for x, _ in votes.most_common() if x != t] + [x for x in g["also"] if x not in votes]
    # One word that others write as several, then a lost "and", then what is cut written in full, then without the phone's or the publisher's name.
    k = key(t)
    n = votes[t]

    def apart(x):
        return " " in x and all(len(w) > 2 or w in STOP for w in words(x)) and not x.islower()

    if " " not in t and (re.search(r"[a-z][A-Z]", t) or not re.search("[A-Z]", t[1:])):
        t = next(
            (
                bare(x)
                for x in have
                if key(x) == k
                and apart(x)
                and (re.search(r"[a-z][A-Z]", t) or {"and", "n", "of", "the", "in", "a"} & set(words(x)[1:]))
            ),
            t,
        )
    elif "and" not in words(t):
        t = next((bare(x) for x in have if key(x) == k and "and" in words(x) and votes[x] >= 0.4 * n), t)
    for x in have:
        if covers(t, x) and len(x) < 60:
            t = bare(x)
            break
    u = COMMON.sub("", t)
    t = u if len(u) > 5 else t
    t = re.sub(
        r'^[^\w(\'"¿¡]+(?=\w)', "", re.sub(r"(?<=[A-Za-z]{2})(?=(?:19|20)\d\d\b(?!$)|(?:19|20)[01]\d$)", " ", bare(t))
    )
    return R[">"].get(plain(t), t)
