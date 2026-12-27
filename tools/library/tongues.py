"""Other files of the games, for their language: English where the first picks are in another, and the editions in other languages.
Reads what it needs out of the packs one by one (packs.py), and writes what each is written in to WORK/tongues.jsonl and the files worth trying into picks.json.
    tongues.py WORK [SECONDS]        goes on where it stopped"""

import collections
import concurrent.futures as cf
import io
import json
import os
import re
import struct
import sys
import time
import unicodedata
import zipfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import packs
import pick

# Words that sentences need and that games say, without their accents. One that two languages have counts for neither.
WORDS = {
    k: set(v.split())
    for k, v in dict(
        en="the you your and are with this have will can not press play level score new continue exit back select sound settings help high lives next loading please enter time all from when must use move key keys game over more yes off high start resume menu paused quit about instructions want",
        de="der die das und sie nicht spiel ist mit ein eine den dem auf fur von zu zum oder wird wenn sich werden kann konnen drucken taste weiter zuruck beenden hilfe neues punkte neu ja nein ende spielen einstellungen anleitung aus auswahlen ihre dein deine wahle fortsetzen laden gewonnen verloren hauptmenu runde musst alle",
        es="los las una con para que por juego jugar nivel puntos volver salir ayuda pulsa tu usted mas sonido opciones siguiente continuar nueva nuevo puntuacion estas esta este pero cuando tienes debes teclas tecla reiniciar vidas ganado perdido fin partida si seguro quieres cargando el sus al cada muy hasta anterior",
        fr="les des vous une pour avec dans est jeu niveau jouer votre sur pas ou au aux ce cette appuyez touche touches quitter retour aide partie suivant oui non nouveau nouvelle meilleurs vos plus son scores commencer reprendre chargement etes voulez perdu gagne regles tous toutes sont avez pouvez chaque",
        it="il che gli una per gioco con livello punti sei della delle dei del non premi tasto esci indietro aiuto nuova partita suono opzioni continua punteggio questo sono hai vuoi gioca vite caricamento successivo tutti quando devi ogni alla nel piu vinto perso istruzioni impostazioni si tuo tua usa",
        pt="voce nao uma para com jogo nivel jogar pontos seu sua sair voltar ajuda som sim novo nova continuar pontuacao pressione tecla teclas dos das os mais opcoes menu vidas ganhou perdeu quando pode deve cada em ao aos esta este fase recorde iniciar carregando instrucoes",
        pl="sie nie gra jest na poziom punkty graj gry wyjscie pomoc nowa dalej wstecz dzwiek tak masz aby przez twoj twoja nacisnij wybierz wynik koniec lub jak oraz czy ustawienia grze klawisz do ze",
        tr="bir oyun ve icin puan yeni seviye cikis geri yardim ses evet hayir devam sen oyna secenekler bu ile tusu basin tusuna kazandin olarak yukleniyor ayarlar en cok daha ana",
        id="yang anda permainan untuk dan dengan tidak keluar kembali mulai tekan bantuan suara ya lagi baru nilai dari ini akan pilih",
        vi="cua ban choi khong va duoc nguoi thoat tiep tuc diem moi phim huong dan am thanh nhan tro lai trong cac mot de",
        cs="hra na se je nebo uroven body konec zpet napoveda nova zvuk ano pokracovat hry pro si jsi hrat vyber stisknete klavesu jste jako tlacitko nastaveni kdyz ktere aby",
        hu="jatek az hogy egy es nem pont kilepes vissza segitseg uj hang igen folytatas jatekos szint nyomj gomb gombot ha vagy meg kell pontszam beallitasok",
        nl="het een van spel niet met je zijn op voor druk toets terug afsluiten hulp nieuw geluid ja nee doorgaan niveau aan uit als wordt kan naar deze instellingen spelen alle",
    ).items()
}
once = collections.Counter(w for v in WORDS.values() for w in v)
OF = {w: k for k, v in WORDS.items() for w in v if once[w] == 1}
MEDIA = re.compile(r"\.(png|gif|jpe?g|midi?|mmf|wav|amr|mp3|m3g|ott|mld|bmp|spf)$", re.I)


