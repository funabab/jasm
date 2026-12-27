import collections
import functools
import re

import decisions
from disjoint_sets import DisjointSets
from titles import ROMAN_NUMERALS

FILLER_WORDS = {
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
}
SYNONYMS = {**ROMAN_NUMERALS, "xmas": "christmas", "x-mas": "christmas"}
PHONE_MODEL = (
    r"(?:NOK(?:IA)?|SE|SAM|MOT|SIE|N)?[ -]?(?:x[67]5|t610|3100|3220|3300|3410|3510i?|3650|5100|5140|6020|6030|6100"
    r"|6101|6111|6230i?|6233|6260|6280|6300|6500|6600|6610i?|6630|6670|6680|6820|7210|7250i?|7260|7270|7610|7650|8800"
    r"|[KWZSJ]\d{3}i?|[CMS]X?[67][05]|[NE][5-9]\d|K75|S[4-9]0(?:v\d)?|DOJA|MIDP\d?)"
)
SCREEN_ENDING = re.compile(
    r"[\s_-]*(?:\bN|(?<=[a-z])N)?\s?(?:\b|(?<=[a-zN]))(?:240|176|128|132|208|320|360|352)[xX _]"
    r"(?:320|220|208|204|128|160|176|240|400|640|416)\b.*$"
)
PHONE_ENDING = re.compile(rf"(?:[\s_-]+|(?<=[a-z\d]))(?:ENG[ -]?)?{PHONE_MODEL}\s*$")
LANGUAGE_ENDING = re.compile(r"\s+\d{8}$|\s+(?:ENG|EN|Portugal)$|-ENG\b.*$")
UPLOADER_ENDING = re.compile(
    r"-(?:ENG|GER|CZE|MULTI|RUS|ITA|SPA|FRE)(?:-[SWK]\d+.*)?$|-?j2me(-\w+)?$|\s?-(?:kryak|Artemoff)$"
    r"|\s(?:sek700.*|serviak|kamarad|HTC P\d{4}|SEC|dali360|EN GEN.*|Nokia\w+ (?=EN).*|\d{3,4}x\d{3}\S*)$"
    r"|: Mastiwap\.Com$"
    r"|[-\s](?:Etty|N\d0 SMPDA|N\d{2}(?: EN(?: \d)?)?|N6\d{3}|NOK N\d\d en|SEclub Team|All Screens)$"
    r"|(?<=\w)-(?:taka|riolatino)$|: riolatino$|[\s-]+(?:leo5354|stuart2773)$",
    re.I,
)
WORD_BOUNDARY = re.compile(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Za-z]{2})(?=\d)")
PUBLISHER_PREFIX = re.compile(r"\b(com2us|c2s|smpda|gameloft|jamdat|lm|l m) +(?=\w)", re.I)
YEAR = re.compile(r"(19|20)\d\d")
YEAR_WITHOUT_SPACE = re.compile(r"(?<=[A-Za-z]{2})(?=(?:19|20)\d\d\b(?!$)|(?:19|20)[01]\d$)")
SAME_NAME_NEEDS = 0.3
SAME_WORDS_NEED = 0.6
ANOTHER_YEAR_NEEDS = 0.85
WORTH_A_LOOK = 0.5
LONGEST_TITLE = 60


@functools.cache
def bare_title(title):
    bare = SCREEN_ENDING.sub("", title)
    bare = PHONE_ENDING.sub("", bare)
    bare = LANGUAGE_ENDING.sub("", bare)
    bare = UPLOADER_ENDING.sub("", bare).strip(" -_:")
    if len(re.sub(r"\W", "", bare)) < 3:
        return title
    return bare if bare == title else bare_title(bare)


def bare_words(title):
    title = bare_title(title).replace("'n'", " n ").replace("'", "").replace("’", "").replace("&", " and ")
    words = re.findall(r"[^\W\d_]+|\d+", WORD_BOUNDARY.sub(" ", title).lower())
    return [SYNONYMS.get(word, word) for word in words]


