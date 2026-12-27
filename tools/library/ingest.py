import hashlib
import io
import json
import multiprocessing as mp
import os
import re
import sqlite3
import struct
import time
import zipfile

from files import read_json, step_arguments

SCHEMA = """
create table if not exists place(id integer primary key,item,zip,name,size int,sha blob);
create table if not exists jar(sha blob primary key,md5,size int,m,classes int,cls,big);
create table if not exists res(sha blob,h,size int);
create table if not exists zips(item,zip,jars int,bad int,sum);
create index if not exists p1 on place(sha);
"""
LARGEST_JAR = 40e6
MOST_FILES_IN_JAR = 4000
SMALLEST_RESOURCE = 60
LARGEST_PNG = 400000
WIDEST_SCREEN_PICTURE = 1300
PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
KEPT_ATTRIBUTES = {
    "midlet-name",
    "midlet-vendor",
    "midlet-version",
    "midlet-1",
    "midlet-2",
    "midlet-description",
    "midlet-jar-url",
    "midlet-info-url",
    "nokia-midlet-original-display-size",
    "microedition-profile",
    "microedition-configuration",
    "midlet-touch-support",
    "nokia-midlet-category",
}


def is_kept(attribute):
    return (
        attribute in KEPT_ATTRIBUTES
        or ("size" in attribute and "jar" not in attribute)
        or "permission" in attribute
        or "push" in attribute
    )


def decode_manifest(data):
    try:
        return data.decode("utf8")
    except UnicodeDecodeError:
        letters_of_cyrillic = sum(byte >= 192 for byte in data)
        return data.decode("cp1251" if letters_of_cyrillic > 4 else "latin1", "replace")


def read_manifest(jar, names):
    name = next((n for n in names if n.upper().replace("\\", "/").lstrip("/") == "META-INF/MANIFEST.MF"), None)
    if not name:
        return {}
    text = re.sub(r"\r\n?", "\n", decode_manifest(jar.read(name)).lstrip("\ufeff"))
    text = re.sub(r"\n ", "", text)
    pairs = (line.split(":", 1) for line in text.split("\n") if ":" in line)
    return {key.strip().lower(): value.strip()[:300] for key, value in pairs}


def png_size(jar, entry):
    if entry.file_size >= LARGEST_PNG:
        return 0, 0
    try:
        with jar.open(entry) as file:
            head = file.read(32)
    except Exception:
        return 0, 0
    if head[:8] != PNG_SIGNATURE or len(head) <= 24:
        return 0, 0
    width, height = struct.unpack(">II", head[16:24])
    return (width, height) if max(width, height) < WIDEST_SCREEN_PICTURE else (0, 0)


def describe_jar(data):
    jar = zipfile.ZipFile(io.BytesIO(data))
    entries = [entry for entry in jar.infolist() if not entry.is_dir()][:MOST_FILES_IN_JAR]
    manifest = read_manifest(jar, [entry.filename for entry in entries])
    resources, classes, largest_picture = [], [], (0, 0)
    for entry in entries:
        name = entry.filename.lower()
        if name.startswith("meta-inf"):
            continue
        if name.endswith(".class"):
            classes.append(f"{entry.CRC:08x}")
            continue
        if entry.file_size >= SMALLEST_RESOURCE:
            resources.append((f"{entry.CRC:08x}{entry.file_size:x}", entry.file_size))
        if name.endswith(".png"):
            size = png_size(jar, entry)
            if size[0] * size[1] > largest_picture[0] * largest_picture[1]:
                largest_picture = size
    return {
        "attributes": {key: value for key, value in manifest.items() if is_kept(key)},
        "resources": resources,
        "classes": classes,
        "largest_picture": largest_picture,
    }


opened_pack = (None, None)


def read_and_describe(job):
    global opened_pack
    path, name = job
    try:
        if opened_pack[0] != path:
            opened_pack = (path, zipfile.ZipFile(path))
        data = opened_pack[1].read(name)
        return {
            "name": name,
            "size": len(data),
            "sha": hashlib.sha256(data).digest()[:16],
            "md5": hashlib.md5(data).hexdigest(),
            **describe_jar(data),
        }
    except Exception:
        return None


def names_of_jars(path):
    with zipfile.ZipFile(path) as pack:
        return [
            entry.filename
            for entry in pack.infolist()
            if entry.filename.lower().endswith(".jar") and entry.file_size < LARGEST_JAR
        ]


def forget_pack(database, item, name):
    database.execute("delete from place where item=? and zip=?", (item, name))
    database.execute("delete from zips where item=? and zip=?", (item, name))


def store_jar(database, jar):
    row = (
        jar["sha"],
        jar["md5"],
        jar["size"],
        json.dumps(jar["attributes"], ensure_ascii=False),
        len(jar["classes"]),
        ",".join(sorted(jar["classes"])),
        "%dx%d" % jar["largest_picture"],
    )
    database.execute("insert into jar values(?,?,?,?,?,?,?)", row)
    resources = [(jar["sha"], fingerprint, size) for fingerprint, size in jar["resources"]]
    database.executemany("insert into res values(?,?,?)", resources)


def ingest_pack(database, work, item, name, checksum):
    began = time.time()
    path = work.zips / item / name
    jobs = [(path, jar) for jar in names_of_jars(path)]
    stored = {sha for (sha,) in database.execute("select sha from jar")}
    unreadable = 0
    with mp.Pool(4) as pool:
        for jar in pool.imap(read_and_describe, jobs, chunksize=16):
            if jar is None:
                unreadable += 1
                continue
            place = (item, name, jar["name"], jar["size"], jar["sha"])
            database.execute("insert into place(item,zip,name,size,sha) values(?,?,?,?,?)", place)
            if jar["sha"] not in stored:
                stored.add(jar["sha"])
                store_jar(database, jar)
    database.execute("insert into zips values(?,?,?,?,?)", (item, name, len(jobs), unreadable, checksum))
    database.commit()
    seconds = time.time() - began
    print(
        f"{item}/{name}: {len(jobs)} jars, {unreadable} unreadable, {seconds:.0f}s, {len(stored)} different so far",
        flush=True,
    )


def main():
    work = step_arguments("Reads every JAR in the packs once and keeps what tells games apart. Skips known packs.").work
    os.nice(10)
    database = sqlite3.connect(work.database)
    database.executescript(SCHEMA)
    ingested = set(database.execute("select item,zip,sum from zips"))
    wanted = {tuple(key.split("/", 1)): checksum for key, checksum in read_json(work.wanted_packs).items()}
    for item, name in {(item, name) for item, name, _ in ingested} - set(wanted):
        print(item, name, "is gone from the Archive")
        forget_pack(database, item, name)
    for (item, name), checksum in sorted(wanted.items()):
        if (item, name, checksum) not in ingested:
            forget_pack(database, item, name)
            ingest_pack(database, work, item, name, checksum)
    for table in ("res", "jar"):
        database.execute(f"delete from {table} where sha not in(select sha from place)")
    database.commit()


if __name__ == "__main__":
    main()
