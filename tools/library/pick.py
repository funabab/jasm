import collections
import json
import multiprocessing as mp
import os
import re

import packs
from files import looked_at_games, read_json, read_json_lines, showcase_games, step_arguments, write_json
from jar_files import read_files_with_text
from ranking import SMALLEST_FULL_SCREEN, likely_screen, likely_screen_text, score

TOOL = re.compile(
    r"e-?books?\b|\breader|calculat|calend[ae]r|\bicq\b|messenger|browser|currency|dictionar|translat|converter"
    r"|organi[sz]er|notepad|\bclock\b|alarm|stopwatch|\bgps\b|\be?-?mail|torch|flash ?light|remote control|time ?table"
    r"|horoscop|bio ?r[iy]th?m|\bdemo app|\bsample\b|hello ?world|gameapi|periodic|metro map|exchange|budget|tip calc"
    r"|\bbible\b|\bkoran\b|quran|cook ?book|recipe|wallpaper|screen ?saver|phone ?book|file ?(manager|explorer)|\bsms\b"
    r"|midlet ?pascal|\btest(er)?\b|\bfax\b|\bems\b|\bmsn\b|\bzips?\b|area codes|\bquotes\b|websters|internet time"
    r"|web ?viewer|moreco|^hello$|uidemo|remind|micro ?calc|benchmark|getprop|opera mini|facebook|twitter|whats ?app"
    r"|youtube|google|\brss\b|\bradio\b|mp3|\bplayer\b(?! ?\d)|dial(er|ling)|\bspy ?call|call (record|block)|tuner"
    r"|metronome|lyrics|phrase ?book|travel guide|wikipedia|encyclop|\bcamera\b|photo (edit|view)|barcode|qr code"
    r"|weather|compass|unit conv|loan|\bbmi\b|pregnan|fertil|kamasutra guide|keyboard for|antivirus|jimm\b|ebuddy"
    r"|nimbuzz|\bfm\b|ringtone|theme|magnifier|password|bluetooth (chat|file)|\bchat\b|telnet|\bssh\b|\bvnc\b",
    re.I,
)
GAME_NAMED_LIKE_A_TOOL = re.compile(
    r"compass$(?<!qibla-compass)(?<!magic compass)(?<!^compass)|brain ?test|memory test"
    r"|test (cricket|track|driving|series)|cricket|crash test|call of duty|cobra 11|radio (active|hitz)|balloon"
    r"|zip (trix|zap)|love test|iq test|parking test|reflex|number test|mind (test|reader)|bible game|player.s lounge"
    r"|camera cafe|waky|bomb sweeper|ghost camera|dimsum|naughty|kissing|palm reader|light player|broken heart",
    re.I,
)
CONSOLE_EMULATOR = re.compile(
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
LANGUAGES_WITH_WORD = collections.Counter(word for words in WORDS.values() for word in words.split())
LANGUAGE_OF_WORD = {
    word.encode(): language
    for language, words in WORDS.items()
    for word in words.split()
    if LANGUAGES_WITH_WORD[word] == 1
}
RUSSIAN = [
    word.encode(encoding)
    for word in ("игр", "уров", "ажми", "ыход", "меню", "Меню", "овая", "очк", "что", "Вы ", "вы ", "ваш", "для", "это")
    for encoding in ("utf8", "cp1251", "utf-16-be")
]
WORD_IN_UTF8 = re.compile(rb"(?:[a-z]|\xc3[\x80-\xbf]|[\xc4\xc5\xc6][\x80-\xbf]|\xe1[\xba\xbb][\x80-\xbf]){2,}")
CHINESE_IN_UTF8 = re.compile(rb"(?:[\xe4-\xe9][\x80-\xbf][\x80-\xbf]){4,}")
SURELY_LARGE_SCREEN = 230


def count_words(jar):
    counts = dict.fromkeys(WORDS, 0)
    russian = chinese = 0
    try:
        for content in read_files_with_text(jar, 400000, 3e6):
            lower = content.lower()
            for word in set(WORD_IN_UTF8.findall(lower)):
                if word in LANGUAGE_OF_WORD:
                    counts[LANGUAGE_OF_WORD[word]] += min(lower.count(b" " + word + b" ") + 1, 40)
            russian += sum(content.count(word) for word in RUSSIAN)
            chinese += len(CHINESE_IN_UTF8.findall(content))
            if content.count(0) > len(content) * 0.25:
                counts["en"] += sum(content.count(word.encode("utf-16-be")) for word in (" the ", " you ", " press "))
    except Exception:
        return counts, russian, chinese
    return counts, russian, chinese


def main_language(counts, russian, chinese):
    english = counts["en"]
    most, other = max((count, language) for language, count in counts.items() if language != "en")
    if russian > 8 and russian > english * 0.4:
        return "ru", 2.6
    if chinese > 12 and chinese > english * 0.5:
        return "zh", 2.6
    if most > 8 and most > english * 1.2:
        return other, 1.6
    return "en" if english > 5 else "?", 0


def may_be_large(jar):
    width = likely_screen(jar)[0]
    return width >= SURELY_LARGE_SCREEN or width < SMALLEST_FULL_SCREEN


def choose_jars(jars, looked_at):
    in_reach = [jar for jar in jars if packs.ascii_place(jar["at"])]
    best_first = sorted((jar for jar in in_reach if jar["classes"]), key=lambda jar: -score(jar))
    chosen, others = best_first[:2], best_first[2:]
    if not any(map(may_be_large, chosen)):
        chosen += [jar for jar in others if may_be_large(jar)][:1]
    return chosen + [jar for jar in in_reach if jar["sha"] in looked_at and jar not in chosen]


def read_and_count_words(job):
    work, sha, places = job
    return sha, count_words(packs.read_jar(work, sha, packs.ascii_place(places)))


def count_words_of(work, jars):
    counted = dict(read_json_lines(work.word_counts))
    jobs = {jar["sha"]: (work, jar["sha"], jar["at"]) for jar in jars if jar["sha"] not in counted}
    with mp.Pool(4) as pool, open(work.word_counts, "a") as results:
        for sha, counts in pool.imap_unordered(read_and_count_words, jobs.values(), chunksize=20):
            counted[sha] = counts
            results.write(json.dumps([sha, counts]) + "\n")
    return counted


def describe_pick(jar, word_counts):
    language, cost = main_language(*word_counts[jar["sha"]])
    points = score(jar)
    return {
        "sha": jar["sha"],
        "size": jar["size"],
        "at": packs.ascii_place(jar["at"]),
        "lang": language,
        "score": round(points - cost, 2),
        "less": round(points - (points - cost), 2),
        "vendor": jar["vendor"],
        "inside": jar["inside"],
        "said": likely_screen_text(jar),
    }


def main():
    work = step_arguments("Chooses the files of each game that are worth trying, the best first.").work
    os.nice(10)
    games = read_json(work.groups)
    tools = [g for g in games if TOOL.search(g["title"]) and not GAME_NAMED_LIKE_A_TOOL.search(g["title"])]
    emulators = [g for g in games if any(map(CONSOLE_EMULATOR.search, [g["title"], *g["also"]]))]
    dropped = {id(game) for game in tools + emulators}
    showcase = showcase_games()
    looked_at = looked_at_games().keys() | showcase.keys()
    chosen = [(game, choose_jars(game["jars"], looked_at)) for game in games if id(game) not in dropped]
    word_counts = count_words_of(work, [jar for _, jars in chosen for jar in jars])
    picks = []
    for game, jars in chosen:
        described = [describe_pick(jar, word_counts) for jar in jars]
        described.sort(key=lambda jar: (jar["sha"] not in showcase, -jar["score"]))
        if described:
            picks.append({"title": game["title"], "also": game["also"], "jars": described})
    picks.sort(key=lambda game: game["title"].lower())
    write_json(work.picks, picks)
    write_json(work.tools, sorted(game["title"] for game in tools))
    first_choices = [game["jars"][0] for game in picks]
    print(
        f"{len(games)} games; {len(tools)} are no games, {len(emulators)} are for consoles; {len(picks)} left;",
        "first choices by language",
        collections.Counter(jar["lang"] for jar in first_choices).most_common(9),
        "by pack",
        collections.Counter(jar["at"][0] for jar in first_choices).most_common(),
    )


if __name__ == "__main__":
    main()
