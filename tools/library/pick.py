"""For every game the JARs worth trying, best first, taken out of the zips.  pick.py WORK"""

import base64
import io
import json
import multiprocessing as mp
import os
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import packs

GR, JD, OUT = (sys.argv[1] + x for x in ("/groups.json", "/jars", "/picks.json"))
os.makedirs(JD, exist_ok=True)
TOOL = re.compile(
    r"e-?books?\b|\breader|calculat|calend[ae]r|\bicq\b|messenger|browser|currency|dictionar|translat|converter|organi[sz]er|notepad|\bclock\b|alarm|stopwatch|\bgps\b|\be?-?mail|torch|flash ?light|remote control|time ?table|horoscop|bio ?r[iy]th?m|\bdemo app|\bsample\b|hello ?world|gameapi|periodic|metro map|exchange|budget|tip calc|\bbible\b|\bkoran\b|quran|cook ?book|recipe|wallpaper|screen ?saver|phone ?book|file ?(manager|explorer)|\bsms\b|midlet ?pascal|\btest(er)?\b|\bfax\b|\bems\b|\bmsn\b|\bzips?\b|area codes|\bquotes\b|websters|internet time|web ?viewer|moreco|^hello$|uidemo|remind|micro ?calc|benchmark|getprop|opera mini|facebook|twitter|whats ?app|youtube|google|\brss\b|\bradio\b|mp3|\bplayer\b(?! ?\d)|dial(er|ling)|\bspy ?call|call (record|block)|tuner|metronome|lyrics|phrase ?book|travel guide|wikipedia|encyclop|\bcamera\b|photo (edit|view)|barcode|qr code|weather|compass|unit conv|loan|\bbmi\b|pregnan|fertil|kamasutra guide|keyboard for|antivirus|jimm\b|ebuddy|nimbuzz|\bfm\b|ringtone|theme|magnifier|password|bluetooth (chat|file)|\bchat\b|telnet|\bssh\b|\bvnc\b",
    re.I,
)
GAME = re.compile(
    r"compass$(?<!qibla-compass)(?<!magic compass)(?<!^compass)|brain ?test|memory test|test (cricket|track|driving|series)|cricket|crash test|call of duty|cobra 11|radio (active|hitz)|balloon|zip (trix|zap)|love test|iq test|parking test|reflex|number test|mind (test|reader)|bible game|player.s lounge|camera cafe|waky|bomb sweeper|ghost camera|dimsum|naughty|kissing|palm reader|light player|broken heart",
    re.I,
)
WRAP = re.compile(
    r"nescube|\bvnes|\bnintendo\b|\bnes\b(?! ?t)|\bme ?boy|\bgame ?boy\b|\bvsun\b|\bsega emul|emulator", re.I
)
WORDS = {
    "en": "the you your and are with this game press play score new level",
    "es": "el los las que una para con juego nivel puntos jugar",
    "pt": "você não uma para com jogo nível jogar pontos seu",
    "fr": "les des vous une pour avec jeu niveau jouer votre est",
    "de": "der die das und sie nicht spiel punkte ist mit ein",
    "it": "il che una per gioco con livello punti sei della non",
    "pl": "się nie gra jest punkty graj na poziom",
    "tr": "bir oyun ve için puan yeni seviye",
    "id": "yang anda permainan untuk dan dengan tidak",
    "vi": "của bạn trò chơi không và được người",
    "cs": "hra na se je nebo úroveň body",
    "hu": "játék az hogy egy és nem pont",
    "nl": "het een van spel niet met je",
}
W = {w: l for l, ws in WORDS.items() for w in ws.split()}
MANY = {w for w in W if sum(w in ws.split() for ws in WORDS.values()) > 1}
B = {w.encode(): l for w, l in W.items() if w not in MANY}
RU = [
    w.encode(e)
    for w in ("игр", "уров", "ажми", "ыход", "меню", "Меню", "овая", "очк", "что", "Вы ", "вы ", "ваш", "для", "это")
    for e in ("utf8", "cp1251", "utf-16-be")
]


def lang(d):
    """What its texts are written in: counts per language, from classes and other files that are no pictures or sounds."""
    c = dict.fromkeys(WORDS, 0)
    cy = ch = 0
    try:
        z = zipfile.ZipFile(io.BytesIO(d))
    except Exception:
        return c, 0, 0
    n = 0
    for i in z.infolist():
        if (
            i.is_dir()
            or i.file_size > 400000
            or re.search(r"\.(png|gif|jpe?g|midi?|mmf|wav|amr|mp3|m3g|ott|mld|bmp)$", i.filename, re.I)
            or i.filename.upper().startswith("META-INF")
        ):
            continue
        n += i.file_size
        if n > 3e6:
            break
        try:
            b = z.read(i)
        except Exception:
            continue
        low = b.lower()
        for w in set(
            re.findall(rb"(?:[a-z]|\xc3[\x80-\xbf]|[\xc4\xc5\xc6][\x80-\xbf]|\xe1[\xba\xbb][\x80-\xbf]){2,}", low)
        ):
            k = B.get(w)
            if k:
                c[k] += min(low.count(b" " + w + b" ") + 1, 40)
        cy += sum(b.count(w) for w in RU)
        ch += len(re.findall(rb"(?:[\xe4-\xe9][\x80-\xbf][\x80-\xbf]){4,}", b))
        if b.count(0) > len(b) * 0.25:
            c["en"] += sum(b.count(w.encode("utf-16-be")) for w in (" the ", " you ", " press "))
    return c, cy, ch


def dims(j):
    for _item, _z, n in j["at"]:
        m = re.search(r"(\d{2,3})[xX](\d{2,3})", n.replace("128x160_y_240x320", ""))  # that pack has both
        if m and int(m[1]) >= 95:
            return int(m[1]), int(m[2]), 1
    w, h = map(int, j["big"].split("x"))
    return w, h, 0


