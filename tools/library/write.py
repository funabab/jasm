"""The list for the site from what was found out.  write.py WORK [OUT.json]
A game is on it when one of its JARs plays. One entry for a game: by an English file when one plays, and `in` has
the best file of every language that one does not speak, {"it": {"title", "file", ...}}. `speaks` are the languages a
file can really be had in (speak.py), because it goes by the phone's or, with `asks`, asks for one; English alone is not said."""

import base64
import collections
import io
import json
import math
import multiprocessing as mp
import os
import re
import sys
import urllib.parse
import zipfile

P, PL, JD, ZJ = (sys.argv[1] + x for x in ("/picks.json", "/plays.jsonl", "/jars", "/zips.json"))
H = os.path.dirname(os.path.abspath(__file__))
OUT = sys.argv[2] if len(sys.argv) > 2 else H + "/../../web/catalog/archive.json"
sys.path.insert(0, H)
SAID = json.load(open(sys.argv[1] + "/attrs.json"))
SHOW = {
    base64.urlsafe_b64decode(g["sum"] + "==").hex(): g for g in json.load(open(H + "/../../web/catalog/showcase.json"))
}
import doubles
import packs
import survey

plays = {}
old = json.load(open(H + "/looked.json"))
was = {base64.urlsafe_b64decode(g["sum"] + "==").hex(): g for g in old["games"]}
for l in open(PL):
    r = json.loads(l)
    plays[r["sha"]] = r
MAKERS = [
    ("Gameloft", r"game ?loft"),
    ("EA Mobile", r"\bea\b|electronic arts|jamdat|ea mobile|eamobile"),
    ("Glu", r"\bglu\b|sorrent|i-?fone|macrospace"),
    ("Digital Chocolate", r"digital choc|sumea"),
    ("THQ", r"\bthq"),
    ("Disney", r"disney|living mobile"),
    ("Mr.Goodliving", r"goodliving"),
    ("Fishlabs", r"fishlabs"),
    ("HandyGames", r"handy-?games"),
    ("In-Fusio", r"in-?fusio"),
    ("Namco", r"namco"),
    ("Sega", r"\bsega"),
    ("Konami", r"konami"),
    ("Capcom", r"capcom"),
    ("Inlogic", r"inlogic"),
    ("Hands-On Mobile", r"hands-?on|mforma"),
    ("Elite", r"elite"),
    ("Player X", r"player ?x"),
    ("Vivendi", r"vivendi|sierra"),
    ("Mobile Scope", r"mobile ?scope"),
    ("Siemens", r"siemens"),
    ("Nokia", r"nokia"),
    ("Kiloo", r"kiloo"),
    ("Digital Red", r"digital ?red"),
    ("RealArcade", r"realarcade|real ?networks|real arcade"),
    ("Com2uS", r"come?2us|com 2 us"),
    ("Gamevil", r"gamevil"),
    ("Square Enix", r"square ?enix|eidos"),
    ("Ubisoft", r"ubi ?soft"),
    ("AMA", r"^ama\b|anymobile"),
    ("Twistbox", r"twistbox|waat|charismathics"),
    ("I-play", r"i-?play"),
    ("Superscape", r"superscape"),
    ("Jamba", r"jamba|jamster"),
    ("Artificial Life", r"artificial life"),
    ("Herocraft", r"hero ?craft"),
    ("Qplaze", r"q ?plaze"),
    ("Micazook", r"micazook"),
    ("Infospace", r"info ?space"),
    ("Mobile2win", r"mobile2win"),
    ("Indiagames", r"india ?games"),
    ("Rovio", r"rovio"),
    ("PopCap", r"pop ?cap"),
    ("Taito", r"taito"),
    ("Atari", r"atari"),
    ("Activision", r"activision"),
    ("Sony Pictures", r"sony pictures|sony online"),
    ("Vodafone", r"vodafone"),
    ("Lemonquest", r"lemon ?quest"),
    ("Gamelion", r"gamelion|blstream"),
    ("Bluesky", r"blue ?sky"),
    ("Net Lizard", r"net ?lizard|netliz"),
    ("Oxygen", r"oxygen"),
]
JUNK = re.compile(
    r"^(unknown|vendor|midlet.*|sun.*|noname|none|na|n/a|default|company|your .*|my .*|test.*|java.*|j2me.*|user|admin|author|home|private|.{0,2}|.*(www|http|\.(com|net|ru|cn|org|in|ua|mobi)|crack|hack|\bby\b|retail|team|\d{5}|wap|warez|konno|masyaka|serviak|users|seus|freud|pascha|unknown|[_*@]).*)$",
    re.I,
)


