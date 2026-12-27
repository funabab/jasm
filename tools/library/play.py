import collections
import concurrent.futures as cf
import functools
import hashlib
import json
import os
import re
import tempfile
import threading
import time
from pathlib import Path

import packs
import scripted_play
from files import (
    known_facts,
    looked_at_games,
    read_json,
    read_json_lines,
    showcase_games,
    step_arguments,
    write_json,
)
from inspector import Inspector, width_and_height
from ranking import describe_extra_file, score
from scripted_play import KEY_ORDERS, attribute_options, key_script, play_once, rank, verdict
from spoken_languages import best_jars_by_language, languages_of

USUAL_SCREEN = [240, 320]
WAYS_IN = [(order, False) for order in KEY_ORDERS[:4]] + [(order, True) for order in KEY_ORDERS[:2]]
WAYS_IN_ON_SLOW_PHONE = KEY_ORDERS[:3]
MOST_TIMEOUTS = 1
WORK_OF_SLOW_PHONE = 4000
FILES_FOR_SCREEN = 3
FILES_PER_LANGUAGE = 4
FILES_WHEN_NONE_PLAYS = 4
LARGE_ENOUGH = 200
LARGEST = 240
LOOKED_AT_BONUS = 1.5
PLAYED_FIRST = re.compile(
    r"assass?ins?.?s? creed|brothers in arms|\bcops?\b|police|gangsta|^24\b|mission.?imp|die hard|samurai jack"
    r"|need for speed",
    re.I,
)


class Player:
    def __init__(self, work, inspector, places, folder):
        self.work = work
        self.inspector = inspector
        self.places = places
        self.folder = Path(folder)
        self.results = {result["sha"]: result for result in read_json_lines(work.plays)}
        self.attributes = read_json(work.attributes, {})
        self.known = known_facts()
        self.looked_at = {sha: game["screen"] for sha, game in looked_at_games().items()}
        self.log = open(work.plays, "a")
        self.lock = threading.Lock()

    def is_finished(self, sha):
        if sha not in self.results:
            return False
        result = self.results[sha]
        used_descriptor = sha not in self.attributes or result.get("said")
        return used_descriptor and (result["verdict"] != "timeout" or result.get("slow"))

    def play_as_scripted(self, sha, screen, attributes):
        attempt_with = functools.partial(self.attempt, sha, screen, attributes)
        best = None
        timeouts = 0
        for attempt, (order, starts_late) in enumerate(WAYS_IN):
            result = attempt_with(key_script(scripted_play.GAME_MS, order, starts_late))
            result["try"] = attempt
            timeouts += result["code"] == "timeout"
            if best is None or rank(result) > rank(best):
                best = result
            if verdict(best) in ("plays", "crash") or timeouts > MOST_TIMEOUTS:
                break
        if verdict(best) != "timeout":
            return best, False
        for order in WAYS_IN_ON_SLOW_PHONE:
            result = attempt_with(key_script(scripted_play.GAME_MS, order, False), WORK_OF_SLOW_PHONE)
            if rank(result) > rank(best) or best["code"] == "timeout":
                best = result
            if verdict(best) == "plays":
                break
        return best, True

    def attempt(self, sha, screen, attributes, keys, work_per_ms=None):
        options = ["--size", screen]
        options += ["--work", str(work_per_ms)] if work_per_ms else []
        options += attribute_options(self.folder, sha, attributes)
        run = scripted_play.run_with_processor_limit
        return play_once(run, self.work.player, self.work.jar(sha), keys, options, self.folder)[0]

    def play(self, sha):
        if self.is_finished(sha):
            return self.results[sha]
        jar = packs.read_jar(self.work, sha, self.places[sha])
        md5 = hashlib.md5(jar).hexdigest()
        known = self.known.get(md5, {})
        attributes = {**self.attributes.get(sha, {}), **known.get("attrs", {})}
        began = time.time()
        if "screen" in known:
            asked = {"sizes": [width_and_height(known["screen"])], "certainty": "known"}
        else:
            asked = self.inspector.ask("screen", self.work.jar(sha), attributes)
        sizes = asked.get("sizes") or []
        width, height = sizes[0] if sizes else USUAL_SCREEN
        screen = f"{width}x{height}"
        result, on_slow_phone = self.play_as_scripted(sha, screen, attributes)
        is_playing = verdict(result) == "plays"
        entry = {
            "sha": sha,
            "md5": md5,
            "slow": 1 if on_slow_phone else None,
            "said": 1 if sha in self.attributes else None,
            "size": len(jar),
            "screen": screen,
            "how": asked.get("certainty") or asked.get("bad"),
            "others": sizes[1:4],
            "verdict": verdict(result),
            "views": result.get("views"),
            "colors": result.get("colors"),
            "frames": result.get("frames"),
            "turn": result.get("try"),
            "log": None if is_playing else [line[:140] for line in result["log"][-3:]],
        }
        if is_playing or known.get("plays"):
            entry.update(self.inspector.ask("moment", self.work.jar(sha), attributes, screen=[width, height]))
        entry["secs"] = round(time.time() - began, 1)
        with self.lock:
            self.log.write(json.dumps(entry) + "\n")
            self.log.flush()
            self.results[sha] = entry
        return entry

    def plays(self, sha):
        return sha in self.looked_at or self.play(sha)["verdict"] == "plays"


