import argparse
import collections
import hashlib
import re
import struct
import zipfile
import zlib
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[2]
CLASS_FILE = b"\xca\xfe\xba\xbe"
UTF8, INTEGER, FLOAT, LONG, DOUBLE, CLASS, STRING, FIELD, METHOD, INTERFACE_METHOD, NAME_AND_TYPE = (1, *range(3, 13))
ALIASES = {
    "com/siemens/mp/color_game/": "javax/microedition/lcdui/game/",
    "com/siemens/mp/media/": "javax/microedition/media/",
    "java/lang/StringBuilder": "java/lang/StringBuffer",
}
DEEPEST_INHERITANCE = 64


class DeclaredClass(NamedTuple):
    parent: str
    interfaces: list
    members: set


class GameClass(NamedTuple):
    name: str
    parent: str
    members: set
    pool: list


def with_known_names(text):
    for alias, name in ALIASES.items():
        text = text.replace(alias, name)
    return text


def read_declared_classes():
    source = (ROOT / "core/gen_api.blood").read_text()
    declared, current = {}, None
    for table in re.findall(r'priv const API\w*: \[u8; \d+\] = b"([^"]*)"', source):
        for line in zlib.decompress(bytes.fromhex(table.replace("\\x", "")), -15).decode().split("\n"):
            words = line.split(" ")
            if words[0] == "C":
                current = DeclaredClass(words[3], [] if words[4] == "-" else words[4].split(","), set())
                declared[words[2]] = current
            elif words[0] in "MF" and len(words) > 3:
                current.members.add((words[2], words[3]))
    return declared


def read_constant_pool(data):
    count = struct.unpack_from(">H", data, 8)[0]
    pool, index, at = [None] * count, 1, 10
    while index < count:
        kind = data[at]
        if kind == UTF8:
            length = struct.unpack_from(">H", data, at + 1)[0]
            pool[index] = (kind, data[at + 3 : at + 3 + length].decode("utf8", "replace"))
            at += 3 + length
        elif kind in (INTEGER, FLOAT):
            at += 5
        elif kind in (LONG, DOUBLE):
            at += 9
            index += 1
        elif kind in (CLASS, STRING):
            pool[index] = (kind, struct.unpack_from(">H", data, at + 1)[0])
            at += 3
        elif kind in (FIELD, METHOD, INTERFACE_METHOD, NAME_AND_TYPE):
            pool[index] = (kind, *struct.unpack_from(">HH", data, at + 1))
            at += 5
        else:
            raise ValueError(f"constant of kind {kind}")
        index += 1
    return pool, at


def class_name(pool, index):
    return with_known_names(pool[pool[index][1]][1]) if index and pool[index] else ""


def read_class(data):
    if not data.startswith(CLASS_FILE):
        raise ValueError("no class")
    pool, at = read_constant_pool(data)
    this, parent, interface_count = struct.unpack_from(">HHH", data, at + 2)
    at += 8 + 2 * interface_count
    members = set()
    for _fields_then_methods in range(2):
        count = struct.unpack_from(">H", data, at)[0]
        at += 2
        for _ in range(count):
            _flags, name, descriptor, attribute_count = struct.unpack_from(">HHHH", data, at)
            at += 8
            members.add((pool[name][1], with_known_names(pool[descriptor][1])))
            for _ in range(attribute_count):
                at += 6 + struct.unpack_from(">I", data, at + 2)[0]
    return GameClass(class_name(pool, this), class_name(pool, parent), members, pool)


def read_classes(jar):
    classes = []
    try:
        with zipfile.ZipFile(jar) as files:
            for name in files.namelist():
                if name.endswith(".class"):
                    try:
                        classes.append(read_class(files.read(name)))
                    except Exception:
                        continue
    except Exception:
        return classes
    return classes


