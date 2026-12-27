import multiprocessing as mp
import re

import packs
from files import read_json, write_json
from jar_files import read_files_with_text

ADULT_NAME = re.compile(
    r"(?<![av])xxx\b|\bxxx|\bsex(?!t(et|ant|on)|s?mith)|sexo\b|\bplay ?(mate|boy)|tones ?of ?love|\bstrip(per|pers"
    r"|tease|ping|poker)?\b|striptease|\berot|porn|\bnudes?\b|\bnaked|\bnudist|kama ?sutra|hentai|\bboobs?|bikini"
    r"|\bbabes?\b|\badults?\b|lingerie|\bputas?\b|sperm|condom|hooters|\bpenis|\bmilfs?\b|topless|\bescort|brothel"
    r"|\bbdsm|\bfetish|\bhorny|\bslut|\bwhore|\borgasm|pin-?up|undress|\bcum\b|\btits?\b|\bmanga girls|\bsluts?"
    r"|gigolo|\bhot (girls?|chicks?)|girls gone wild|penthouse|hustler|private (dancer|show)|dirty (jack|girls"
    r"|sanchez)|virgin(s|ity)?\b(?! (mobile|racing))|kissing (?!game)|love position|\bg-?string|peep ?show|voyeur"
    r"|jenna jameson",
    re.I,
)
HARMLESS_NAME = re.compile(
    r"air ?strip|strip ?(mall|mine|cartoon)|comic strip|babes? in toyland|sussex|essex|\bbabe ?ruth|baby", re.I
)
QUIZ = re.compile(r"trivia|quiz|\btp\b|power of 10|hackers", re.I)
ADULT_FOLDER = re.compile(r"(^|/)((Se)?XXX(_\(\d+\))?|Erotic|[^/]*\(XXX\))/")
EXPLICIT_WORD = re.compile(
    rb"(?<![a-z])(striptease|undress|topless|erotic|boobs|nipple|porn|horny|orgasm|penis|vagina|panties|hentai"
    rb"|blowjob|tits|masturbat|naked|nude|stripper)(?:s|es|ed|ing|ion)?(?![a-z])"
)
PICTURE_OR_SOUND = re.compile(r"\.(png|gif|jpe?g|midi?|mmf|wav|amr)$", re.I)
LARGEST_TEXT = 400000
SPACES_IN_SENTENCE = 2
WORDS_THAT_TELL = 4


def explicit_words_in(content):
    text = content.lower()
    if text.count(0) > len(text) * 0.3:
        text = text.replace(b"\0", b"")
    for word in EXPLICIT_WORD.finditer(text):
        around = text[max(0, word.start() - 12) : word.start()] + text[word.end() : word.end() + 12]
        if around.count(b" ") >= SPACES_IN_SENTENCE:
            yield word[1].decode()


def find_explicit_words(job):
    work, sha, place = job
    found = set()
    jar = packs.read_jar(work, sha, place)
    for content in read_files_with_text(jar, LARGEST_TEXT, skipped=PICTURE_OR_SOUND):
        found.update(explicit_words_in(content))
    return sorted(found)


def explicit_words_by_jar(work, places):
    pattern = EXPLICIT_WORD.pattern.decode()
    words = read_json(work.explicit_words, {})
    if words.get("for") != pattern:
        words = {"for": pattern}
    missing = [sha for sha in places if sha not in words]
    with mp.Pool(6) as pool:
        jobs = [(work, sha, places[sha]) for sha in missing]
        words.update(zip(missing, pool.imap(find_explicit_words, jobs, chunksize=20)))
    write_json(work.explicit_words, words)
    return words


def is_explicit(words):
    undresses = "undress" in words and bool({"naked", "nude", "topless", "striptease"} & set(words))
    return len(words) >= WORDS_THAT_TELL or undresses


def adult_sign(names, folders, words):
    joined = " | ".join(re.sub(r"(?<=[a-z])(?=[A-Z])", " ", name) for name in names if name)
    if ADULT_NAME.search(HARMLESS_NAME.sub(" ", joined)):
        return "name"
    if is_explicit(words) and not QUIZ.search(joined):
        return "text"
    return "folder" if any(map(ADULT_FOLDER.search, folders)) else None