class GameTrials:
    def __init__(self, player, groups, word_counts):
        self.player = player
        self.groups = groups
        self.word_counts = word_counts
        self.showcase = showcase_games()

    def try_game(self, game):
        jars = game["jars"]
        for jar in jars:
            if jar["sha"] in self.showcase and jar["sha"] not in self.player.looked_at:
                self.player.play(jar["sha"])
        self.find_large_edition(jars)
        self.find_languages(jars)
        self.find_replacement(game)

    def find_large_edition(self, jars):
        looked_at = self.player.looked_at
        widths = [width_and_height(looked_at[jar["sha"]])[0] for jar in jars if jar["sha"] in looked_at]
        widest = max(widths, default=0)
        if widest == LARGEST:
            return
        for jar in [jar for jar in jars if jar["sha"] not in looked_at and not jar.get("more")][:FILES_FOR_SCREEN]:
            likely_width = width_and_height(jar["said"])[0]
            is_no_better = 95 <= likely_width < 230 or jar.get("less", 0) > 1
            if widest and (widest >= LARGE_ENOUGH or is_no_better):
                continue
            result = self.player.play(jar["sha"])
            if result["verdict"] == "plays":
                widest = max(widest, width_and_height(result["screen"])[0])

    def find_languages(self, jars):
        if any("langs" not in jar for jar in jars):
            return

        def score_with_bonus(jar):
            return jar["score"] + (LOOKED_AT_BONUS if jar["sha"] in self.player.looked_at else 0)

        found = set()
        for language, speaking in best_jars_by_language(jars, score_with_bonus):
            if language in found:
                continue
            playing = next((jar for jar in speaking[:FILES_PER_LANGUAGE] if self.player.plays(jar["sha"])), None)
            if playing:
                found |= set(playing["langs"])

    def find_replacement(self, game):
        jars = game["jars"]
        if any("last" in jar or self.player.plays(jar["sha"]) for jar in jars):
            return
        picked = {jar["sha"] for jar in jars}
        others = {
            jar["sha"]: jar
            for sha in picked
            for jar in self.groups.get(sha, ())
            if jar["sha"] not in picked and jar["classes"] and packs.ascii_place(jar["at"])
        }
        for jar in sorted(others.values(), key=lambda jar: (-score(jar), jar["sha"]))[:FILES_WHEN_NONE_PLAYS]:
            names = [name for _, _, name in jar["at"]]
            languages = languages_of(jar, self.word_counts, game["title"], names)
            replacement = describe_extra_file(jar, languages, last=1)
            self.player.places[jar["sha"]] = replacement["at"]
            jars.append(replacement)
            if self.player.plays(jar["sha"]):
                break


def order_of_trying(game):
    if PLAYED_FIRST.search(game["title"]):
        return 0
    return 1 if any("gameloft" in (jar["vendor"] or "").lower() for jar in game["jars"]) else 2


def main():
    arguments = step_arguments("Tries the files of every game until one plays, and finds its picture.", timed=True)
    work = arguments.work
    os.nice(5)
    began = time.time()
    games = read_json(work.picks)
    places = {jar["sha"]: jar["at"] for game in games for jar in game["jars"]}
    groups = {jar["sha"]: group["jars"] for group in read_json(work.groups) for jar in group["jars"]}
    print(len(games), "games to try", flush=True)
    with (
        tempfile.TemporaryDirectory() as folder,
        Inspector() as inspector,
        cf.ThreadPoolExecutor(arguments.jobs) as pool,
    ):
        player = Player(work, inspector, places, folder)
        trials = GameTrials(player, groups, dict(read_json_lines(work.languages)))

        def try_in_time(game):
            if time.time() > arguments.deadline:
                return
            try:
                trials.try_game(game)
            except Exception as error:
                print("not tried:", game["title"], repr(error)[:160], flush=True)

        for _ in pool.map(try_in_time, sorted(games, key=order_of_trying)):
            pass
    write_json(work.picks, games)
    verdicts = collections.Counter(result["verdict"] for result in player.results.values())
    print(len(player.results), "files known", verdicts, round(time.time() - began), "s")


if __name__ == "__main__":
    main()