def maker(v):
    v = re.sub(r"\(kryak\)", "", v or "", flags=re.I)
    v = re.sub(r"^\W*\(?c\)\s*(\d{4})?\s*", "", (v or "").strip(), flags=re.I)
    for n, r in MAKERS:
        if re.search(r, v, re.I):
            return n
    v = re.sub(
        r",?\s*\b(inc|ltd|llc|gmbh|s\.?a\.?|s\.?r\.?[lo]\.?|co|corp|corporation|limited|b\.?v|oy|ab|a/s|plc|pty|pvt|technologies|sp\.? ?z.*)\b\.?.*$",
        "",
        v,
        flags=re.I,
    ).strip(" ,.©(")
    v = re.split(r"\s*[,/|]|\s+(?:retail|cracked)\b", v, flags=re.I)[0].strip()  # who made it, not who passed it on
    return (
        None
        if JUNK.match(v) or not re.fullmatch(r"[\x20-\x7eÀ-ž]{3,32}", v) or not re.search("[A-Za-z]{2}", v)
        else v.title()
        if v.isupper() and len(v) > 5
        else v
    )


SMALL = r"Of|And|To|In|On|For|A|An|Vs|At|By|Or|With|From|De|La|El|Los|Le"
CAPS = re.compile(
    r"\b(csi|ny|nba|nfl|nhl|mlb|pga|fifa|pes|ufc|wwe|wwf|gt|rf|ama|atv|bmx|f1|usa|uk|fbi|cia|ufo|uefa|wrc|dtm|nyc|sms|rpg|ea|la|tv|dj|pc|wsop|mtv|bbc|gta|nfs|lma|tna|espn|xxx|wtc|bmw|vw|ww2|wwii|3d|2d)\b",
    re.I,
)


def title(t):
    t = re.sub(r"\s+", " ", t.replace("’", "'")).strip(" -.,:_/")
    t = re.sub(r"\s+-\s+(?=\S)", ": ", t, count=1)
    t = re.sub(r"^((?:19|20)\d\d)(?=[A-Z])", r"\1 ", t)
    if t.isupper() and len(t) > 5 or t.islower():
        t = CAPS.sub(lambda m: m[1].upper(), re.sub(r"[A-Za-zÀ-ž']+", lambda m: m[0].capitalize(), t))
    t = re.sub(rf"(?<=[^:] )({SMALL})(?= )", lambda m: m[1].lower(), t)
    t = re.sub(r"\b(of|in|to|on|for|from|and|at|with|by|into|over|under) The\b", r"\1 the", t)
    t = re.sub(r"\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Xiii)\b", lambda m: m[1].upper(), t)
    t = re.sub(r"\b(3|2)d\b", r"\1D", t)
    t = re.sub(r"'S\b", "'s", t)
    # Apostrophes that file names cannot have.
    t = re.sub(
        r"\b(Dont|Cant|Wont|Lets|Its a|Worlds|Assassins|Schumachers|Clancys|Sids|Meiers|Hells|Beckhams|Tonys|Hawks|Conans|Devils|Kings|Ripleys|Whos|Thats|Im)\b(?= )",
        lambda m: {
            "Dont": "Don't",
            "Cant": "Can't",
            "Wont": "Won't",
            "Lets": "Let's",
            "Its a": "It's a",
            "Assassins": "Assassin's",
            "Schumachers": "Schumacher's",
            "Clancys": "Clancy's",
            "Meiers": "Meier's",
            "Whos": "Who's",
            "Thats": "That's",
            "Im": "I'm",
            "Ripleys": "Ripley's",
        }.get(m[1], m[1]),
        t,
    )
    return t[:1].upper() + t[1:]


