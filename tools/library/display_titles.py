import re

SMALL_WORDS = r"Of|And|To|In|On|For|A|An|Vs|At|By|Or|With|From|De|La|El|Los|Le"
ABBREVIATION = re.compile(
    r"\b(csi|ny|nba|nfl|nhl|mlb|pga|fifa|pes|ufc|wwe|wwf|gt|rf|ama|atv|bmx|f1|usa|uk|fbi|cia|ufo|uefa|wrc|dtm|nyc"
    r"|sms|rpg|ea|la|tv|dj|pc|wsop|mtv|bbc|gta|nfs|lma|tna|espn|xxx|wtc|bmw|vw|ww2|wwii|3d|2d)\b",
    re.I,
)
WITH_APOSTROPHE = {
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
}
FILE_OR_PRODUCT_CODE = re.compile(
    r"(?=.*\d)(?=.*[a-z][A-Z])(?=.*[A-Z]{3})\w{8,}|\d+_\w+|(?=(?:.*\d){5})[A-Fa-f\d]{10,}|Bluetooth_\w+"
)


def display_title(title):
    title = re.sub(r"\s+", " ", title.replace("’", "'")).strip(" -.,:_/")
    title = re.sub(r"\s+-\s+(?=\S)", ": ", title, count=1)
    title = re.sub(r"^((?:19|20)\d\d)(?=[A-Z])", r"\1 ", title)
    if (title.isupper() and len(title) > 5) or title.islower():
        title = re.sub(r"[A-Za-zÀ-ž']+", lambda word: word[0].capitalize(), title)
        title = ABBREVIATION.sub(lambda word: word[0].upper(), title)
    title = re.sub(rf"(?<=[^:] )({SMALL_WORDS})(?= )", lambda word: word[0].lower(), title)
    title = re.sub(r"\b(of|in|to|on|for|from|and|at|with|by|into|over|under) The\b", r"\1 the", title)
    title = re.sub(r"\b(Ii|Iii|Iv|Vi|Vii|Viii|Ix|Xi|Xii|Xiii)\b", lambda numeral: numeral[0].upper(), title)
    title = re.sub(r"\b(3|2)d\b", r"\1D", title)
    title = re.sub(r"'S\b", "'s", title)
    without_apostrophe = "|".join(WITH_APOSTROPHE)
    title = re.sub(rf"\b({without_apostrophe})\b(?= )", lambda word: WITH_APOSTROPHE[word[0]], title)
    return title[:1].upper() + title[1:]


def is_no_name(title):
    is_number = re.fullmatch(r"[\d\W]+", title) and len(title) > 5
    return len(title) < 2 or bool(is_number or FILE_OR_PRODUCT_CODE.fullmatch(title))
