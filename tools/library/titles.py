import re
import unicodedata

PHONES = (
    r"nokia|motorola|moto|siemens|sony ?ericsson|samsung|se [a-z]\d+|lg|zte|sharp|sagem|alcatel|panasonic|blackberry"
    r"|htc|s\d0(v\d)?|series ?\d0|multiscreen|touch ?screen|multitouch|s40v\d|s60v\d"
)
PUBLISHERS = (
    r"gameloft|glu|ea|ea mobile|thq|player x|playerx|infospace|activision|sprite interactive|mr\.? ?goodliving|ozura"
    r"|m games|jamdat|jamdat sports|sony pictures|digital chocolate|dchoc|namco|sega|taito|disney|i-?play|ifone"
    r"|living mobile|hands-?on|vivendi|konami|capcom|ubisoft|inlogic|fishlabs|handygames|in-?fusio|superscape|twistbox"
    r"|real|realarcade"
)
LEADING_PUBLISHER = re.compile(rf"^({PUBLISHERS})\s+-\s+(?=\w)", re.I)
LEADING_UPLOADER = re.compile(r"^\s*(leo\d+\s*-|copia de|copy of|game\s*-|c2s |a?java -|\d\d - )\s*", re.I)
TRAILING_UPLOADER = re.compile(
    r"\s*[/|(-]*\s*(\b(by|from|on)\s+[\w.@ -]*(team|mobi|mober|wap|\.\w{2,4}|x-|kowal|konno|leo|diodor|piguro)[\w.@ -]*"
    r"|\bkonno\b|\bmobers?\b|x-?mobila|leo\d+|full-?kowal|\d?mobile\.ws|\w+\.(ru|com|net|org|ws|mobi|in|ua|cn))\s*$",
    re.I,
)
TRAILING_MODEL = re.compile(
    r"\s+(N\d0|MIDP ?\d|J2ME|CLDC|SE ?\d|K\d{3}|W\d{3}|V\d{3}|L\d|E\d{3,4}|(Motorola|Nokia|Samsung) ?\w*\d+\w*)"
    r"(\s+\d+)*\s*$",
    re.I,
)
TRAILING_VERSION = re.compile(r"\s+(\w+ ?Game )?\d+\.\d+(\.\d+)+$|(?<=\w{3})\s+[a-z]{3,}\d{3,}$")
TRAILING_REMARK = re.compile(
    r"\s*/\s*\S.*$|\s+(supplied )?by\s+\S.*$|\s*-\s*(\w*[a-z]\w*\d{2,}|[NEKWV]\d{2,4}\w*)$"
    r"|\s+(srv|wap|primebia|qwerty\d*|serviak|rus|full|free)$|\s*[-:]?\s*the (official )?(mobile )?game$"
    r"|\s+mobile game$",
    re.I,
)
SCREEN_SIZE = re.compile(r"(?:\b|_|(?<=\D))\(?\d{2,3}\s?[xX*]\s?\d{2,3}(?:[xX*]?\d{2,3})*.*$")
JAR_ENDING = re.compile(r"\.jar$", re.I)
WEBSITE_ENDING = re.compile(r"(_-_|[\s-]+)?-?\s*\w+\.com\s*$|\s*-?\s*mastiwap.*$", re.I)
DOTTED_PUBLISHER = re.compile(r"^[\w .&]{2,24}?\.-\.")
DOTTED_PHONE = re.compile(r"\.(SE|N|S\d0|K|W)\b.*$")
IN_BRACKETS = re.compile(r"\[.*?\]|\((?!\d{4}\)).*?\)")
EDITION_REMARK = re.compile(
    r"\b(retail|cracked|multilang\w*|bluetooth|for (nokia|motorola|siemens|sony|samsung))\b.*$", re.I
)
VERSION_REMARK = re.compile(r"\b(v|ver|version)\.?\s?\d+(\.\d+)*\b.*$", re.I)
PHONE_REMARK = re.compile(rf"(?<=\w)\s+\b(?:{PHONES})\b.*$", re.I)
MARKUP = re.compile(r"\*\*.*?\*\*|<\w+>|[*<>]+")
SIGNATURE = re.compile(
    r"\s-[A-Za-z]\w+$|\s*[/-]?\s*(supplied )?\bby [\w.]+$|\s*[/-]?\s*\b(serviak|spydergames|kryak|masyaka)$"
)
OFFICIAL_GAME = re.compile(r"\s*[-:]\s*the (official )?(mobile )?game$", re.I)