# Names that promise nudity, and what the game itself says of itself.
ADULT = re.compile(
    r"(?<![av])xxx\b|\bxxx|\bsex(?!t(et|ant|on)|s?mith)|sexo\b|\bplay ?(mate|boy)|tones ?of ?love|\bstrip(per|pers|tease|ping|poker)?\b|striptease|\berot|porn|\bnudes?\b|\bnaked|\bnudist|kama ?sutra|hentai|\bboobs?|bikini|\bbabes?\b|\badults?\b|lingerie|\bputas?\b|sperm|condom|hooters|\bpenis|\bmilfs?\b|topless|\bescort|brothel|\bbdsm|\bfetish|\bhorny|\bslut|\bwhore|\borgasm|pin-?up|undress|\bcum\b|\btits?\b|\bmanga girls|\bsluts?|gigolo|\bhot (girls?|chicks?)|girls gone wild|penthouse|hustler|private (dancer|show)|dirty (jack|girls|sanchez)|virgin(s|ity)?\b(?! (mobile|racing))|kissing (?!game)|love position|\bg-?string|peep ?show|voyeur|jenna jameson",
    re.I,
)
# The folders the collections keep such games in; their names alone say nothing ("Winter Tale", "GoldGirl: Anna").
KEPT = re.compile(r"(^|/)((Se)?XXX(_\(\d+\))?|Erotic|[^/]*\(XXX\))/")
NOT = re.compile(
    r"air ?strip|strip ?(mall|mine|cartoon)|comic strip|babes? in toyland|sussex|essex|\bbabe ?ruth|baby", re.I
)
STRONG = re.compile(
    rb"(?<![a-z])(striptease|undress|topless|erotic|boobs|nipple|porn|horny|orgasm|penis|vagina|panties|hentai|blowjob|tits|masturbat|naked|nude|stripper)(?:s|es|ed|ing|ion)?(?![a-z])"
)


def words(sha):
    said = set()
    with zipfile.ZipFile(io.BytesIO(packs.jar(sys.argv[1], sha, FROM[sha]))) as z:
        for i in z.infolist():
            if i.file_size > 400000 or re.search(r"\.(png|gif|jpe?g|midi?|mmf|wav|amr)$", i.filename, re.I):
                continue
            try:
                b = z.read(i).lower()
            except Exception:
                continue
            if b.count(0) > len(b) * 0.3:
                b = b.replace(b"\0", b"")
            # Only words in a sentence count: the word lists of crosswords have them all.
            for m in STRONG.finditer(b):
                if (b[max(0, m.start() - 12) : m.start()] + b[m.end() : m.end() + 12]).count(b" ") >= 2:
                    said.add(m[1].decode())
    return sorted(said)


def grown(names, said):
    n = " | ".join(re.sub(r"(?<=[a-z])(?=[A-Z])", " ", x) for x in names if x)
    if ADULT.search(NOT.sub(" ", n)):
        return "name"
    # Quizzes ask about everything.
    if re.search(r"trivia|quiz|\btp\b|power of 10|hackers", n, re.I):
        return None
    return (
        "text"
        if len(said) >= 4 or "undress" in said and {"naked", "nude", "topless", "striptease"} & set(said)
        else None
    )


def address(at):
    item, z, n = at
    if item == "loose":
        return n if n.startswith("https:") else "https://archive.org/cors/" + urllib.parse.quote(n)
    if item == "1000_J2ME_Games_Pack":
        return n
    return (
        "https://archive.org/download/"
        + urllib.parse.quote(item)
        + "/"
        + urllib.parse.quote(z)
        + "/"
        + "/".join(urllib.parse.quote(x) for x in n.split("/"))
    )


def summ(h):
    return base64.urlsafe_b64encode(bytes.fromhex(h)).decode().rstrip("=")


for s, g in was.items():
    plays.setdefault(
        s, dict(sha=s, md5="", screen=g["screen"], still=g.get("still", ""), verdict="plays")
    )  # tried before