def plain(t):
    return "".join(
        c
        for c in unicodedata.normalize(
            "NFD", t.replace("ß", "ss").replace("ł", "l").replace("ı", "i").replace("đ", "d")
        )
        if not unicodedata.combining(c)
    ).lower()


def strings(b):
    """The texts in a class: what is left out are names of classes, methods and fields."""
    n = struct.unpack(">H", b[8:10])[0]
    i = 10
    k = 1
    out = []
    while k < n and i < len(b):
        t = b[i]
        if t == 1:
            l = struct.unpack(">H", b[i + 1 : i + 3])[0]
            s = b[i + 3 : i + 3 + l].decode("utf8", "replace")
            i += 3 + l
            if not re.fullmatch(r"[\w/$;<>()\[.-]*", s) or re.fullmatch(r"[A-Za-zÀ-ž]{2,}", s):
                out.append(s)
        elif t in (5, 6):
            i += 9
            k += 1
        else:
            i += {7: 3, 8: 3, 16: 3, 15: 4}.get(t, 5)
        k += 1
    return "\n".join(out)


def texts(d):
    n = 0
    with zipfile.ZipFile(io.BytesIO(d)) as z:
        for i in z.infolist():
            if (
                i.is_dir()
                or i.file_size > 600000
                or MEDIA.search(i.filename)
                or i.filename.upper().startswith("META-INF")
            ):
                continue
            n += i.file_size
            if n > 5e6:
                break
            try:
                b = z.read(i)
            except Exception:
                continue
            if b[:4] == b"\xca\xfe\xba\xbe":
                yield strings(b)
                continue
            if b.count(0) > len(b) * 0.3:
                yield b[len(b) % 2 if b[:1] != b"\0" else 0 :].decode("utf-16-be", "ignore")
                yield b[1:].decode("utf-16-be", "ignore")
            try:
                yield b.decode("utf8")
            except UnicodeDecodeError:
                yield b.decode("latin1")


# Other letters: words that games of these languages say, looked for in the bytes, since any two bytes could be a Chinese sign.
SIGNS = {
    "ru": "игра игры игру уровень меню выход нажмите очки очков для что чтобы это вы новая продолжить помощь назад звук если ваш все или настройки",
    "zh": "游戏 遊戲 开始 開始 返回 继续 繼續 音乐 音樂 按键 按鍵 退出 帮助 设置 关于 可以 确定 选择 选擇 我们 你的 一个",
    "ja": "ゲーム スタート です ます ください する から",
    "ko": "게임 시작 메뉴 종료 합니다 습니다 도움말 계속",
}


# Russian ones often have their own fonts, and with them old encodings: Gameloft KOI8-R, EA ISO 8859-5, many in capitals only.
# A word of two or three letters in one byte each could be anything, so those count in UTF-8 and UTF-16 only.
def ways(k, w):
    for x in {w, w.capitalize(), w.upper()}:
        for e in (
            ("utf8", "utf-16-be", "gb18030")
            if k == "zh"
            else ("utf8", "utf-16-be")
            if k != "ru" or len(w) < 4
            else ("utf8", "utf-16-be", "utf-16-le", "cp1251", "koi8-r", "iso8859-5")
        ):
            yield x.encode(e)


SEEK = [(k, w, set(ways(k, w))) for k, v in SIGNS.items() for w in v.split()]
# Tables of a game's own, where a letter is its place in the alphabet and something more: there the steps from one letter
# to the next are those of the word, whatever the table begins with. Words of menus, long enough to be no chance.
STEPS = [
    (k, w, p)
    for k, v, abcs in (
        (
            "ru",
            "продолжить настройки управление помощь уровень загрузка вернуться правила рекорды начать нажмите громкость",
            ("абвгдежзийклмнопрстуфхцчшщъыьэюя", "абвгдеёжзийклмнопрстуфхцчшщъыьэюя"),
        ),
        (
            "en",
            "continue settings controls options loading instructions resume select player",
            ("abcdefghijklmnopqrstuvwxyz",),
        ),
    )
    for w in v.split()
    for p in {bytes((a.index(y) - a.index(x)) & 255 for x, y in zip(w, w[1:])) for a in abcs}
]