ROMAN_NUMERALS = {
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
ABBREVIATIONS = [
    (re.compile(r"\bnfs\b", re.I), "need for speed"),
    (re.compile(r"\bNeedForSpeed\b", re.I), "need for speed"),
    (re.compile(r"(speed.*)\bmw\b", re.I), r"\1most wanted"),
    (re.compile(r"\bpop\b(?=.*\b(sot|ww|t2t|sands|warrior|two))", re.I), "prince of persia"),
    (re.compile(r"(persia.*)\bww\b", re.I), r"\1warrior within"),
    (re.compile(r"(persia.*|prince-)\bsot\b", re.I), r"\1sands of time"),
]
SPORT = re.compile(
    r"fifa|\bpes\b|nba|nhl|nfl|madden|football|soccer|tennis|golf|ufc|wwe|moto ?gp|cricket|evolution|rally|racing"
    r"|\bf1\b|formula|euro\b|olympic|championship|manager",
    re.I,
)
SAYS_NOTHING = re.compile(
    r"midlet|midp-ota|www|http|\.(com|ru|net|org)\b|^\d{4,}$|^(game|main|app|test|unknown|start|untitled)$", re.I
)


def without_screen_size(title):
    return SCREEN_SIZE.sub("", title)


def without_remarks(title):
    title = re.sub(r"\b3A ", ": ", title.strip(" -_")).replace(" : ", ": ")
    title = LEADING_PUBLISHER.sub("", title)
    title = re.sub(r"(?<=\w{3}) SE$", "", title)
    title = LEADING_UPLOADER.sub("", title)
    title = TRAILING_UPLOADER.sub("", title)
    title = TRAILING_MODEL.sub("", title)
    title = TRAILING_VERSION.sub("", without_screen_size(title))
    shorter = TRAILING_REMARK.sub("", title)
    if len(shorter.strip()) > 3:
        title = shorter
    title = re.sub(r"\b(\d)\.0\b", r"\1", title)
    return re.sub(r"\s+", " ", title).strip(" -.,:&_/")


def clean_title(title):
    title = WEBSITE_ENDING.sub("", JAR_ENDING.sub("", title))
    title = DOTTED_PUBLISHER.sub("", title)
    if title.count(".") > 1 and " " not in title.strip():
        title = DOTTED_PHONE.sub("", title.replace("_", ".")).replace(".", " ")
    title = title.replace("\u2122", "").replace("\u00ae", "")
    title = JAR_ENDING.sub("", title)
    title = re.sub(r"[_+]+", " ", title)
    title = IN_BRACKETS.sub(" ", title)
    title = EDITION_REMARK.sub("", title)
    title = VERSION_REMARK.sub("", title)
    if len(title) > 6:
        title = PHONE_REMARK.sub("", title)
    title = MARKUP.sub(" ", title).strip()
    if len(title) > 8:
        title = SIGNATURE.sub("", title)
    return without_remarks(title)


def title_from_mobiles24_file(file_name):
    title = JAR_ENDING.sub("", file_name)
    title = re.sub(r"-\d+$", "", title)
    title = re.sub(r"-\d+(\.\d+)+\w*$", "", title)
    title = re.sub(r"_(?:Multiscreen|Touchscreen).*$", "", title, flags=re.I)
    title = re.sub(r"(?<=[a-z])(Multiscreen|Touchscreen)+.*$", "", title)
    return without_remarks(without_screen_size(title).replace("_", " ")) or title


def split_camel_case(title):
    if " " not in title.strip() and title.count(".") > 1:
        title = title.replace(".", " ")
    if " " in title.strip():
        return title
    title = re.sub(r"(?<=[a-z])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[a-z]{3})(?=\d)", " ", title)
    return re.sub(r" (Gameloft|EA(?: ?Mobile)?|Glu|THQ)$|^(EA ?SPORTS|EA|AMA|GL) (?=[A-Z\d])", "", title)


def title_from_file(file_name):
    without_copy_number = re.sub(r"(\.\d)?\.jar$", "", file_name, flags=re.I)
    return clean_title(split_camel_case(without_screen_size(without_copy_number)))


def spell_out(title):
    for abbreviation, words in ABBREVIATIONS:
        title = abbreviation.sub(words, title)
    return title


def fold(title):
    letters = unicodedata.normalize("NFKD", title.lower())
    without_accents = "".join(letter for letter in letters if not unicodedata.combining(letter))
    return without_accents.replace("'", "").replace("’", "").replace("&", " and ")


def is_short_year(word, title):
    return re.fullmatch(r"0[1-9]", word) or (re.fullmatch(r"1[0-7]", word) and SPORT.search(title))


def title_words(title):
    found = re.findall(r"[^\W\d_]+|\d+", fold(spell_out(title)))
    words = [ROMAN_NUMERALS.get(word, word) for word in found]
    return words[:1] + ["20" + word if is_short_year(word, title) else word for word in words[1:]]


def title_key(title):
    words = title_words(OFFICIAL_GAME.sub("", title))
    return "".join(word for word in words if word not in ("the", "mobile", "and", "n")) or "".join(words)


def title_numbers(title):
    words = title_words(title)
    return frozenset(
        str(int(word))
        for word, following in zip(words, [*words[1:], ""])
        if word.isdigit() and word != "1" and (word, following) != ("3", "d")
    )


def says_something(title):
    return len(title) > 1 and re.fullmatch(r"[\x20-\x7eÀ-ž’–]+", title) and not SAYS_NOTHING.search(title)
