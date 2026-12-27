import collections
import io
import multiprocessing as mp
import os
import re
import zipfile

import packs
from files import read_json, step_arguments, write_json

LARGEST_DESCRIPTOR = 60000
LONGEST_VALUE = 400
NOT_FOR_US = re.compile(
    r"^MIDlet-Jar-|^MIDlet-Version|^MIDlet-(Install|Delete)-Notify|pass|user|entry|portal|unity|licen|key$", re.I
)
ADDRESS = re.compile(r"://|\.(com|de|net|org|ru|mobi)\b(?!\.)")
NUMBER_AT_END = re.compile(r"-(\d{3,})\.(jad|jar)$")


def parse_attributes(text):
    text = re.sub(r"\n ", "", re.sub(r"\r\n?", "\n", text.lstrip("\ufeff")))
    pairs = (line.split(":", 1) for line in text.split("\n") if ":" in line)
    return {key.strip(): value.strip() for key, value in pairs}


def is_wanted(key, value, manifest, code):
    if manifest.get(key) == value or len(value) >= LONGEST_VALUE or not re.fullmatch(r"[\w.-]+", key):
        return False
    if NOT_FOR_US.search(key):
        return False
    if key == "MIDlet-1":
        return True
    is_read_by_game = len(key) > 3 and key.encode() in code
    return is_read_by_game and not ADDRESS.search(value)


def attributes_missing_in_jar(descriptor, jar):
    try:
        with zipfile.ZipFile(io.BytesIO(jar)) as files:
            names = files.namelist()
            manifest_name = next(name for name in names if name.upper() == "META-INF/MANIFEST.MF")
            manifest = parse_attributes(files.read(manifest_name).decode("utf8", "replace"))
            code = b"".join(files.read(name) for name in names if name.endswith(".class"))
    except Exception:
        return {}
    described = parse_attributes(descriptor.decode("utf8", "replace"))
    if not any(key.lower().startswith("midlet-") for key in described):
        return {}
    return {key: value for key, value in described.items() if is_wanted(key, value, manifest, code)}


def number_at_end(name):
    number = NUMBER_AT_END.search(name)
    return number[1] if number else None


def compare_pack(job):
    work, item, pack_name, jars = job
    pack = packs.open_pack(work, item, pack_name)
    descriptors = [name for name in pack.namelist() if name.lower().endswith(".jad")]
    by_name = {name[:-4].lower(): name for name in descriptors}
    by_number = {}
    if item.startswith("mobiles24"):
        by_number = {number: name for name in descriptors if (number := number_at_end(name))}
    found = 0
    attributes = {}
    for sha, name in jars:
        descriptor = by_name.get(name[:-4].lower()) or by_number.get(number_at_end(name))
        if not descriptor:
            continue
        found += 1
        jar = packs.read_jar(work, sha, (item, pack_name, name))
        missing = attributes_missing_in_jar(pack.read(descriptor)[:LARGEST_DESCRIPTOR], jar)
        if missing:
            attributes[sha] = missing
    print(f"{item}/{pack_name}: {len(jars)} jars, {found} with a descriptor, {len(attributes)} say more", flush=True)
    return attributes


def main():
    work = step_arguments("Reads what the descriptors beside the picked files say that the files do not.").work
    os.nice(5)
    attributes = read_json(work.attributes, {})
    compared = set(read_json(work.compared_descriptors, []))
    jars_by_pack = collections.defaultdict(list)
    for game in read_json(work.picks):
        for jar in game["jars"]:
            item, pack_name, name = jar["at"]
            if jar["sha"] not in compared and not name.startswith("https:"):
                jars_by_pack[item, pack_name].append((jar["sha"], name))
    with mp.Pool(3) as pool:
        jobs = [(work, *pack, jars) for pack, jars in jars_by_pack.items()]
        for found in pool.imap(compare_pack, jobs):
            attributes.update(found)
    compared |= {sha for jars in jars_by_pack.values() for sha, _name in jars}
    write_json(work.attributes, attributes)
    write_json(work.compared_descriptors, sorted(compared))
    keys = collections.Counter(key for described in attributes.values() for key in described)
    print(len(attributes), keys.most_common(40))


if __name__ == "__main__":
    main()