def menus(b):
    """The words of menus in it, in any table that keeps the order of the alphabet."""
    s = [bytes((y - x) & 255 for x, y in zip(v, v[1:])) for v in (b, b[::2], b[1::2])]
    return {(k, w) for k, w, p in STEPS if any(p in v for v in s)}


def tongue(d):
    """How many words of each language it has, and how many different ones; under "menu" those of menus, Russian and English."""
    c = collections.Counter()
    signs = set()
    menu = set()
    with zipfile.ZipFile(io.BytesIO(d)) as z:
        for i in z.infolist():
            if (
                i.is_dir()
                or i.file_size > 600000
                or MEDIA.search(i.filename)
                or i.filename.upper().startswith("META-INF")
            ):
                continue
            try:
                b = z.read(i)
            except Exception:
                continue
            menu |= menus(b)
            for k, w, v in SEEK:
                n = sum(b.count(x) for x in v)
                if n:
                    c[k] += min(n, 40)
                    signs.add((k, w))
    seen = set()
    for t in texts(d):
        # Pictures and levels have letters by chance too, but no long runs of them.
        for r in re.findall(r"[A-Za-zÀ-ÖØ-öø-žẠ-ỹ ,.;:!?¡¿'’\"()/%+*#&\d\n\r\t-]{8,}", t):
            w = re.findall(r"[a-z]{2,}", plain(r))
            if sum(map(len, w)) < len(r) * 0.55:
                continue
            for x in w:
                if x in OF and (len(x) > 2 or len(r) >= 24):
                    c[OF[x]] += 1
                    seen.add(x)
    kinds = collections.Counter([OF[x] for x in seen] + [k for k, _ in signs])
    menu = [sum(k == l for k, _ in menu) for l in ("ru", "en")]
    return {**{k: [v, kinds[k]] for k, v in c.items() if v > 3}, **({"menu": menu} if any(menu) else {})}


def spoken(c):
    """The languages it surely has, the one with most words first: ten words or more, not one over and over."""
    c = dict(c)
    ru, en = c.pop("menu", (0, 0))
    if ru > 2:
        v, n = c.get("ru", (0, 0))
        c["ru"] = [v + 10 * ru, n + ru]
    if en > 3 and c.get("en", (0, 0))[1] < 6:
        c["en"] = [10 * en, 3 * en]
    if "ru" in c and c["ru"][1] < 3:
        del c["ru"]
    # A Russian file has English in it too: what the makers say of themselves, and of their other games.
    few = {k: v for k, (v, n) in c.items() if n > 2}
    many = {k: v for k, (v, n) in c.items() if v >= 10 and (n >= (9 if k == "fr" else 6) or k in SIGNS)}
    top = max(many.values(), default=0)
    if many.get("ru", 0) >= 15 and "en" in many and len(many) < 5:
        v, n = c["en"]
        own = (
            en > 3
            and en > ru
            and many["ru"] < 3 * v
            or ru < 3
            and n > 14
            and v > many["ru"]
            or n >= (15 if en > 2 else 25)
        )
        if not own:
            del many["en"], few["en"]
            top = max(many.values())
    # So has one in any other language, but few and by far fewer.
    if len(many) == 2 and "en" in many:
        v, n = c["en"]
        o = next(k for k in many if k != "en")
        if n < 15 and v < 0.5 * many[o] and en < 4:
            del many["en"]
            top = many[o]
    # Small games say ten words in all; those of English ones are known well enough.
    if not many:
        return ["en"] if few.get("en", 0) > 1.5 * max((v for k, v in few.items() if k != "en"), default=0) else []
    return [k for k, v in sorted(many.items(), key=lambda x: -x[1]) if v >= top * (0.2 if k not in SIGNS else 0.05)]


