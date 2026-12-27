import argparse
import collections
import concurrent.futures as cf
import hashlib
import json
import re
import tempfile
import threading
from pathlib import Path

from files import known_facts, read_json, read_json_lines, write_json
from scripted_play import KEY_ORDERS, attribute_options, key_script, play_once, rank, run_for_seconds, verdict

ATTEMPTS = [(order, False) for order in KEY_ORDERS] + [(order, True) for order in KEY_ORDERS[:4]]
WORTH_REPORTING = re.compile(r"fault|Error|Exception|missing|no native|not found")


def parse_arguments():
    parser = argparse.ArgumentParser(
        description="Plays every JAR below a folder by scripted keys and tells how many play and what stops the others. "
        "Begun again with the same OUT, it goes on where it stopped."
    )
    parser.add_argument("jasm", type=Path, help="the command line player")
    parser.add_argument("dir", type=Path)
    parser.add_argument("out", type=Path, help="gets the results as JSON")
    parser.add_argument("--ms", type=int, default=40000, help="how long each game is played, on the phone's clock")
    parser.add_argument("--work", type=int, default=0, help="calls and loops per millisecond; browsers allow 20000")
    parser.add_argument("--timeout", type=int, default=25, help="seconds before a run is given up")
    parser.add_argument("--jobs", type=int, default=6)
    parser.add_argument("--skip", type=int, default=0)
    parser.add_argument("--step", type=int, default=1, help="plays only every STEPth game")
    parser.add_argument("--limit", type=int)
    parser.add_argument("--only", type=Path, help="a file with names or MD5 sums of JARs, one a line")
    parser.add_argument("--jads", type=Path, help="a folder of descriptors named after the MD5 sum of their JAR")
    parser.add_argument("--frames", type=Path, help="a folder for the richest picture of each game, as raw BGRA")
    parser.add_argument("--report", action="store_true", help="only tells what OUT holds")
    return parser.parse_args()


def find_descriptor(arguments, jar, md5):
    places = [jar.with_suffix(".jad"), *([arguments.jads / f"{md5}.jad"] if arguments.jads else [])]
    return next((place for place in places if place.exists()), None)


def play_by_several_scripts(arguments, folder, jar, md5, known):
    options = ["--size", known["screen"]] if "screen" in known else []
    options += ["--work", str(arguments.work)] if arguments.work else []
    options += attribute_options(folder, md5, known.get("attrs", {}), find_descriptor(arguments, jar, md5))
    best, best_picture = None, None
    for attempt, (order, starts_late) in enumerate(ATTEMPTS):
        keys = key_script(arguments.ms, order, starts_late)
        run = run_for_seconds(arguments.timeout)
        result, picture = play_once(run, arguments.jasm, jar, keys, options, folder, arguments.ms)
        result["try"] = attempt
        if best is None or rank(result) > rank(best):
            best, best_picture = result, picture
        if verdict(best) in ("plays", "crash"):
            break
    if best_picture and arguments.frames:
        arguments.frames.mkdir(parents=True, exist_ok=True)
        (arguments.frames / f"{md5}.raw").write_bytes(best_picture)
    return {"path": str(jar.relative_to(arguments.dir)), "md5": md5, "size": jar.stat().st_size, **best}


def different_jars(folder):
    jars = {}
    for jar in sorted(folder.rglob("*")):
        if jar.suffix.lower() == ".jar":
            jars.setdefault(hashlib.md5(jar.read_bytes()).hexdigest(), jar)
    return sorted(jars.items(), key=lambda entry: entry[1])


def choose_jars(arguments):
    jars = different_jars(arguments.dir)[arguments.skip :: arguments.step][: arguments.limit]
    if not arguments.only:
        return jars
    wanted = set(arguments.only.read_text().split("\n"))
    return [(md5, jar) for md5, jar in jars if jar.name in wanted or md5 in wanted]


def report(results):
    print(len(results), dict(collections.Counter(map(verdict, results))))
    complaints = collections.Counter(
        complaint
        for result in results
        for complaint in {re.sub(r"\d{3,}", "#", line)[:150] for line in result["log"] if WORTH_REPORTING.search(line)}
    )
    for complaint, count in complaints.most_common(60):
        print(count, complaint)


def main():
    arguments = parse_arguments()
    unfinished = arguments.out.with_name(arguments.out.name + ".part")
    finished = read_json(arguments.out, []) + read_json_lines(unfinished)
    results = {result["md5"]: result for result in finished}
    if arguments.report:
        report(list(results.values()))
        return
    known = known_facts()
    jars = choose_jars(arguments)
    lock = threading.Lock()
    with (
        tempfile.TemporaryDirectory() as folder,
        open(unfinished, "a") as log,
        cf.ThreadPoolExecutor(arguments.jobs) as pool,
    ):

        def play(md5, jar):
            result = play_by_several_scripts(arguments, Path(folder), jar, md5, known.get(md5, {}))
            with lock:
                log.write(json.dumps(result) + "\n")
                log.flush()
                results[md5] = result

        for playing in [pool.submit(play, md5, jar) for md5, jar in jars if md5 not in results]:
            playing.result()
    chosen = [results[md5] for md5, _jar in jars]
    write_json(arguments.out, chosen)
    report(chosen)


if __name__ == "__main__":
    main()