def score(j):
    s = 0
    w, h, said = dims(j)
    touch = (j.get("touch") or "").lower() == "true"

    def wide(W, H):
        return abs(w - W) <= 6 and h >= H * 0.75

    if said:
        s += (
            4
            if (w, h) == (240, 320)
            else 2.6
            if (w, h) in ((176, 220), (176, 208), (208, 208), (240, 300))
            else 2.2
            if (w, h) in ((320, 240), (352, 416))
            else 1.5
            if (w, h) in ((128, 160), (132, 176))
            else 1
            if h <= 160
            else 0.6
        )
    else:
        s += (
            3.6
            if wide(240, 320) and h <= 330
            else 2.3
            if wide(176, 208)
            else 1.4
            if wide(128, 160)
            else 1
            if wide(128, 128)
            else 3.2
            if w < 95 and any(x[0] == "java-games-collection-4500" for x in j["at"])
            else 2.4
            if w < 95
            else 1.6
        )
    if w >= 240 and h >= 400 or touch:
        s -= 1.2
    if re.search(r"\bHD\b|landscape", " ".join(n for _, _, n in j["at"]), re.I):
        s -= 1.2
    names = " ".join(n for _, _, n in j["at"]) + " " + (j.get("inside") or "")
    if re.search(r"demo|trial|\blite\b|preview", names, re.I):
        s -= 2.5
    if re.search(r"www|mober|\.ru|x-mobila|by[ _-]|hack|mod\b|cheat|_ru\b|russian|rus\b", names, re.I):
        s -= 0.8
    if re.search(r"ita\b|spa\b|ger\b|fre\b|portug|_(it|es|de|fr|pt|ru|pl)\b", names, re.I):
        s -= 0.8
    i = {x[0] for x in j["at"]}
    s += 1.2 if i & {"loose", "1000_J2ME_Games_Pack"} else 0
    s += 1 if "mobiles24j2me" in i else 0
    return s + min(j["size"], 700000) / 2e6


# Files of the first list and of the landing page: they were looked at, so they always take part.
C = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../web/catalog/")


def hexed(gs):
    return {base64.urlsafe_b64decode(g["sum"] + "==").hex() for g in gs}


SHOW = hexed(json.load(open(C + "showcase.json")))
WAS = hexed(json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "looked.json")))["games"]) | SHOW
KNOWN = dict(json.loads(l) for l in open(JD + "/../lang.jsonl")) if os.path.exists(JD + "/../lang.jsonl") else {}


def take(j):
    k = j["sha"]
    if k not in KNOWN:
        KNOWN[k] = lang(packs.jar(sys.argv[1], k, next((a for a in j["at"] if a[2].isascii()), j["at"][0])))
        with open(JD + "/../lang.jsonl", "a") as f:
            f.write(json.dumps([k, KNOWN[k]]) + "\n")
    return KNOWN[k]


def game(g):
    js = sorted(
        (j for j in g["jars"] if any(n.isascii() for _, _, n in j["at"]) and j["classes"]), key=lambda j: -score(j)
    )
    out = []

    # Two to try, and a third when both say they are small and another does not.
    def big(j):
        return dims(j)[0] >= 230 or dims(j)[0] < 95

    js = js[:2] + ([] if any(map(big, js[:2])) else [j for j in js[2:] if big(j)][:1])
    js += [j for j in g["jars"] if j["sha"] in WAS and j not in js and any(a[2].isascii() for a in j["at"])]
    for j in js:
        c, cy, ch = take(j)
        en = c["en"]
        o = max((v, k) for k, v in c.items() if k != "en")
        s = score(j)
        if cy > 8 and cy > en * 0.4:
            s -= 2.6
            l = "ru"
        elif ch > 12 and ch > en * 0.5:
            s -= 2.6
            l = "zh"
        elif o[0] > 8 and o[0] > en * 1.2:
            s -= 1.6
            l = o[1]
        else:
            l = "en" if en > 5 else "?"
        out.append(
            dict(
                sha=j["sha"],
                size=j["size"],
                at=next(a for a in j["at"] if a[2].isascii()),
                lang=l,
                score=round(s, 2),
                less=round(score(j) - s, 2),
                vendor=j["vendor"],
                inside=j["inside"],
                said="%dx%d" % dims(j)[:2],
            )
        )
    out.sort(key=lambda j: (j["sha"] not in SHOW, -j["score"]))
    return dict(title=g["title"], also=g["also"], jars=out)


if __name__ == "__main__":
    print("", end="")
    G = json.load(open(GR))
    n = len(G)
    tools = [g for g in G if TOOL.search(g["title"]) and not GAME.search(g["title"])]
    wraps = [g for g in G if WRAP.search(g["title"]) or any(WRAP.search(a) for a in g["also"])]
    drop = {id(g) for g in tools + wraps}
    G = [g for g in G if id(g) not in drop]
    os.nice(10)
    with mp.Pool(4) as p:
        R = [r for r in p.imap_unordered(game, G, chunksize=20) if r["jars"]]
    R.sort(key=lambda r: r["title"].lower())
    json.dump(R, open(OUT, "w"), ensure_ascii=False)
    import collections

    print(
        n,
        "games;",
        len(tools),
        "are no games,",
        len(wraps),
        "are for consoles;",
        len(R),
        "left; first choices by language",
        collections.Counter(r["jars"][0]["lang"] for r in R).most_common(9),
        "by pack",
        collections.Counter(r["jars"][0]["at"][0] for r in R).most_common(),
    )
    json.dump(sorted(g["title"] for g in tools), open(OUT + ".tools", "w"), ensure_ascii=False)
