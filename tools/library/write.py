import argparse
import collections
import json
import math
import re
import urllib.parse
from pathlib import Path

import adult
import decisions
import doubles
from display_titles import display_title, is_no_name
from files import (
    LIST,
    WorkFolder,
    known_facts,
    listed_checksum,
    looked_at_games,
    looked_at_list,
    read_json,
    read_json_lines,
    showcase_games,
    write_json,
)
from inspector import width_and_height
from makers import give_makers_one_spelling, maker_of

SMALLEST_WIDTH = 96
SMALLEST_EDITION = 0.6
FEWEST_NAMES_IN_MENU = 3
NOT_ENGLISH_COSTS = 9
MAYBE_ENGLISH_COSTS = 0.6
FILES_THAT_SETTLE_IT = 3


def score_screen(screen):
    width, height = width_and_height(screen)
    if width == 240:
        return 4 if height == 320 else 3.6 if 260 <= height <= 330 else 3
    if 200 <= width < 240:
        return 2.6
    if width in (320, 352):
        return 2.4
    if width >= 170:
        return 2.2
    return 1.4 if width >= 128 else 1


def score_languages(languages):
    if "en" in languages:
        points = 0
    else:
        points = -(MAYBE_ENGLISH_COSTS if "?" in languages else NOT_ENGLISH_COSTS)
    if len(languages) > 1:
        points += 0.2
    if len(languages) == 2 and languages[1] == "en":
        points -= 0.5
    return points


def relative_size(screen, other_screen):
    return math.sqrt(math.prod(width_and_height(screen)) / math.prod(width_and_height(other_screen)))


def address(place):
    item, pack, name = place
    if item == "loose":
        return name if name.startswith("https:") else "https://archive.org/cors/" + urllib.parse.quote(name)
    if item == "1000_J2ME_Games_Pack":
        return name
    return "https://archive.org/download/" + "/".join(map(urllib.parse.quote, [item, pack, *name.split("/")]))


def without_empty(entry):
    return {key: value for key, value in entry.items() if value or key == "still"}


class FoundOut:
    def __init__(self, work):
        self.known = known_facts()
        self.showcase = showcase_games()
        self.looked_at = looked_at_games()
        self.attributes = read_json(work.attributes)
        self.selectable = dict(read_json_lines(work.selectable_languages))
        self.plays = {result["sha"]: result for result in read_json_lines(work.plays)}
        for sha, game in self.looked_at.items():
            known_before = {"sha": sha, "md5": "", "screen": game["screen"], "still": game.get("still", "")}
            self.plays.setdefault(sha, {**known_before, "verdict": "plays"})
        for result in self.plays.values():
            if screen := self.known.get(result["md5"], {}).get("screen"):
                result["screen"] = screen

    def known_of(self, jar):
        return self.known.get(self.plays.get(jar["sha"], {}).get("md5"), {})

    def screen(self, jar):
        return self.plays[jar["sha"]]["screen"]

    def is_playable(self, jar):
        result = self.plays.get(jar["sha"])
        if not result or width_and_height(result["screen"])[0] < SMALLEST_WIDTH:
            return False
        return result["verdict"] == "plays" or bool(self.known_of(jar).get("plays"))

    def score(self, game, jar, languages=None):
        return (
            score_screen(self.screen(jar))
            + score_languages(languages or jar.get("langs") or [jar["lang"]])
            + (1.5 if jar["sha"] in self.looked_at else 0)
            + (99 if jar["sha"] in self.showcase else 0)
            - game["jars"].index(jar) * 0.05
        )

    def selectable_languages(self, jar):
        languages = jar.get("langs") or [jar["lang"]]
        known = self.known_of(jar)
        if "langs" in known or len(languages) < 2:
            return languages, bool(known.get("asks"))
        examined = self.selectable.get(jar["sha"], {})
        follows, asks = examined.get("follows") or [], examined.get("asks") or []
        if follows and len(follows) >= len(asks):
            return follows, False
        if len(asks) >= FEWEST_NAMES_IN_MENU:
            return asks, True
        return languages[:1], False

    def attributes_of(self, jar):
        looked_at = self.looked_at.get(jar["sha"], {})
        said = self.attributes.get(jar["sha"], {})
        return {**said, **looked_at.get("attrs", {}), **self.known_of(jar).get("attrs", {})}


def maker_of_game(game, jar, looked_at):
    vendors = [jar["vendor"], *(other["vendor"] for other in game["jars"])]
    return next(filter(None, map(maker_of, vendors)), None) or looked_at.get("maker")