class MissingNames:
    def __init__(self, declared, classes):
        self.declared = declared
        self.classes = classes
        self.own = {own.name: own for own in classes}

    def library_class_above(self, name):
        for _ in range(DEEPEST_INHERITANCE):
            if name not in self.own:
                break
            name = self.own[name].parent
        return name if name in self.declared else None

    def is_declared(self, name, member):
        while name and name != "-":
            if name not in self.declared:
                return True
            declared = self.declared[name]
            if member in declared.members:
                return True
            if any(self.is_declared(interface, member) for interface in declared.interfaces):
                return True
            name = declared.parent
        return False

    def is_inherited_from_game(self, name, member):
        while name in self.own:
            if member in self.own[name].members:
                return True
            name = self.own[name].parent
        return False

    def missing_class(self, name):
        name = name.lstrip("[")
        if name.startswith("L") and name.endswith(";"):
            name = name[1:-1]
        is_primitive = len(name) < 2
        return None if is_primitive or name in self.own or name in self.declared else "class " + name

    def missing_member(self, pool, kind, class_index, name_and_type_index):
        name = class_name(pool, class_index)
        library_class = None if name.startswith("[") else self.library_class_above(name)
        if not library_class:
            return None
        _, member_name, descriptor = pool[name_and_type_index]
        member = pool[member_name][1], with_known_names(pool[descriptor][1])
        if self.is_inherited_from_game(name, member) or self.is_declared(library_class, member):
            return None
        if kind == FIELD:
            return f"field {library_class}.{member[0]} {member[1]}"
        return f"method {library_class}.{member[0]}{member[1]}"

    def find(self):
        missing = set()
        for game_class in self.classes:
            for constant in filter(None, game_class.pool):
                if constant[0] == CLASS:
                    missing.add(self.missing_class(with_known_names(game_class.pool[constant[1]][1])))
                elif constant[0] in (FIELD, METHOD, INTERFACE_METHOD):
                    missing.add(self.missing_member(game_class.pool, *constant))
        return missing - {None}


def different_jars(folders):
    seen = set()
    for folder in folders:
        for jar in sorted(folder.rglob("*")):
            if jar.suffix.lower() != ".jar" or not jar.is_file():
                continue
            checksum = hashlib.md5(jar.read_bytes()).digest()
            if checksum not in seen:
                seen.add(checksum)
                yield jar


def main():
    parser = argparse.ArgumentParser(
        description="Lists the classes, methods and fields that games name and core/api does not declare, "
        "by the number of games that name them. Nothing is run."
    )
    parser.add_argument("folders", type=Path, nargs="+", metavar="DIR", help="searched for JARs")
    parser.add_argument("--top", type=int, default=80, help="how many of each kind are listed")
    parser.add_argument("--jars", action="store_true", help="tells the first three games beside each name")
    arguments = parser.parse_args()
    declared = read_declared_classes()
    jars_by_name = collections.defaultdict(list)
    games = 0
    for jar in different_jars(arguments.folders):
        games += 1
        for name in MissingNames(declared, read_classes(jar)).find():
            jars_by_name[name].append(jar.name)
    print(games, "games")
    by_package = collections.Counter()
    for name, jars in jars_by_name.items():
        if name.startswith("class "):
            by_package[name.removeprefix("class ").rpartition("/")[0]] += len(jars)
    print("\nmissing classes by package (sum of games per class):")
    for package, count in by_package.most_common(40):
        print(f"{count:6} {package}")
    for kind in ("class", "method", "field"):
        print(f"\nmissing, by games naming it ({kind}):")
        names = [(name, jars) for name, jars in jars_by_name.items() if name.startswith(kind + " ")]
        names.sort(key=lambda entry: (-len(entry[1]), entry[0]))
        for name, jars in names[: arguments.top]:
            examples = "   " + ", ".join(jars[:3]) if arguments.jars else ""
            print(f"{len(jars):6} {name.removeprefix(kind + ' ')}{examples}")


if __name__ == "__main__":
    main()