def bare_key(title):
    words = bare_words(title)
    key = "".join(word for word in words if word not in FILLER_WORDS)
    return key if len(key) > 2 else "".join(words)


def unordered_key(title):
    words = re.sub(r"\b[23]\s?d\b", "", " ".join(bare_words(title))).split()
    return "".join(
        sorted(word for word in words if word not in FILLER_WORDS and word != "1" and not YEAR.fullmatch(word))
    )


def years(title):
    return {word for word in bare_words(title) if YEAR.fullmatch(word)}


class Entries:
    def __init__(self, games):
        self.by_title = collections.defaultdict(set)
        self.by_any_name = collections.defaultdict(set)
        self.by_comparable_name = collections.defaultdict(set)
        for index, game in enumerate(games):
            self.by_title[game["title"]].add(index)
            self.by_title[decisions.comparable(game["title"])].add(index)
            for name in [game["title"], *game["also"]]:
                self.by_any_name[name].add(index)
                self.by_comparable_name[decisions.comparable(name)].add(index)

    def named(self, name):
        comparable = decisions.comparable(name)
        return (
            self.by_title.get(name)
            or self.by_title.get(comparable)
            or self.by_any_name.get(name)
            or self.by_comparable_name.get(comparable)
            or ()
        )


def shared_parts(entries, links):
    shared = {}
    for part, _similarity, _joined, name, other_name in links:
        for one in entries.by_any_name.get(name, ()):
            for other in entries.by_any_name.get(other_name, ()):
                if one != other:
                    pair = min(one, other), max(one, other)
                    shared[pair] = max(part, shared.get(pair, 0))
    return shared


def may_share_a_maker(makers, other_makers):
    return not makers or not other_makers or bool(makers & other_makers)


def join_same_names(games, groups, shared, different, maker_of):
    makers = [{maker for jar in game["jars"] if (maker := maker_of(jar["vendor"]))} for game in games]
    same_key = collections.defaultdict(list)
    for index, game in enumerate(games):
        same_key[bare_key(game["title"])].append(index)
    for indexes in same_key.values():
        for position, other in enumerate(indexes):
            for one in indexes[:position]:
                if decisions.are_different(different, games[one]["title"], games[other]["title"]):
                    continue
                if shared.get((one, other), 0) >= SAME_NAME_NEEDS or may_share_a_maker(makers[one], makers[other]):
                    groups.join(other, one)


def are_same_words(title, other_title, shared):
    if shared < SAME_WORDS_NEED or not unordered_key(title) or unordered_key(title) != unordered_key(other_title):
        return False
    if years(title) == years(other_title):
        return True
    return shared >= ANOTHER_YEAR_NEEDS and not (years(title) and years(other_title))


def mark_translations(games, entries, rules):
    for title, _english, language in rules.translations:
        for index in entries.named(title):
            for jar in games[index]["jars"]:
                jar["called"] = rules.renamed.get(decisions.comparable(title), title)
                if language:
                    jar["lang"] = language
                    jar["langs"] = [language]


def apply_decisions(entries, groups, rules):
    pairs = rules.same + [(title, english) for title, english, _language in rules.translations]
    unknown = [pair for pair in pairs if not entries.named(pair[0]) or not entries.named(pair[1])]
    if unknown:
        print(len(unknown), "decisions of doubles.txt about a name that no file has:", unknown)
    for title, other_title in pairs:
        first, *others = [*entries.named(title), *entries.named(other_title)] or [None]
        for other in others:
            groups.join(other, first)


def joined_game(games):
    first = games[0]
    if len(games) == 1:
        return first
    names = {name for game in games for name in [game["title"], *game["also"]]}
    return {
        "title": first["title"],
        "also": sorted(names - {first["title"]}),
        "jars": sorted((jar for game in games for jar in game["jars"]), key=lambda jar: -jar.get("score", 0)),
    }