for r in plays.values():  # a screen a person found, also for a file that was played before that
    if x := survey.KNOWN.get(r["md5"], {}).get("screen"):
        r["screen"] = x


def area(s):
    return math.prod(map(int, s.split("x")))


def fit(screen, j, L=None):
    # The screen it really has, then the language, then the order it was picked in.
    w, h = map(int, screen.split("x"))
    s = (
        4
        if (w, h) == (240, 320)
        else 3.6
        if w == 240 and 260 <= h <= 330
        else 3
        if w == 240
        else 2.6
        if 200 <= w < 240
        else 2.4
        if w in (320, 352)
        else 2.2
        if w >= 170
        else 1.4
        if w >= 128
        else 1
    )
    L = L or j.get("langs") or [j["lang"]]
    return (
        s
        - (0 if "en" in L else 0.6 if "?" in L else 9)
        + 0.2 * (len(L) > 1)
        - 0.5 * (len(L) == 2 and L[1] == "en")
        + (1.5 if j["sha"] in was else 0)
        + (99 if j["sha"] in SHOW else 0)
        - g["jars"].index(j) * 0.05
    )


SPEAK = (
    dict(json.loads(l) for l in open(sys.argv[1] + "/speak.jsonl"))
    if os.path.exists(sys.argv[1] + "/speak.jsonl")
    else {}
)


def speech(j):
    """The languages a visitor can have the file in, and whether it asks for one. Of the words it has of others nobody gets to see any."""
    L = j.get("langs") or [j["lang"]]
    k = survey.KNOWN.get(plays[j["sha"]]["md5"], {})
    if "langs" in k or len(L) < 2:
        return L, bool(k.get("asks"))
    s = SPEAK.get(j["sha"], {})
    f, a = s.get("follows") or [], s.get("asks") or []
    # One that goes by the phone may ask besides; what it goes by is enough then, if that is as much.
    if f and len(f) >= len(a):
        return f, False
    if len(a) > 2:
        return a, True  # the names of two may be in any text
    unclear[j["sha"]] = L
    return L[:1], False


unclear = {}
odd = []
rows = []
why = collections.Counter()
notes = []
untried = 0
ask = []
rank = {}
GAMES, LEFT = doubles.join(json.load(open(P)), json.load(open(sys.argv[1] + "/groups.json.links")), maker)
CALLED = collections.defaultdict(collections.Counter)
SHELF = collections.defaultdict(set)
FROM = {j["sha"]: j["at"] for g in GAMES for j in g["jars"]}
AT = {j["sha"]: i for i, g in enumerate(GAMES) for j in g["jars"]}
for x in json.load(open(sys.argv[1] + "/groups.json")):
    i = next((AT[j["sha"]] for j in x["jars"] if j["sha"] in AT), None)
    if i is not None:
        CALLED[i].update(j["name"] for j in x["jars"])
        SHELF[i].update(a[2].rpartition("/")[0] + "/" for j in x["jars"] for a in j["at"])
for g in GAMES:
    for j in g["jars"]:
        # Seen by a person: known.json has the languages of files that show none of their words, or others.
        if L := survey.KNOWN.get(plays.get(j["sha"], {}).get("md5"), {}).get("langs"):
            j["langs"] = L
            j["lang"] = L[0]
