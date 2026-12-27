import collections
import json
import sqlite3

import decisions
from disjoint_sets import DisjointSets
from files import looked_at_games, step_arguments, write_json
from namesakes import set_apart_namesakes, vendor
from similarity import is_same_game, largest_shared_part_by_names, read_telling_resources, title_similarity
from titles import (
    clean_title,
    says_something,
    split_camel_case,
    title_from_file,
    title_from_mobiles24_file,
    title_key,
)

FROM_MOBILES24 = 3
FROM_A_PERSON = 3
FROM_LOOKED_AT_LIST = 2.5
FROM_MANIFEST = 2
FROM_FILE_NAME = 1
FROM_FOLDER = 0
PACKS_WITH_POOR_FILE_NAMES = ("mobiles24j2me", "loose", "1000_J2ME_Games_Pack")


def read_jars(database):
    jars = {}
    for sha, size, manifest, class_count, classes, picture in database.execute(
        "select sha,size,m,classes,cls,big from jar"
    ):
        jars[sha] = {
            "sha": sha,
            "size": size,
            "attributes": json.loads(manifest),
            "class_count": class_count,
            "classes": classes,
            "largest_picture": picture,
            "at": [],
        }
    for item, pack, name, sha in database.execute("select item,zip,name,sha from place"):
        jars[sha]["at"].append((item, pack, name))
    return jars


def title_from_folder(name):
    *folders, file_name = name.split("/")
    if folders and "midp-ota" in file_name:
        return split_camel_case(clean_title(folders[-1]))
    return file_name[:-4]


def weighted_names(jar, looked_at):
    file_names = [(item, name.split("/")[-1]) for item, _pack, name in jar["at"]]
    names = [
        (title_from_mobiles24_file(file_name), FROM_MOBILES24)
        for item, file_name in file_names
        if item == "mobiles24j2me"
    ]
    if jar["sha"].hex() in looked_at:
        names.append((looked_at[jar["sha"].hex()]["title"], FROM_LOOKED_AT_LIST))
    inside = clean_title(jar["attributes"].get("midlet-name", ""))
    if says_something(inside):
        names.append((split_camel_case(inside), FROM_MANIFEST))
    for item, file_name in file_names:
        title = title_from_file(file_name) if item not in PACKS_WITH_POOR_FILE_NAMES else ""
        if says_something(title):
            names.append((title, FROM_FILE_NAME))
    first_name = jar["at"][0][2]
    if not names:
        names = [(title_from_folder(first_name), FROM_FOLDER)]
    return [name for name in names if name[0]] or [(first_name.split("/")[-1][:-4], FROM_FOLDER)]


def name_jars(jars, renamed_by_maker):
    looked_at = looked_at_games()
    for jar in jars.values():
        names = weighted_names(jar, looked_at)
        for title, maker, new_title in renamed_by_maker:
            if decisions.comparable(names[0][0]) == title and maker in vendor(jar).lower():
                names = [(new_title, FROM_A_PERSON)]
        jar["names"] = names
        jar["key"] = title_key(names[0][0]) or names[0][0]


def join_names(titles, shared_parts, different):
    groups = DisjointSets(titles)
    links = []
    for (one, other), shared in shared_parts.items():
        title, other_title = titles[one], titles[other]
        similarity = title_similarity(title, other_title)
        joined = is_same_game(shared, similarity, title, other_title) and not decisions.are_different(
            different, title, other_title
        )
        links.append((round(shared, 3), round(similarity, 2), joined, title, other_title))
        if joined:
            groups.join(one, other)
    return groups.sets(), sorted(links, reverse=True)


def most_common_name(jars):
    return collections.Counter(jar["names"][0][0] for jar in jars).most_common(1)[0][0]


def join_by_name(parts):
    games = {}
    for jars in sorted(parts, key=len, reverse=True):
        games.setdefault(title_key(most_common_name(jars)), []).extend(jars)
    return list(games.values())


def best_title(jars):
    votes = collections.Counter()
    for jar in jars:
        is_certain = jar["names"][0][1] >= FROM_MOBILES24
        for title, weight in jar["names"][:1] if is_certain else jar["names"]:
            votes[title] += weight**2
    return max(votes, key=lambda title: (votes[title], -len(title)))


def describe_game(jars, titles):
    title = best_title(jars)
    return {
        "title": title,
        "also": sorted({titles[jar["key"]] for jar in jars} - {title}),
        "jars": [
            {
                "sha": jar["sha"].hex(),
                "size": jar["size"],
                "big": jar["largest_picture"],
                "vendor": jar["attributes"].get("midlet-vendor"),
                "inside": jar["attributes"].get("midlet-name"),
                "touch": jar["attributes"].get("midlet-touch-support"),
                "name": jar["names"][0][0],
                "classes": jar["class_count"],
                "at": jar["at"],
            }
            for jar in jars
        ],
    }


def main():
    work = step_arguments("Puts the files of one game together, whatever they are called, and names the game.").work
    database = sqlite3.connect(work.database)
    rules = decisions.read_rules()
    jars = read_jars(database)
    name_jars(jars, rules.renamed_by_maker)
    jars_by_key = collections.defaultdict(list)
    for jar in jars.values():
        jars_by_key[jar["key"]].append(jar)
    titles = {
        key: max((name for jar in same_name for name in jar["names"]), key=lambda name: name[1])[0]
        for key, same_name in jars_by_key.items()
    }
    resources = read_telling_resources(database, jars)
    shared_parts = largest_shared_part_by_names(jars, jars_by_key, resources)
    groups, links = join_names(titles, shared_parts, rules.different)
    parts = [
        part
        for keys in groups
        for part in set_apart_namesakes([jar for key in keys for jar in jars_by_key[key]], titles, resources)
    ]
    games = [describe_game(game, titles) for game in join_by_name(parts)]
    write_json(work.groups, games)
    write_json(work.links, links)
    counts = sorted((len(game["also"]) for game in games), reverse=True)
    print(f"{len(jars)} jars, {len(jars_by_key)} names, {len(games)} games;", end=" ")
    print(f"{sum(count > 0 for count in counts)} under more than one name; most names {counts[:12]}")


if __name__ == "__main__":
    main()
