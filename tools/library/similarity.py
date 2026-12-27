import collections
import re

from titles import title_numbers, title_words

SMALLEST_TELLING_RESOURCE = 120
LARGEST_COUNTED_SIZE = 20000
SHARED_BY_UNRELATED_GAMES = 6
SAMPLES_PER_NAME = 12
SMALL_OVERLAP = 1500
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
    "game",
    "java",
    "edition",
    "deluxe",
    "new",
    "official",
    "from",
    "by",
    "with",
    "de",
    "la",
    "el",
    "le",
}
SEASON = re.compile(
    r"\b(winter|christmas|xmas|x-mas|halloween|summer|easter|valentine\w*|snow|lite|spring|santa|world cup|euro|tour)\b",
    re.I,
)


def telling_words(title):
    return [word for word in title_words(title) if word not in FILLER_WORDS]


def initials(words):
    return "".join(word[0] for word in words)


def title_similarity(one, other):
    words, other_words = telling_words(one), telling_words(other)
    if not words or not other_words:
        return 0
    joined, other_joined = "".join(words), "".join(other_words)
    if joined in other_joined or other_joined in joined:
        return 1
    if (len(words) > 1 and initials(words) in other_words) or (len(other_words) > 1 and initials(other_words) in words):
        return 0.8
    return len(set(words) & set(other_words)) / min(len(set(words)), len(set(other_words)))


def seasons(title):
    return {season.lower() for season in SEASON.findall(title)}


def is_same_game(shared, similarity, one, other):
    numbers, other_numbers = title_numbers(one), title_numbers(other)
    if seasons(one) != seasons(other):
        return False
    if numbers == other_numbers:
        return (shared >= 0.35 and similarity >= 0.6) or shared >= 0.88 or (shared >= 0.6 and similarity >= 0.3)
    return shared >= 0.95 and similarity >= 0.6 and (not numbers or not other_numbers)


def read_telling_resources(database, jars):
    names_with = collections.defaultdict(set)
    resources = {sha: {} for sha in jars}
    rows = database.execute("select sha,h,size from res where size>=?", (SMALLEST_TELLING_RESOURCE,))
    for sha, fingerprint, size in rows:
        names_with[fingerprint].add(jars[sha]["key"])
        resources[sha][fingerprint] = min(size, LARGEST_COUNTED_SIZE)
    return {
        sha: {
            fingerprint: size
            for fingerprint, size in sizes.items()
            if len(names_with[fingerprint]) <= SHARED_BY_UNRELATED_GAMES
        }
        for sha, sizes in resources.items()
    }


def samples_of_name(jars, resources, weights):
    seen = set()
    for jar in sorted(jars, key=lambda jar: -weights[jar["sha"]]):
        fingerprints = frozenset(resources[jar["sha"]])
        if fingerprints and fingerprints not in seen and len(seen) < SAMPLES_PER_NAME:
            seen.add(fingerprints)
            yield jar["sha"]


def largest_shared_part_by_names(jars, jars_by_key, resources):
    weights = {sha: sum(sizes.values()) for sha, sizes in resources.items()}
    samples_with = collections.defaultdict(list)
    for same_name in jars_by_key.values():
        for sha in samples_of_name(same_name, resources, weights):
            for fingerprint in resources[sha]:
                samples_with[fingerprint].append(sha)
    shared_sizes = collections.Counter()
    for fingerprint, samples in samples_with.items():
        for index, one in enumerate(samples):
            for other in samples[index + 1 :]:
                if jars[one]["key"] != jars[other]["key"]:
                    pair = (one, other) if one < other else (other, one)
                    shared_sizes[pair] += min(resources[one][fingerprint], resources[other][fingerprint])
    shared_parts = collections.defaultdict(float)
    for (one, other), size in shared_sizes.items():
        part = size / min(weights[one], weights[other])
        if size <= SMALL_OVERLAP:
            part *= 0.3
        keys = tuple(sorted((jars[one]["key"], jars[other]["key"])))
        shared_parts[keys] = max(shared_parts[keys], part)
    return shared_parts