def describe_edition(found, jar):
    known = found.known_of(jar)
    return without_empty(
        {
            "title": jar.get("called") and display_title(jar["called"]),
            "file": address(jar["at"]),
            "size": jar["size"],
            "sum": listed_checksum(jar["sha"]),
            "screen": found.screen(jar),
            "still": known.get("still") or found.plays[jar["sha"]].get("still", ""),
            "asks": found.selectable_languages(jar)[1],
            "attrs": found.attributes_of(jar),
            "turn": known.get("turn"),
        }
    )


def describe_game(found, game, jar, title):
    known = found.known_of(jar)
    looked_at = found.looked_at.get(jar["sha"], {})
    showcase = found.showcase.get(jar["sha"], {})
    played = found.plays[jar["sha"]]
    languages, asks = found.selectable_languages(jar)
    if "?" in languages:
        languages = ["und"]
    return without_empty(
        {
            "title": title,
            "maker": maker_of_game(game, jar, looked_at),
            "file": showcase.get("file") or address(jar["at"]),
            "size": jar["size"],
            "sum": listed_checksum(jar["sha"]),
            "screen": known.get("screen") or (looked_at or played)["screen"],
            "still": known.get("still") or (looked_at or played).get("still", ""),
            "attrs": found.attributes_of(jar),
            "turn": known.get("turn"),
            "speaks": sorted(languages, key=lambda language: language != "en") if languages != ["en"] else None,
            "asks": asks,
        }
    )


class ListedGame:
    def __init__(self, game, jar, entry, score):
        self.game = game
        self.jar = jar
        self.entry = entry
        self.score = score
        self.is_renamed_to_same = False


class ListMaker:
    def __init__(self, found):
        self.found = found
        self.left_out = collections.Counter()
        self.untried = 0

    def best_editions(self, game, playable, best):
        found = self.found
        spoken = {language for jar in playable for language in found.selectable_languages(jar)[0]}
        spoken_by_best = {"en", "?", *found.selectable_languages(best)[0]}
        editions = {}
        for language in sorted(spoken - spoken_by_best):

            def score_for_language(jar, language=language):
                is_main = jar.get("langs", [""])[0] == language
                return found.score(game, jar, ["en"]) + is_main

            speaking = [jar for jar in playable if language in found.selectable_languages(jar)[0]]
            jar = max(speaking, key=score_for_language)
            if relative_size(found.screen(jar), found.screen(best)) < SMALLEST_EDITION:
                self.left_out["edition for a much smaller screen"] += 1
            else:
                editions[language] = describe_edition(found, jar)
        return editions

    def list_game(self, game):
        found = self.found
        playable = [jar for jar in game["jars"] if found.is_playable(jar)]
        if not playable:
            if all(jar["sha"] in found.plays for jar in game["jars"][:FILES_THAT_SETTLE_IT]):
                self.left_out[found.plays[game["jars"][0]["sha"]]["verdict"]] += 1
            else:
                self.untried += 1
            return None
        best = max(playable, key=lambda jar: found.score(game, jar))
        showcase = found.showcase.get(best["sha"])
        title = showcase["title"] if showcase else display_title(game["title"])
        if is_no_name(title):
            self.left_out["no name"] += 1
            return None
        entry = describe_game(found, game, best, title)
        if editions := self.best_editions(game, playable, best):
            entry["in"] = editions
        return ListedGame(game, best, entry, found.score(game, best))

    def drop_same_names(self, listed):
        by_name = collections.defaultdict(list)
        for one in listed:
            by_name[name_without_small_words(one.entry["title"])].append(one)
        kept = []
        for namesakes in by_name.values():
            first, *others = sorted(namesakes, key=lambda one: -one.score)
            different = [first]
            for one in others:
                if is_same_game(one, first, different):
                    self.left_out["the same name twice"] += 1
                else:
                    different.append(one)
            kept += different
        dropped = {id(one) for one in listed} - {id(one) for one in kept}
        return [one for one in listed if id(one) not in dropped]


def name_without_small_words(title):
    name = re.sub(r"\band\b|&", "n", title.lower().replace("'", ""))
    return re.sub(r"\W|\bthe\b", "", name)


def is_same_game(one, first, different):
    if one.is_renamed_to_same or first.is_renamed_to_same:
        return True
    maker = one.entry.get("maker")
    return not maker or any(other.entry.get("maker") in (None, maker) for other in different)


def apply_renames(listed):
    rules = decisions.read_rules()
    english_names = {
        decisions.comparable(title): rules.renamed.get(decisions.comparable(english), english)
        for title, english in rules.same
        if decisions.comparable(title) != decisions.comparable(english)
    }
    for one in listed:
        name = decisions.comparable(one.entry["title"])
        one.is_renamed_to_same = name in english_names
        one.entry["title"] = english_names.get(name) or rules.renamed.get(name, one.entry["title"])