TAG = re.compile(
    r"(?i)(?:[_ \-.(\[](?:ita?|spa?|esp?|ger?|deu?|fre?|fra|pt|por|br|ptbr|pol?|pl|rus?|cze?|hun?|tur?|tr|nl|dut)(?=[_ \-.)\]]|$))|german|deutsch|spanish|espa[nñ]|french|fran[cç]ais|italian|portug|polish|polski|russian|t[uü]rk|czech|hungar|dutch"
)
# What a file is called, where it says so plainly: IT, _RUS, Spanish.
SAYS = dict(
    de="DE|GE|GER|DEU|(?i:german|deutsch)",
    es="ES|SP|SPA|ESP|(?i:spanish|espa[nñ]ol)",
    fr="FR|FRE|FRA|(?i:french|fran[cç]ais)",
    it="IT|ITA|(?i:italiano?)",
    pt="PT|POR|BR|PTBR|(?i:portugu[eê]se?s?)",
    pl="PL|POL|(?i:polish|polski)",
    ru="RU|RUS|(?i:russian|rus)",
    cs="CZ|CZE|(?i:czech)",
    hu="HU|HUN|(?i:hungarian)",
    tr="TR|TUR|(?i:turkish|t[uü]rk[cç]e)",
    nl="NL|DUT|(?i:dutch)",
    zh="CHN?|CN|CHI|(?i:chinese)",
    en="EN|ENG|UK|US|(?i:english|multi\\w*|eng)",
)
SAYS = {k: re.compile(rf"(?<![A-Za-z])(?:{v})(?![A-Za-z])") for k, v in SAYS.items()}


def said(names, title):
    """The one language that names of its file speak of, if the name of the game does not."""
    out = {
        k
        for n in names
        for k, r in SAYS.items()
        if r.search(re.sub(r"(?i)\.jar$", "", n.rsplit("/", 1)[-1]).replace("Mastiwap.Com", "")) and not r.search(title)
    }
    return next(iter(out)) if len(out) == 1 else None


def tongues(j, K, title, names=()):
    """All it is written in, the first language first; ['?'] when it does not say much."""
    L = spoken(K[j["sha"]]) if j["sha"] in K else [j["lang"]] if j.get("lang", "?") != "?" else []
    s = said(names, title)
    if s and s != "en":
        L = [s] + [l for l in L if l != s] if s in L else [s]  # its other words are what nobody translated
    return L or ["?"]


def wanted(jars, score):
    """The files worth trying, by language: English ones, then of every other language those that no English one speaks too."""
    out = [("en", sorted((j for j in jars if "en" in j["langs"]), key=lambda j: -score(j)))]
    for l in sorted({l for j in jars for l in j["langs"]} - {"en", "?"}):
        out.append((l, sorted((j for j in jars if l in j["langs"]), key=lambda j: (j["langs"][0] != l, -score(j)))))
    return out


def read(work, end, turn):
    out = []
    for j, a in turn:
        if time.time() > end:
            break
        try:
            out.append((j["sha"], tongue(packs.jar(work, j["sha"], a)), None))
        except Exception as e:
            out.append((j["sha"], None, (a, repr(e)[:120])))
    packs.close()
    return out


