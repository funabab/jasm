import concurrent.futures as cf
import json
import os
import threading
import time

import packs
from files import known_facts, read_json, read_json_lines, step_arguments
from inspector import Inspector, width_and_height
from jar_files import read_files_with_text

LARGEST_TEXT = 900000
ASKS_PHONE = b"microedition.locale"
OWN_NAMES = {
    "en": "English",
    "de": "Deutsch",
    "fr": "Français Francais",
    "es": "Español Espanol Castellano",
    "it": "Italiano",
    "pt": "Português Portugues",
    "pl": "Polski",
    "ru": "Русский",
    "nl": "Nederlands",
    "tr": "Türkçe Turkce",
    "cs": "Čeština Cestina Česky Cesky",
    "hu": "Magyar",
    "zh": "中文 简体",
    "vi": "Việt",
    "id": "Bahasa",
}
ENCODINGS = ("utf8", "utf-16-be", "latin1", "cp1250", "cp1251")


def encoded_forms(names):
    return {
        form.encode(encoding)
        for name in names.split()
        for form in (name, name.upper(), name.lower())
        for encoding in ENCODINGS
        if form.encode(encoding, "ignore").decode(encoding) == form
    }


ENCODED_NAMES = {language: encoded_forms(names) for language, names in OWN_NAMES.items()}


def find_language_names(jar):
    asks_phone = False
    named = set()
    for content in read_files_with_text(jar, LARGEST_TEXT):
        asks_phone = asks_phone or ASKS_PHONE in content
        named |= {language for language, forms in ENCODED_NAMES.items() if any(form in content for form in forms)}
    return asks_phone, named


def files_to_examine(work, known, finished):
    plays = {result["sha"]: result for result in read_json_lines(work.plays)}
    places = {jar["sha"]: jar["at"] for group in read_json(work.groups) for jar in group["jars"]}
    files = {}
    for game in read_json(work.picks):
        for jar in game["jars"]:
            sha = jar["sha"]
            languages = [language for language in jar.get("langs") or () if language != "?"]
            if len(languages) < 2 or sha not in plays or sha in finished:
                continue
            played = plays[sha]
            if played["verdict"] == "plays" or known.get(played["md5"], {}).get("plays"):
                place = packs.ascii_place(places.get(sha, ())) or jar["at"]
                files[sha] = {"sha": sha, "place": place, "languages": languages, "played": played}
    return list(files.values())


def examine(work, inspector, attributes, file):
    languages = file["languages"]
    asks_phone, named = find_language_names(packs.read_jar(work, file["sha"], file["place"]))
    answer = {}
    if asks_phone:
        screen = width_and_height(file["played"]["screen"])
        answer = inspector.ask("languages", work.jar(file["sha"]), attributes, screen=screen, languages=languages)
    result = {
        "follows": [language for language in languages if language in answer.get("follows", ())],
        "asks": [language for language in languages if language in named] if len(named & set(languages)) > 1 else [],
    }
    if answer.get("bad"):
        result["bad"] = answer["bad"]
    return result


def main():
    arguments = step_arguments("Finds which of its languages a visitor can have a file in.", timed=True)
    work = arguments.work
    os.nice(5)
    known = known_facts()
    said = read_json(work.attributes, {})
    finished = dict(read_json_lines(work.selectable_languages))
    files = files_to_examine(work, known, finished)
    print(len(files), "files with several languages,", len(finished), "known", flush=True)
    lock = threading.Lock()
    results = []

    def report(ending=""):
        following = sum(bool(result["follows"]) for result in results)
        asking = sum(bool(result["asks"]) for result in results)
        print(len(results), "files,", following, "go by the phone,", asking, "ask", ending, flush=True)

    with (
        open(work.selectable_languages, "a") as log,
        Inspector() as inspector,
        cf.ThreadPoolExecutor(arguments.jobs) as pool,
    ):

        def examine_in_time(file):
            if time.time() > arguments.deadline:
                return
            attributes = {**said.get(file["sha"], {}), **known.get(file["played"]["md5"], {}).get("attrs", {})}
            result = examine(work, inspector, attributes, file)
            with lock:
                log.write(json.dumps([file["sha"], result]) + "\n")
                log.flush()
                results.append(result)
                if len(results) % 100 == 0:
                    report(time.strftime("at %H:%M:%S"))

        for _ in pool.map(examine_in_time, files):
            pass
    report()


if __name__ == "__main__":
    main()
