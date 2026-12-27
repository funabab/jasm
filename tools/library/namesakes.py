import collections
import re

from disjoint_sets import DisjointSets
from similarity import FILLER_WORDS
from titles import (
    PHONES,
    clean_title,
    fold,
    says_something,
    split_camel_case,
    title_from_file,
    title_from_mobiles24_file,
    title_words,
)

PLAIN_TITLES = {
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
WORDS_ABOUT_THE_FILE = set(
    "touch full screen multi new free best demo lite trial java phone mobile games version update final hd eng english"
    " rus russian ita spa ger fre pol por mod hack cheat money unlimited retail gold landscape portrait nokia samsung"
    " sony ericsson motorola siemens siemens lg by special edition plus pro sis zip copy net wap com jarbull jamba"
    " disney disneys popcap ozura sprite interactive goodliving mr living jacks jacado mfi mcs generic col mono"
    " gameloft ea glu thq namco taito sega konami capcom com2us cs exl nok ngage sie shuter sis landscape fullscreen"
    " qvga jad jar midlet vol volume original".split()
)
ANOTHER_GAME_FROM = 0.4


def vendor(jar):
    return jar["attributes"].get("midlet-vendor") or ""


def comparable_vendor(jar):
    return "gameloft" if re.search("gameloft", vendor(jar), re.I) else re.sub(r"\W", "", fold(vendor(jar)))


def titles_said(jar):
    inside = split_camel_case(clean_title(jar["attributes"].get("midlet-name", "")))
    if says_something(inside):
        yield inside
    for item, _pack, name in jar["at"]:
        file_name = name.split("/")[-1]
        title = title_from_mobiles24_file(file_name) if item == "mobiles24j2me" else title_from_file(file_name)
        if says_something(title):
            yield title


def words_beyond(title, base, jar):
    words = [w for w in title_words(re.sub(r"(?<=[a-z])(?=[A-Z])", " ", title)) if w not in FILLER_WORDS]
    base = "".join(word for word in title_words(base) if word not in FILLER_WORDS)
    if not base or base not in "".join(words):
        return ()
    vendor_letters = fold(vendor(jar)).replace(" ", "")
    beyond = []
    rest_of_base = base
    for word in words:
        if rest_of_base.startswith(word):
            rest_of_base = rest_of_base[len(word) :]
        elif word in base or (word[-1] == "s" and word[:-1] in base):
            continue
        elif (
            len(word) > 2
            and word.isalpha()
            and word not in WORDS_ABOUT_THE_FILE
            and not re.fullmatch(PHONES, word)
            and (base in PLAIN_TITLES or word not in vendor_letters)
        ):
            beyond.append(word)
    return tuple(sorted(beyond))


def share_enough(one, other, least, part):
    return len(one & other) >= max(least, part * min(len(one), len(other)))


def set_apart_namesakes(jars, titles, resources):
    base = min((titles[jar["key"]] for jar in jars), key=lambda title: len("".join(title_words(title))))
    beyond = [next(filter(None, (words_beyond(t, base, jar) for t in titles_said(jar))), ()) for jar in jars]
    if not any(beyond):
        return [jars]
    pictures = [set(resources[jar["sha"]]) for jar in jars]
    classes = [set(jar["classes"].split(",")) if jar["classes"] else set() for jar in jars]
    vendors = [comparable_vendor(jar) for jar in jars]
    related = DisjointSets(range(len(jars)))
    for one in range(len(jars)):
        for other in range(one):
            if (
                (beyond[one] == beyond[other] and (beyond[one] or vendors[one] == vendors[other]))
                or share_enough(pictures[one], pictures[other], 1, 0.3)
                or share_enough(classes[one], classes[other], 2, 0.25)
            ):
                related.join(one, other)
    parts = related.sets()
    namesakes = [
        part for part in parts if len(parts) > 1 and sum(bool(beyond[i]) for i in part) >= ANOTHER_GAME_FROM * len(part)
    ]
    rest = [part for part in parts if part not in namesakes]
    if not rest:
        rest.append(namesakes.pop(max(range(len(namesakes)), key=lambda i: len(namesakes[i]))))
    for part in namesakes:
        votes = collections.Counter(
            split_camel_case(title)
            for i in part
            for title in titles_said(jars[i])
            if words_beyond(title, base, jars[i])
        )
        title = max(votes, key=lambda title: (votes[title], " " in title))
        for i in part:
            jars[i]["names"] = [(title, 2.8)]
    return [[jars[i] for part in rest for i in part]] + [[jars[i] for i in part] for part in namesakes]