for i, g in enumerate(GAMES):
    g["title"] = doubles.name(g, CALLED[i])
    ok = [
        j
        for j in g["jars"]
        if (r := plays.get(j["sha"]))
        and (r["verdict"] == "plays" or survey.KNOWN.get(r["md5"], {}).get("plays"))
        and int(r["screen"].split("x")[0]) >= 96
    ]
    j = max(ok, key=lambda j: fit(plays[j["sha"]]["screen"], j), default=None)
    if not j:
        if all(j["sha"] in plays for j in g["jars"][:3]):
            why[plays[g["jars"][0]["sha"]]["verdict"]] += 1
        else:
            untried += 1
        continue
    r = plays[j["sha"]]
    o = was.get(j["sha"])
    t = SHOW[j["sha"]]["title"] if j["sha"] in SHOW else title(g["title"])
    k = survey.KNOWN.get(r["md5"], {})
    if (
        len(t) < 2
        or re.fullmatch(
            r"(?=.*\d)(?=.*[a-z][A-Z])(?=.*[A-Z]{3})\w{8,}|\d+_\w+|(?=(?:.*\d){5})[A-Fa-f\d]{10,}|Bluetooth_\w+", t
        )
        or re.fullmatch(r"[\d\W]+", t)
        and len(t) > 5
    ):
        why["no name"] += 1
        continue
    v = next(
        (m for m in [maker(j["vendor"])] + [maker(x["vendor"]) for x in g["jars"]] + [o and o.get("maker")] if m), None
    )
    e = dict(
        title=t,
        maker=v,
        file=SHOW[j["sha"]]["file"] if j["sha"] in SHOW else address(j["at"]),
        size=j["size"],
        sum=summ(j["sha"]),
        screen=k.get("screen") or (o or r)["screen"],
        still=k.get("still") or (o["still"] if o else r.get("still", "")),
        attrs={**SAID.get(j["sha"], {}), **(o or {}).get("attrs", {}), **k.get("attrs", {})} or None,
    )
    if k.get("turn"):
        e["turn"] = k["turn"]  # drawn sideways (web/src/emulator/player/rotation.ts)
    e = {k: x for k, x in e.items() if x or k == "still"}
    speaks, asks = speech(j)
    other = {}
    if "?" in speaks:
        speaks = ["und"]
    if j["sha"] in unclear:
        odd.append((t, unclear[j["sha"]]))
    if speaks != ["en"]:
        e["speaks"] = sorted(speaks, key=lambda l: l != "en")
    if asks:
        e["asks"] = True
    for l in sorted({l for x in ok for l in speech(x)[0]} - {*speaks, "en", "?"}):
        x = max(
            (x for x in ok if l in speech(x)[0]),
            key=lambda x: fit(plays[x["sha"]]["screen"], x, ["en"]) + (x.get("langs", [""])[0] == l),
        )
        p = plays[x["sha"]]
        kx = survey.KNOWN.get(p["md5"], {})
        if math.sqrt(area(p["screen"]) / area(r["screen"])) < 0.6:
            why["edition for a much smaller screen"] += 1
            continue
        q = dict(
            title=x.get("called") and title(x["called"]),
            file=address(x["at"]),
            size=x["size"],
            sum=summ(x["sha"]),
            screen=p["screen"],
            still=kx.get("still") or p.get("still", ""),
            asks=speech(x)[1] or None,
            attrs={**SAID.get(x["sha"], {}), **(was.get(x["sha"]) or {}).get("attrs", {}), **kx.get("attrs", {})}
            or None,
        )
        if kx.get("turn"):
            q["turn"] = kx["turn"]
        other[l] = {k: v for k, v in q.items() if v or k == "still"}
    if other:
        e["in"] = other
    rows.append(e)
    rank[id(rows[-1])] = fit(r["screen"], j)
    ask.append(([t, j["inside"], urllib.parse.unquote(e["file"]).split("/")[-1]], j["sha"]))
# Reading the JARs takes minutes, so what they say is kept, by the words looked for.
WD = sys.argv[1] + "/words.json"
W = json.load(open(WD)) if os.path.exists(WD) else {}
if W.get("for") != STRONG.pattern.decode():
    W = {"for": STRONG.pattern.decode()}
new = [s for _, s in ask if s not in W]
with mp.get_context("fork").Pool(6) as p:
    W.update(zip(new, p.imap(words, new, chunksize=20)))
json.dump(W, open(WD, "w"))
for r, (names, s) in zip(rows, ask):
    ad = grown(names, W[s]) or any(map(KEPT.search, SHELF[AT[s]])) and "folder"
    if ad:
        r["adult"] = True
    if ad == "text":
        notes.append(r["title"])
# One spelling for a maker: the one most of its games have.
spelt = collections.defaultdict(collections.Counter)


def same_maker(m):
    return re.sub(
        r"(studio|game|mobile|app|solution|interactive|software|entertainment)s$", r"\1", re.sub(r"\W", "", m.lower())
    )


