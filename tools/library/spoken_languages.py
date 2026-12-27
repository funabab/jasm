import re

from language_words import WORDS_IN_OTHER_SCRIPTS

LANGUAGE_IN_FILE_NAME = re.compile(
    r"(?:[_ \-.(\[](?:ita?|spa?|esp?|ger?|deu?|fre?|fra|pt|por|br|ptbr|pol?|pl|rus?|cze?|hun?|tur?|tr|nl|dut)"
    r"(?=[_ \-.)\]]|$))|german|deutsch|spanish|espa[nñ]|french|fran[cç]ais|italian|portug|polish|polski|russian"
    r"|t[uü]rk|czech|hungar|dutch",
    re.I,
)
LANGUAGE_NAMES = {
    language: re.compile(rf"(?<![A-Za-z])(?:{names})(?![A-Za-z])")
    for language, names in {
        "de": "DE|GE|GER|DEU|(?i:german|deutsch)",
        "es": "ES|SP|SPA|ESP|(?i:spanish|espa[nñ]ol)",
        "fr": "FR|FRE|FRA|(?i:french|fran[cç]ais)",
        "it": "IT|ITA|(?i:italiano?)",
        "pt": "PT|POR|BR|PTBR|(?i:portugu[eê]se?s?)",
        "pl": "PL|POL|(?i:polish|polski)",
        "ru": "RU|RUS|(?i:russian|rus)",
        "cs": "CZ|CZE|(?i:czech)",
        "hu": "HU|HUN|(?i:hungarian)",
        "tr": "TR|TUR|(?i:turkish|t[uü]rk[cç]e)",
        "nl": "NL|DUT|(?i:dutch)",
        "zh": "CHN?|CN|CHI|(?i:chinese)",
        "en": "EN|ENG|UK|US|(?i:english|multi\\w*|eng)",
    }.items()
}
SURE_COUNT = 10
SURE_KINDS = 6
SURE_KINDS_OF_FRENCH = 9
PART_OF_MAIN_LANGUAGE = 0.2
PART_OF_MAIN_LANGUAGE_IN_OTHER_SCRIPT = 0.05


def with_menu_words(counts):
    counts = dict(counts)
    russian_menu, english_menu = counts.pop("menu", (0, 0))
    if russian_menu > 2:
        count, kinds = counts.get("ru", (0, 0))
        counts["ru"] = [count + 10 * russian_menu, kinds + russian_menu]
    if english_menu > 3 and counts.get("en", (0, 0))[1] < 6:
        counts["en"] = [10 * english_menu, 3 * english_menu]
    if "ru" in counts and counts["ru"][1] < 3:
        del counts["ru"]
    return counts, russian_menu, english_menu


def is_sure(language, count, kinds):
    if count < SURE_COUNT:
        return False
    return language in WORDS_IN_OTHER_SCRIPTS or kinds >= (SURE_KINDS_OF_FRENCH if language == "fr" else SURE_KINDS)


def is_english_beside_russian(english, russian_count, russian_menu, english_menu):
    count, kinds = english
    return (
        (english_menu > 3 and english_menu > russian_menu and russian_count < 3 * count)
        or (russian_menu < 3 and kinds > 14 and count > russian_count)
        or kinds >= (15 if english_menu > 2 else 25)
    )


def is_english_beside(english, other_count, english_menu):
    count, kinds = english
    return kinds >= 15 or count >= 0.5 * other_count or english_menu >= 4


def spoken_languages(counts):
    counts, russian_menu, english_menu = with_menu_words(counts)
    sure = {language: count for language, (count, kinds) in counts.items() if is_sure(language, count, kinds)}
    likely = {language: count for language, (count, kinds) in counts.items() if kinds > 2}
    if (
        sure.get("ru", 0) >= 15
        and "en" in sure
        and len(sure) < 5
        and not is_english_beside_russian(counts["en"], sure["ru"], russian_menu, english_menu)
    ):
        del sure["en"], likely["en"]
    if len(sure) == 2 and "en" in sure:
        other = next(language for language in sure if language != "en")
        if not is_english_beside(counts["en"], sure[other], english_menu):
            del sure["en"]
    if not sure:
        most_of_others = max((count for language, count in likely.items() if language != "en"), default=0)
        return ["en"] if likely.get("en", 0) > 1.5 * most_of_others else []
    most = max(sure.values())
    return [
        language
        for language, count in sorted(sure.items(), key=lambda item: -item[1])
        if count
        >= most
        * (PART_OF_MAIN_LANGUAGE_IN_OTHER_SCRIPT if language in WORDS_IN_OTHER_SCRIPTS else PART_OF_MAIN_LANGUAGE)
    ]


def file_title(name):
    return re.sub(r"\.jar$", "", name.rsplit("/", 1)[-1], flags=re.I)


def has_language_in_name(places):
    return any(LANGUAGE_IN_FILE_NAME.search(file_title(name)) for _item, _pack, name in places)


def language_in_names(names, title):
    found = {
        language
        for name in names
        for language, pattern in LANGUAGE_NAMES.items()
        if pattern.search(file_title(name).replace("Mastiwap.Com", "")) and not pattern.search(title)
    }
    return next(iter(found)) if len(found) == 1 else None


def languages_of(jar, word_counts, title, names=()):
    if jar["sha"] in word_counts:
        languages = spoken_languages(word_counts[jar["sha"]])
    else:
        languages = [jar["lang"]] if jar.get("lang", "?") != "?" else []
    named = language_in_names(names, title)
    if named and named != "en":
        others = [language for language in languages if language != named]
        languages = [named, *others] if named in languages else [named]
    return languages or ["?"]


def best_jars_by_language(jars, score):
    english = sorted((jar for jar in jars if "en" in jar["langs"]), key=lambda jar: -score(jar))
    languages = [("en", english)]
    for language in sorted({language for jar in jars for language in jar["langs"]} - {"en", "?"}):
        speaking = [jar for jar in jars if language in jar["langs"]]
        speaking.sort(key=lambda jar: (jar["langs"][0] != language, -score(jar)))
        languages.append((language, speaking))
    return languages