def join_doubles(games, links, maker_of):
    rules = decisions.read_rules()
    entries = Entries(games)
    groups = DisjointSets(range(len(games)))
    shared = shared_parts(entries, links)

    def are_different(one, other):
        return decisions.are_different(rules.different, games[one]["title"], games[other]["title"])

    join_same_names(games, groups, shared, rules.different, maker_of)
    for (one, other), part in shared.items():
        if not are_different(one, other) and are_same_words(games[one]["title"], games[other]["title"], part):
            groups.join(other, one)
    mark_translations(games, entries, rules)
    apply_decisions(entries, groups, rules)

    decided_names = {decisions.comparable(rule[1]) for rule in rules.same + rules.translations}

    def by_best_title(index):
        title = games[index]["title"]
        is_decided = decisions.comparable(title) in decided_names
        return not is_decided, len(bare_words(title)), -len(games[index]["jars"])

    joined = [joined_game([games[i] for i in sorted(group, key=by_best_title)]) for group in groups.sets()]
    left_apart = {}
    for (one, other), part in shared.items():
        if part >= WORTH_A_LOOK and groups.find(one) != groups.find(other) and not are_different(one, other):
            names = games[one]["title"], games[other]["title"]
            left_apart[names] = max(part, left_apart.get(names, 0))
    return joined, sorted(([part, *names] for names, part in left_apart.items()), reverse=True)


def spells_out(short, long):
    short_words = [word for word in bare_words(short) if word not in FILLER_WORDS]
    long_words = [word for word in bare_words(long) if word not in FILLER_WORDS]

    def matches(i, j):
        if i == len(short_words):
            return j == len(long_words)
        if j < len(long_words) and short_words[i] == long_words[j] and matches(i + 1, j + 1):
            return True
        return any(
            len(short_words[i]) == count
            and "".join(word[0] for word in long_words[j : j + count]) == short_words[i]
            and matches(i + 1, j + count)
            for count in (2, 3, 4)
            if j + count <= len(long_words)
        )

    return short_words != long_words and matches(0, 0)


def is_written_in_words(name):
    long_enough = all(len(word) > 2 or word in FILLER_WORDS for word in bare_words(name))
    return " " in name and long_enough and not name.islower()


def with_words_apart(title, names):
    is_camel_case = re.search(r"[a-z][A-Z]", title)
    if " " in title or not (is_camel_case or not re.search("[A-Z]", title[1:])):
        return None
    for name in names:
        if bare_key(name) == bare_key(title) and is_written_in_words(name):
            has_small_words = {"and", "n", "of", "the", "in", "a"} & set(bare_words(name)[1:])
            if is_camel_case or has_small_words:
                return bare_title(name)
    return title


def with_and(title, names, votes):
    if "and" in bare_words(title):
        return title
    for name in names:
        if bare_key(name) == bare_key(title) and "and" in bare_words(name) and votes[name] >= 0.4 * votes[title]:
            return bare_title(name)
    return title


def best_name(game, votes, renamed):
    title = game["title"]
    if decisions.comparable(title) in renamed:
        return renamed[decisions.comparable(title)]
    names = [title, *(name for name, _ in votes.most_common() if name != title)]
    names += [name for name in game["also"] if name not in votes]
    apart = with_words_apart(title, names)
    title = with_and(title, names, votes) if apart is None else apart
    title = next((bare_title(name) for name in names if len(name) < LONGEST_TITLE and spells_out(title, name)), title)
    without_publisher = PUBLISHER_PREFIX.sub("", title)
    if len(without_publisher) > 5:
        title = without_publisher
    title = YEAR_WITHOUT_SPACE.sub(" ", bare_title(title))
    title = re.sub(r"^[^\w('\"¿¡]+(?=\w)", "", title)
    return renamed.get(decisions.comparable(title), title)