for r in rows:
    if r.get("maker"):
        spelt[same_maker(r["maker"])][r["maker"]] += 1
for r in rows:
    if r.get("maker"):
        r["maker"] = max(spelt[same_maker(r["maker"])].items(), key=lambda x: (x[1], " " in x[0], x[0]))[0]
# Two by one name and one maker are one game after all; by two makers they are two.
twins = collections.defaultdict(list)
RULES = doubles.rules()
ONE = {
    doubles.plain(a): RULES[">"].get(doubles.plain(b), b)
    for a, b, _ in RULES["="]
    if doubles.plain(a) != doubles.plain(b)
}


def flat(t):
    return re.sub(r"\W|\bthe\b", "", re.sub(r"\band\b|&", "n", t.lower().replace("'", "")))


for r in rows:
    k = doubles.plain(r["title"])
    r["title"] = RULES[">"].get(k, r["title"])
    if k in ONE:
        r["title"] = ONE[k]
        r["told"] = 1
    twins[flat(r["title"])].append(r)
for v in twins.values():
    v.sort(key=lambda r: -rank[id(r)])
    seen = []
    for r in v:
        if any(
            r.pop("told", 0) or v[0].pop("told", 0) or r.get("maker") == x or not r.get("maker") or not x for x in seen
        ):
            r["drop"] = 1
            why["the same name twice"] += 1
        else:
            seen.append(r.get("maker"))
for r in rows:
    r.pop("told", 0)
rows = [r for r in rows if "drop" not in r]
rows.sort(key=lambda g: g["title"].lower())
Z = json.load(open(ZJ))
used = collections.Counter()
from_packs = {}
for g in [x for r in rows for x in (r, *r.get("in", {}).values())]:
    u = urllib.parse.unquote(g["file"] if g["file"].startswith("https:") else old["base"] + g["file"])
    u = re.sub(r"^https://archive\.org/(download|cors)/", "", u)
    m = re.match(r"(.+?\.zip)/", u)
    used[m[1] if m else u] += 1
for p in used:
    z = next((z for z in Z if z["item"] + "/" + z["name"] == p), None)
    from_packs[p] = dict(size=z["size"], sha1=z["sha1"]) if z else None
with open(OUT, "w") as f:
    f.write(
        '{{\n "name": {},\n "base": {},\n "packs": {{\n  {}\n }},\n "games": [\n  '.format(
            json.dumps(old["name"]),
            json.dumps(old["base"]),
            ",\n  ".join(json.dumps(k) + ": " + json.dumps(v) for k, v in sorted(from_packs.items())),
        )
        + ",\n  ".join(json.dumps(r, ensure_ascii=False) for r in rows)
        + "\n ]\n}\n"
    )
print(
    len(rows),
    "games,",
    untried,
    "not tried yet, left out:",
    dict(why),
    "| adult",
    sum("adult" in r for r in rows),
    "of them by their text",
    len(notes),
    notes[:40],
)
print(used.most_common(50))
print("packs without a checksum", [p for p, v in from_packs.items() if not v])
tongues = collections.Counter(l for r in rows for l in r.get("in", {}))
print("games with another edition for a language", sum("in" in r for r in rows), tongues.most_common())
print(
    "several languages in one file",
    sum(len(r.get("speaks", ())) > 1 for r in rows),
    "of them ask",
    sum("asks" in r for r in rows),
    "| neither goes by the phone nor asks",
    len(odd),
    odd[:60],
)
print("without a maker", sum("maker" not in r for r in rows), "without a still", sum(not r["still"] for r in rows))
gone = [g["title"] for s, g in was.items() if summ(s) not in {r["sum"] for r in rows}]
print("of the first list now by another file or gone:", len(gone))
# Pairs that share half of their pictures or more and are two games by their names: for a person to look at, see doubles.txt.
seen = set()
pairs = []
for s, a, b, i, j in LEFT:
    x = (a, b)
    if x not in seen:
        seen.add(x)
        pairs.append([s, a, b])
json.dump(pairs, open(sys.argv[1] + "/pairs.json", "w"), ensure_ascii=False)
print("pairs left apart", len(pairs))
