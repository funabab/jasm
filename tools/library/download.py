import concurrent.futures as cf
import hashlib
import json
import re
import sqlite3
import subprocess
import time
import urllib.parse
import zipfile

from files import looked_at_games, showcase_games, step_arguments, write_json

DOWNLOADS_AT_ONCE = {
    "mobiles24j2me": 3,
    "HugeJavaMobileGameDump": 3,
    "dump_waptrick_240x320_128x160": 2,
    "java-games-collection-4500": 1,
    "1000_J2ME_Games_Pack": 1,
}
LOOSE = "loose/loose.zip"


def archive_files(item):
    for _attempt in range(5):
        command = ["curl", "-sL", "-m", "60", "https://archive.org/metadata/" + item]
        metadata = json.loads(subprocess.run(command, capture_output=True).stdout or "{}")
        if "files" in metadata:
            return [
                {
                    "item": item,
                    "name": file["name"],
                    "size": int(file.get("size", 0)),
                    "md5": file.get("md5"),
                    "sha1": file.get("sha1"),
                    "mtime": int(file.get("mtime", 0)),
                }
                for file in metadata["files"]
            ]
        time.sleep(5)
    raise SystemExit("no metadata for " + item)


def pack_key(file):
    return f"{file['item']}/{file['name']}"


def download_url(file):
    return f"https://archive.org/download/{file['item']}/{urllib.parse.quote(file['name'])}"


def path_in_archive(url):
    return re.sub(r"^https://archive\.org/(download|cors)/", "", urllib.parse.unquote(url))


def rows_read_before(work, query):
    if not work.database.exists():
        return []
    try:
        return list(sqlite3.connect(work.database).execute(query))
    except sqlite3.OperationalError:
        return []


def loose_file_names(work):
    listed = [*looked_at_games().values(), *showcase_games().values()]
    names = {path_in_archive(game["file"]) for game in listed if game.get("file", "").startswith("https:")}
    in_no_pack = {name for name in names if not re.match(r".+?\.zip/", name)}
    read_before = rows_read_before(work, "select name from place where item='loose'")
    return in_no_pack | {path_in_archive(name) for (name,) in read_before}


def loose_files(work):
    names = loose_file_names(work)
    items = sorted({name.split("/")[0] for name in names})
    return [file for item in items for file in archive_files(item) if pack_key(file) in names]


def checksum_of_all(files):
    return hashlib.sha1(" ".join(sorted(file["sha1"] for file in files)).encode()).hexdigest()


def md5_of(path):
    with open(path, "rb") as file:
        return hashlib.file_digest(file, "md5").hexdigest()


def download_pack(work, file):
    name = file["name"]
    folder = work.zips / file["item"]
    folder.mkdir(parents=True, exist_ok=True)
    path = folder / name
    unfinished = path.with_name(path.name + ".part")
    if path.exists():
        if path.stat().st_size == file["size"] and md5_of(path) == file["md5"]:
            return True, "have " + name
        path.unlink()
    resume = ["-C", "-"]
    retry = ["--retry", "5", "--retry-delay", "5"]
    give_up_when_stalled = ["--speed-time", "60", "--speed-limit", "2000"]
    command = ["curl", "-sLf", *retry, *resume, *give_up_when_stalled, "-o", str(unfinished), download_url(file)]
    for _attempt in range(8):
        subprocess.run(command)
        if unfinished.exists() and unfinished.stat().st_size >= file["size"]:
            break
        time.sleep(10)
    else:
        return False, "UNFINISHED " + name
    if md5_of(unfinished) != file["md5"]:
        return False, "WRONG MD5 " + name
    unfinished.rename(path)
    return True, f"ok {file['size'] // 10**6} MB {file['item']} {name}"


def download_packs(work, packs):
    everything_came = True
    pools = {item: cf.ThreadPoolExecutor(count) for item, count in DOWNLOADS_AT_ONCE.items()}
    for result in cf.as_completed([pools[pack["item"]].submit(download_pack, work, pack) for pack in packs]):
        came, message = result.result()
        everything_came = everything_came and came
        print(time.strftime("%H:%M:%S"), message, flush=True)
    if not everything_came:
        raise SystemExit("Not everything came. Start it again.")


def download_loose_file(file):
    command = ["curl", "-sLf", "--retry", "4", download_url(file)]
    content = subprocess.run(command, capture_output=True).stdout
    return file, content if hashlib.sha1(content).hexdigest() == file["sha1"] else None


def zip_loose_files(work, files):
    target = work.path / "zips" / LOOSE
    target.parent.mkdir(parents=True, exist_ok=True)
    unfinished = target.with_name("part")
    with zipfile.ZipFile(unfinished, "w") as pack, cf.ThreadPoolExecutor(4) as pool:
        for file, content in pool.map(download_loose_file, files):
            if content is None:
                print("WRONG", file["name"])
            else:
                pack.writestr(pack_key(file), content)
    unfinished.rename(target)


def main():
    work = step_arguments("Downloads the collections of games, 16 GB, and checks them. Goes on where it stopped.").work
    work.zips.mkdir(parents=True, exist_ok=True)
    with cf.ThreadPoolExecutor(len(DOWNLOADS_AT_ONCE)) as pool:
        files_of_items = list(pool.map(archive_files, DOWNLOADS_AT_ONCE))
    packs = [file for files in files_of_items for file in files if file["name"].endswith(".zip")]
    loose = loose_files(work)
    checksums = {**{pack_key(pack): pack["sha1"] for pack in packs}, LOOSE: checksum_of_all(loose)}
    write_json(work.archive_files, packs + loose, indent=1)
    write_json(work.wanted_packs, checksums, indent=1)

    ingested = {
        (f"{item}/{name}", sha1) for item, name, sha1 in rows_read_before(work, "select item,zip,sum from zips")
    }
    download_packs(work, [pack for pack in packs if (pack_key(pack), pack["sha1"]) not in ingested])
    if (LOOSE, checksums[LOOSE]) not in ingested:
        zip_loose_files(work, loose)


if __name__ == "__main__":
    main()
