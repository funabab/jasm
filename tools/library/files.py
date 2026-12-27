import argparse
import base64
import json
import os
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CATALOG = ROOT / "web/catalog"
LIST = CATALOG / "archive.json"


class WorkFolder:
    def __init__(self, path):
        self.path = Path(path).resolve()
        self.zips = self.path / "zips"
        self.archive_files = self.path / "zips.json"
        self.wanted_packs = self.path / "packs.json"
        self.database = self.path / "jars.db"
        self.jars = self.path / "jars"
        self.groups = self.path / "groups.json"
        self.links = self.path / "groups.json.links"
        self.picks = self.path / "picks.json"
        self.tools = self.path / "picks.json.tools"
        self.word_counts = self.path / "lang.jsonl"
        self.languages = self.path / "tongues.jsonl"
        self.attributes = self.path / "attrs.json"
        self.compared_descriptors = self.path / "asked.json"
        self.plays = self.path / "plays.jsonl"
        self.selectable_languages = self.path / "speak.jsonl"
        self.orientations = self.path / "turn.jsonl"
        self.sideways_views = self.path / "turned"
        self.explicit_words = self.path / "words.json"
        self.pairs = self.path / "pairs.json"
        self.moments = self.path / "shots"
        self.player = self.path / "jasm"
        self.text_reader = self.path / "read"

    def jar(self, sha):
        return self.jars / f"{sha}.jar"


def step_arguments(description, timed=False):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("work", type=WorkFolder, help="the folder the library is made in")
    if timed:
        parser.add_argument("jobs", type=int, help="how many games at a time")
        parser.add_argument("seconds", type=float, nargs="?", default=float("inf"), help="begin no game after that")
    arguments = parser.parse_args()
    if timed:
        arguments.deadline = time.time() + arguments.seconds
    return arguments


def read_json(path, otherwise=None):
    if otherwise is not None and not path.exists():
        return otherwise
    return json.loads(path.read_text("utf8"))


def write_json(path, value, **layout):
    unfinished = path.with_name(path.name + ".new")
    unfinished.write_text(json.dumps(value, ensure_ascii=False, **layout), "utf8")
    os.replace(unfinished, path)


def read_json_lines(path):
    if not path.exists():
        return []
    with open(path, encoding="utf8") as lines:
        return [json.loads(line) for line in lines]


def hex_checksum(listed):
    return base64.urlsafe_b64decode(listed + "==").hex()


def listed_checksum(sha):
    return base64.urlsafe_b64encode(bytes.fromhex(sha)).decode().rstrip("=")


def looked_at_list():
    return read_json(HERE / "looked.json")


def looked_at_games():
    return {hex_checksum(game["sum"]): game for game in looked_at_list()["games"]}


def showcase_games():
    return {hex_checksum(game["sum"]): game for game in read_json(CATALOG / "showcase.json")}


def known_facts():
    return read_json(HERE / "known.json")
