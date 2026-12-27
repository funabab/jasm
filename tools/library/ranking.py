import re

from packs import ascii_place

SCREEN_IN_NAME = re.compile(r"(\d{2,3})[xX](\d{2,3})")
FOLDER_FOR_TWO_SCREENS = "128x160_y_240x320"
SCORES_BY_NAMED_SCREEN = {
    (240, 320): 4,
    (176, 220): 2.6,
    (176, 208): 2.6,
    (208, 208): 2.6,
    (240, 300): 2.6,
    (320, 240): 2.2,
    (352, 416): 2.2,
    (128, 160): 1.5,
    (132, 176): 1.5,
}
SMALLEST_FULL_SCREEN = 95
LIKELY_FAULTS = [
    (re.compile(r"demo|trial|\blite\b|preview", re.I), 2.5),
    (re.compile(r"www|mober|\.ru|x-mobila|by[ _-]|hack|mod\b|cheat|_ru\b|russian|rus\b", re.I), 0.8),
    (re.compile(r"ita\b|spa\b|ger\b|fre\b|portug|_(it|es|de|fr|pt|ru|pl)\b", re.I), 0.8),
]


def screen_in_name(jar):
    for _item, _pack, name in jar["at"]:
        size = SCREEN_IN_NAME.search(name.replace(FOLDER_FOR_TWO_SCREENS, ""))
        if size and int(size[1]) >= SMALLEST_FULL_SCREEN:
            return int(size[1]), int(size[2])
    return None


def likely_screen(jar):
    return screen_in_name(jar) or tuple(map(int, jar["big"].split("x")))


def likely_screen_text(jar):
    return "%dx%d" % likely_screen(jar)


def score_named_screen(width, height):
    return SCORES_BY_NAMED_SCREEN.get((width, height), 1 if height <= 160 else 0.6)


def score_largest_picture(jar, width, height):
    def fills(screen_width, screen_height):
        return abs(width - screen_width) <= 6 and height >= screen_height * 0.75

    if fills(240, 320) and height <= 330:
        return 3.6
    if fills(176, 208):
        return 2.3
    if fills(128, 160):
        return 1.4
    if fills(128, 128):
        return 1
    if width >= SMALLEST_FULL_SCREEN:
        return 1.6
    is_from_240x320_collection = any(item == "java-games-collection-4500" for item, _, _ in jar["at"])
    return 3.2 if is_from_240x320_collection else 2.4


def score(jar):
    width, height = likely_screen(jar)
    points = score_named_screen(width, height) if screen_in_name(jar) else score_largest_picture(jar, width, height)
    names = " ".join(name for _, _, name in jar["at"])
    if (width >= 240 and height >= 400) or (jar.get("touch") or "").lower() == "true":
        points -= 1.2
    if re.search(r"\bHD\b|landscape", names, re.I):
        points -= 1.2
    for fault, cost in LIKELY_FAULTS:
        if fault.search(names + " " + (jar.get("inside") or "")):
            points -= cost
    items = {item for item, _, _ in jar["at"]}
    if items & {"loose", "1000_J2ME_Games_Pack"}:
        points += 1.2
    if "mobiles24j2me" in items:
        points += 1
    return points + min(jar["size"], 700000) / 2e6


def describe_extra_file(jar, languages, **marks):
    return {
        "sha": jar["sha"],
        "size": jar["size"],
        "at": ascii_place(jar["at"]),
        "lang": languages[0],
        "langs": languages,
        "score": round(score(jar), 2),
        "less": 0,
        "vendor": jar["vendor"],
        "inside": jar["inside"],
        "said": likely_screen_text(jar),
        "more": 1,
        **marks,
    }
