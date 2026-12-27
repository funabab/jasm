import collections
import re

KNOWN_MAKERS = [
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
NO_MAKER = re.compile(
    r"^(unknown|vendor|midlet.*|sun.*|noname|none|na|n/a|default|company|your .*|my .*|test.*|java.*|j2me.*|user"
    r"|admin|author|home|private|.{0,2}|.*(www|http|\.(com|net|ru|cn|org|in|ua|mobi)|crack|hack|\bby\b|retail|team"
    r"|\d{5}|wap|warez|konno|masyaka|serviak|users|seus|freud|pascha|unknown|[_*@]).*)$",
    re.I,
)
COMPANY_FORM = re.compile(
    r",?\s*\b(inc|ltd|llc|gmbh|s\.?a\.?|s\.?r\.?[lo]\.?|co|corp|corporation|limited|b\.?v|oy|ab|a/s|plc|pty|pvt|technologies"
    r"|sp\.? ?z.*)\b\.?.*$",
    re.I,
)
COPYRIGHT = re.compile(r"^\W*\(?c\)\s*(\d{4})?\s*", re.I)
DISTRIBUTOR = re.compile(r"\s*[,/|]|\s+(?:retail|cracked)\b", re.I)
PLURAL = re.compile(r"(studio|game|mobile|app|solution|interactive|software|entertainment)s$")


def is_name(maker):
    has_usual_letters = re.fullmatch(r"[\x20-\x7eÀ-ž]{3,32}", maker) and re.search("[A-Za-z]{2}", maker)
    return bool(has_usual_letters) and not NO_MAKER.match(maker)


def maker_of(vendor):
    maker = re.sub(r"\(kryak\)", "", vendor or "", flags=re.I)
    maker = COPYRIGHT.sub("", maker.strip())
    for name, pattern in KNOWN_MAKERS:
        if re.search(pattern, maker, re.I):
            return name
    maker = COMPANY_FORM.sub("", maker).strip(" ,.©(")
    maker = DISTRIBUTOR.split(maker)[0].strip()
    if not is_name(maker):
        return None
    return maker.title() if maker.isupper() and len(maker) > 5 else maker


def comparable_maker(maker):
    return PLURAL.sub(r"\1", re.sub(r"\W", "", maker.lower()))


def give_makers_one_spelling(entries):
    spellings = collections.defaultdict(collections.Counter)
    for entry in entries:
        if "maker" in entry:
            spellings[comparable_maker(entry["maker"])][entry["maker"]] += 1

    def preference(spelling):
        maker, games = spelling
        return games, " " in maker, maker

    for entry in entries:
        if "maker" in entry:
            entry["maker"] = max(spellings[comparable_maker(entry["maker"])].items(), key=preference)[0]
