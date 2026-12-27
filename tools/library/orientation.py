import concurrent.futures as cf
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import packs
from files import HERE, LIST, hex_checksum, read_json, read_json_lines, step_arguments
from inspector import Inspector, LineProcessPool, width_and_height

TIMES = [1500, 3000, 4500, 6500, 9000, 12000, 16000]
DIRECTIONS = ("up", "cw", "ccw")
WORDS_OF_GAMES = set(
    "score menu select start play level game back exit options option help loading press yes no continue sound sounds"
    " resume time lives high new about settings next skip mission stage speed best music off the and you your with for"
    " pause points coins player enter quit main tap touch screen fire jump life bonus total arcade story race wave"
    " round language english enable instructions credits scores more games hi top controls cancel mode easy hard"
    " normal single".split()
)


def count_words_by_direction(line):
    counts = {}
    for reading in line.rstrip("\n").split("\t")[1:4]:
        direction, _, text = reading.partition("=")
        words = re.findall(r"[a-z]+", text.partition("|")[2].lower())
        counts[direction] = sum(word in WORDS_OF_GAMES for word in words)
    return counts


def is_sideways(counts):
    return max(counts.get("cw", 0), counts.get("ccw", 0)) > counts.get("up", 0)


def build_text_reader(work):
    source = HERE / "read.swift"
    if not work.text_reader.exists() or work.text_reader.stat().st_mtime < source.stat().st_mtime:
        subprocess.run(["swiftc", "-O", source, "-o", work.text_reader], check=True)


def files_to_examine(places, finished):
    files = {}
    for game in read_json(LIST)["games"]:
        for edition in [game, *game.get("in", {}).values()]:
            sha = hex_checksum(edition["sum"])
            if sha in places and sha not in finished:
                files[sha] = edition
    return files


def take_views(work, inspector, folder, sha, place, edition):
    try:
        packs.read_jar(work, sha, place)
    except Exception as error:
        print("not read:", edition["file"], repr(error)[:160], flush=True)
        return []
    answer = inspector.ask(
        "views",
        work.jar(sha),
        edition.get("attrs") or {},
        screen=width_and_height(edition["screen"]),
        times=TIMES,
        file_prefix=f"{folder}/{sha}-",
    )
    return [Path(view) for view in answer.get("views", [])]


def examine(work, text_reader, views):
    totals = dict.fromkeys(DIRECTIONS, 0)
    kept = []
    for view in views:
        counts = count_words_by_direction(text_reader.answer(str(view)) or "")
        for direction in DIRECTIONS:
            totals[direction] += counts.get(direction, 0)
        if is_sideways(counts):
            os.replace(view, work.sideways_views / view.name)
            kept.append(view.name)
        else:
            view.unlink()
    return {**totals, "views": kept}


def main():
    arguments = step_arguments("Finds the games that are drawn sideways, for a person to look at.", timed=True)
    if sys.platform != "darwin":
        print("Only on macOS, which reads text in pictures.")
        return
    work = arguments.work
    os.nice(5)
    work.sideways_views.mkdir(exist_ok=True)
    build_text_reader(work)
    places = {
        jar["sha"]: packs.ascii_place(jar["at"]) or jar["at"][0]
        for group in read_json(work.groups)
        for jar in group["jars"]
    }
    finished = dict(read_json_lines(work.orientations))
    files = files_to_examine(places, finished)
    print(len(files), "files,", len(finished), "known", flush=True)
    lock = threading.Lock()
    results = []

    def report(ending=""):
        print(len(results), "files,", sum(map(is_sideways, results)), "read better sideways", ending, flush=True)

    with (
        open(work.orientations, "a") as log,
        tempfile.TemporaryDirectory(dir=work.path) as folder,
        Inspector() as inspector,
        LineProcessPool([str(work.text_reader)]) as text_reader,
        cf.ThreadPoolExecutor(arguments.jobs) as pool,
    ):

        def examine_in_time(file):
            if time.time() > arguments.deadline:
                return
            sha, edition = file
            result = examine(work, text_reader, take_views(work, inspector, folder, sha, places[sha], edition))
            with lock:
                log.write(json.dumps([sha, result]) + "\n")
                log.flush()
                results.append(result)
                if len(results) % 200 == 0:
                    report(time.strftime("at %H:%M:%S"))

        for _ in pool.map(examine_in_time, files.items()):
            pass
    report()


if __name__ == "__main__":
    main()