if __name__ == "__main__":
    WORK = sys.argv[1]
    END = time.time() + float(sys.argv[2]) if len(sys.argv) > 2 else 9e18
    F = WORK + "/tongues.jsonl"
    os.makedirs(WORK + "/jars", exist_ok=True)
    K = dict(json.loads(l) for l in open(F)) if os.path.exists(F) else {}
    P = json.load(open(WORK + "/picks.json"))
    at = {j["sha"]: g for g in json.load(open(WORK + "/groups.json")) for j in g["jars"]}
    out = open(F, "a")
    n = [0, 0]
    tried = set()

    # pick.py takes a file for English by a few words that every game has: one that says little of it is looked at too.
    def thin(j):
        return j["sha"] in pick.KNOWN and pick.KNOWN[j["sha"]][0]["en"] < (
            60 if re.search(r"(?i)gameloft|electronic ?arts|ea mobile", j["vendor"] or "") else 25
        )

    def jobs():
        """What is still to be read, pack by pack."""
        by = collections.defaultdict(list)
        for g in P:
            have = {j["sha"]: j["lang"] for j in g["jars"]}
            rest = {
                j["sha"]: j
                for s in have
                if s in at
                for j in at[s]["jars"]
                if j["classes"] and any(a[2].isascii() for a in j["at"])
            }
            one = g["jars"][0]
            first = tongues(one, K, g["title"])[0] if one["sha"] in K else one["lang"]
            for s, j in rest.items():
                if s in K or s in tried:
                    continue
                was = have.get(s)
                if (
                    first != "en"
                    and (was is None or s == one["sha"])
                    or was not in (None, "en")
                    or thin(j)
                    or was is None
                    and any(TAG.search(re.sub(r"\.jar$", "", a[2].rsplit("/", 1)[-1], flags=re.I)) for a in j["at"])
                ):
                    a = next(a for a in j["at"] if a[2].isascii())
                    by[a[0], a[1]].append((j, a))
        for v in by.values():
            v.sort(key=lambda x: x[1][2])
        return [v[i : i + 60] for v in by.values() for i in range(0, len(v), 60)]

    # Again when it is done: a game whose first file was no English after all has others.
    while time.time() < END and (turns := jobs()):
        print(
            sum(map(len, turns)),
            "files to look at,",
            sum(j["size"] for v in turns for j, _ in v) // 10**6,
            "MB",
            flush=True,
        )
        tried |= {j["sha"] for v in turns for j, _ in v}
        with cf.ProcessPoolExecutor(6) as x:
            for r in cf.as_completed([x.submit(read, WORK, END, t) for t in turns]):
                for sha, t, bad in r.result():
                    if bad:
                        n[1] += 1
                        print("not read:", *bad, flush=True)
                        continue
                    K[sha] = t
                    out.write(json.dumps([sha, t]) + "\n")
                    n[0] += 1
                out.flush()
                print(time.strftime("%H:%M:%S"), n, flush=True)
    print("read", n[0], "not read", n[1])
    # Into picks.json: the languages of what is there, and up to four more files for a language that has too few.
    more = 0
    for g in P:
        have = {j["sha"] for j in g["jars"]}
        pool = list(
            {
                x["sha"]: x
                for s in have
                if s in at
                for x in at[s]["jars"]
                if x["classes"] and any(a[2].isascii() for a in x["at"])
            }.values()
        )
        files = {x["sha"]: [a[2] for a in x["at"]] for x in pool}
        for j in g["jars"]:
            j["langs"] = tongues(j, K, g["title"], files.get(j["sha"], ()))
        new = [
            dict(
                sha=j["sha"],
                size=j["size"],
                at=next(a for a in j["at"] if a[2].isascii()),
                lang=(l := tongues(j, K, g["title"], files[j["sha"]]))[0],
                langs=l,
                score=round(pick.score(j), 2),
                less=0,
                vendor=j["vendor"],
                inside=j["inside"],
                said="%dx%d" % pick.dims(j)[:2],
                more=1,
            )
            for j in pool
            if j["sha"] not in have and j["sha"] in K
        ]
        keep = set()
        for l, js in wanted(new, lambda j: j["score"]):
            keep |= {j["sha"] for j in js[:4]}
        new = [j for j in new if j["sha"] in keep]
        more += len(new)
        g["jars"] += new
    json.dump(P, open(WORK + "/picks.json", "w"), ensure_ascii=False)
    c = collections.Counter("en" if any("en" in j["langs"] for j in g["jars"]) else g["jars"][0]["langs"][0] for g in P)
    print(more, "more files to try; games by their best language", c.most_common())
