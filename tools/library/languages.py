import collections
import concurrent.futures as cf
import json
import re

import packs
from files import read_json, read_json_lines, step_arguments, write_json
from language_words import count_words
from ranking import describe_extra_file
from spoken_languages import best_jars_by_language, has_language_in_name, languages_of

CAREFUL_PUBLISHERS = re.compile(r"gameloft|electronic ?arts|ea mobile", re.I)
FILES_PER_JOB = 60
FILES_PER_LANGUAGE = 4


def read_and_count_words(work, files):
    results = []
    for sha, place in files:
        try:
            results.append((sha, count_words(packs.read_jar(work, sha, place)), None))
        except Exception as error:
            results.append((sha, None, (place, repr(error)[:120])))
    packs.close_connections()
    return results


def playable_jars_of(game, groups):
    jars = [jar for picked in game["jars"] for jar in groups.get(picked["sha"], ())]
    return {jar["sha"]: jar for jar in jars if jar["classes"] and packs.ascii_place(jar["at"])}


def has_little_english(jar, first_counts):
    if jar["sha"] not in first_counts:
        return False
    return first_counts[jar["sha"]][0]["en"] < (60 if CAREFUL_PUBLISHERS.search(jar["vendor"] or "") else 25)


def needs_a_look(jar, game, first_language, first_counts):
    picked = {jar["sha"]: jar["lang"] for jar in game["jars"]}
    if jar["sha"] in picked:
        is_first = jar["sha"] == game["jars"][0]["sha"]
        return (
            picked[jar["sha"]] != "en" or (first_language != "en" and is_first) or has_little_english(jar, first_counts)
        )
    return first_language != "en" or has_little_english(jar, first_counts) or has_language_in_name(jar["at"])


def files_to_read(games, groups, word_counts, first_counts, tried):
    files_by_pack = collections.defaultdict(dict)
    for game in games:
        first = game["jars"][0]
        first_language = first["lang"]
        if first["sha"] in word_counts:
            first_language = languages_of(first, word_counts, game["title"])[0]
        for sha, jar in playable_jars_of(game, groups).items():
            if sha in word_counts or sha in tried or not needs_a_look(jar, game, first_language, first_counts):
                continue
            place = packs.ascii_place(jar["at"])
            files_by_pack[place[0], place[1]][sha] = place
            tried.add(sha)
    jobs = []
    for places in files_by_pack.values():
        files = sorted(places.items(), key=lambda file: file[1][2])
        jobs += [files[i : i + FILES_PER_JOB] for i in range(0, len(files), FILES_PER_JOB)]
    return jobs


def read_languages(work, games, groups):
    word_counts = dict(read_json_lines(work.languages))
    first_counts = dict(read_json_lines(work.word_counts))
    tried = set()
    read = failed = 0
    with open(work.languages, "a") as results:
        while jobs := files_to_read(games, groups, word_counts, first_counts, tried):
            print(sum(map(len, jobs)), "files to look at", flush=True)
            with cf.ProcessPoolExecutor(6) as pool:
                for job in cf.as_completed([pool.submit(read_and_count_words, work, job) for job in jobs]):
                    for sha, counts, problem in job.result():
                        if problem:
                            failed += 1
                            print("not read:", *problem, flush=True)
                            continue
                        read += 1
                        word_counts[sha] = counts
                        results.write(json.dumps([sha, counts]) + "\n")
                    results.flush()
    print("read", read, "not read", failed)
    return word_counts


def add_files_for_languages(game, groups, word_counts):
    jars = playable_jars_of(game, groups)
    names = {sha: [name for _, _, name in jar["at"]] for sha, jar in jars.items()}
    for jar in game["jars"]:
        jar["langs"] = languages_of(jar, word_counts, game["title"], names.get(jar["sha"], ()))
    picked = {jar["sha"] for jar in game["jars"]}
    others = []
    for sha, jar in jars.items():
        if sha in picked or sha not in word_counts:
            continue
        languages = languages_of(jar, word_counts, game["title"], names[sha])
        others.append(describe_extra_file(jar, languages))
    chosen = {
        jar["sha"]
        for _, speaking in best_jars_by_language(others, lambda jar: jar["score"])
        for jar in speaking[:FILES_PER_LANGUAGE]
    }
    added = [jar for jar in others if jar["sha"] in chosen]
    game["jars"] += added
    return len(added)


def main():
    work = step_arguments("Finds what the files are written in, and more files for missing languages.").work
    games = read_json(work.picks)
    groups = {jar["sha"]: group["jars"] for group in read_json(work.groups) for jar in group["jars"]}
    word_counts = read_languages(work, games, groups)
    added = sum(add_files_for_languages(game, groups, word_counts) for game in games)
    write_json(work.picks, games)
    best = collections.Counter(
        "en" if any("en" in jar["langs"] for jar in game["jars"]) else game["jars"][0]["langs"][0] for game in games
    )
    print(added, "more files to try; games by their best language", best.most_common())


if __name__ == "__main__":
    main()