def names_and_folders(games, groups):
    index_of_jar = {jar["sha"]: index for index, game in enumerate(games) for jar in game["jars"]}
    names = [collections.Counter() for _ in games]
    folders = [set() for _ in games]
    for group in groups:
        index = next((index_of_jar[jar["sha"]] for jar in group["jars"] if jar["sha"] in index_of_jar), None)
        if index is not None:
            names[index].update(jar["name"] for jar in group["jars"])
            folders[index].update(at[2].rpartition("/")[0] + "/" for jar in group["jars"] for at in jar["at"])
    return names, folders


def join_games(work, found):
    games, left_apart = doubles.join_doubles(read_json(work.picks), read_json(work.links), maker_of)
    names, folders = names_and_folders(games, read_json(work.groups))
    renamed = decisions.read_rules().renamed
    for game, names_of_files, folders_of_files in zip(games, names, folders):
        game["title"] = doubles.best_name(game, names_of_files, renamed)
        game["folders"] = folders_of_files
        for jar in game["jars"]:
            if languages := found.known_of(jar).get("langs"):
                jar["langs"] = languages
                jar["lang"] = languages[0]
    return games, left_apart


def mark_adult_games(work, listed):
    words = adult.explicit_words_by_jar(work, {one.jar["sha"]: one.jar["at"] for one in listed})
    signs = collections.Counter()
    for one in listed:
        file_name = urllib.parse.unquote(one.entry["file"]).split("/")[-1]
        names = [one.entry["title"], one.jar["inside"], file_name]
        if sign := adult.adult_sign(names, one.game["folders"], words[one.jar["sha"]]):
            one.entry["adult"] = True
            signs[sign] += 1
    return signs


def packs_of(entries, base, archive_files):
    known_packs = {f"{pack['item']}/{pack['name']}": pack for pack in archive_files}
    packs = {}
    for entry in entries:
        for edition in [entry, *entry.get("in", {}).values()]:
            url = edition["file"] if edition["file"].startswith("https:") else base + edition["file"]
            path = re.sub(r"^https://archive\.org/(download|cors)/", "", urllib.parse.unquote(url))
            in_zip = re.match(r"(.+?\.zip)/", path)
            name = in_zip[1] if in_zip else path
            pack = known_packs.get(name)
            packs[name] = {"size": pack["size"], "sha1": pack["sha1"]} if pack else None
    return packs


def write_list(path, name, base, packs, entries):
    pack_lines = (f"{json.dumps(pack)}: {json.dumps(facts)}" for pack, facts in sorted(packs.items()))
    game_lines = (json.dumps(entry, ensure_ascii=False) for entry in entries)
    path.write_text(
        f'{{\n "name": {json.dumps(name)},\n "base": {json.dumps(base)},\n "packs": {{\n  '
        + ",\n  ".join(pack_lines)
        + '\n },\n "games": [\n  '
        + ",\n  ".join(game_lines)
        + "\n ]\n}\n",
        "utf8",
    )


def report(entries, maker, signs, packs):
    print(len(entries), "games,", maker.untried, "not tried yet, left out:", dict(maker.left_out))
    print("for adults", sum(signs.values()), "found by", dict(signs))
    print("packs without a checksum", [name for name, facts in packs.items() if not facts])
    languages = collections.Counter(language for entry in entries for language in entry.get("in", {}))
    print("games with another edition for a language", sum("in" in e for e in entries), languages.most_common())
    several = [entry for entry in entries if len(entry.get("speaks", ())) > 1]
    print("several languages in one file", len(several), "of them ask", sum("asks" in entry for entry in several))
    print("without a maker", sum("maker" not in entry for entry in entries))
    print("without a picture", sum(not entry["still"] for entry in entries))


def main():
    parser = argparse.ArgumentParser(description="Writes the list of games for the site from what was found out.")
    parser.add_argument("work", type=WorkFolder, help="the folder the library is made in")
    parser.add_argument("out", type=Path, nargs="?", default=LIST)
    arguments = parser.parse_args()
    work = arguments.work
    found = FoundOut(work)
    games, left_apart = join_games(work, found)
    maker = ListMaker(found)
    listed = [one for game in games if (one := maker.list_game(game))]
    signs = mark_adult_games(work, listed)
    give_makers_one_spelling([one.entry for one in listed])
    apply_renames(listed)
    entries = [one.entry for one in maker.drop_same_names(listed)]
    entries.sort(key=lambda entry: entry["title"].lower())
    looked_at = looked_at_list()
    packs = packs_of(entries, looked_at["base"], read_json(work.archive_files))
    write_list(arguments.out, looked_at["name"], looked_at["base"], packs, entries)
    write_json(work.pairs, left_apart)
    report(entries, maker, signs, packs)
    print("pairs left apart", len(left_apart))


if __name__ == "__main__":
    main()
