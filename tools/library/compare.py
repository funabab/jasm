import argparse
import collections
import sqlite3
from pathlib import Path

from files import WorkFolder, read_json


class Games:
    def __init__(self, work):
        self.group_of_jar = {jar["sha"]: group for group in read_json(work.groups) for jar in group["jars"]}
        self.by_name = collections.defaultdict(list)
        for game in read_json(work.picks):
            for name in {game["title"].lower(), *(name.lower() for name in game["also"])}:
                self.by_name[name].append(game)
        self.database = sqlite3.connect(f"file:{work.database}?mode=ro", uri=True)

    def jars_named(self, name):
        name = name.lower()
        games = self.by_name.get(name, [])
        titled = [game for game in games if game["title"].lower() == name]
        picked = [jar["sha"] for game in titled or games for jar in game["jars"]]
        groups = [self.group_of_jar[sha] for sha in picked if sha in self.group_of_jar]
        return {jar["sha"]: jar for group in groups for jar in group["jars"]}

    def pictures_and_sounds(self, jars):
        query = "select h from res where sha=?"
        return {checksum for sha in jars for (checksum,) in self.database.execute(query, (bytes.fromhex(sha),))}


def vendors(jars):
    return sorted({jar["vendor"] for jar in jars.values() if jar["vendor"]})[:4]


def main():
    parser = argparse.ArgumentParser(
        description="Tells how many pictures and sounds the files of two names share, and who made them. "
        "What is decided from it goes into doubles.txt by hand."
    )
    parser.add_argument("work", type=WorkFolder, help="the folder the library is made in")
    parser.add_argument("pairs", type=Path, help="a file with a pair on each line: One name | Another name")
    arguments = parser.parse_args()
    games = Games(arguments.work)
    for line in arguments.pairs.read_text("utf8").splitlines():
        name, bar, other_name = line.partition("|")
        if not bar:
            continue
        name, other_name = name.strip(), other_name.strip()
        jars, other_jars = games.jars_named(name), games.jars_named(other_name)
        parts, other_parts = games.pictures_and_sounds(jars), games.pictures_and_sounds(other_jars)
        shared = len(parts & other_parts)
        fewest = min(len(parts), len(other_parts))
        print(
            f"{100 * shared // fewest if fewest else 0:3}%",
            f"{name} | {other_name}: {shared} of {len(parts)} and {len(other_parts)}",
            vendors(jars),
            vendors(other_jars),
            "" if fewest else "NOT FOUND",
        )


if __name__ == "__main__":
    main()
