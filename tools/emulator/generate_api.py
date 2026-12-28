#!/usr/bin/env python3

import glob
import os
import re
import sys
import zlib

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "core")
FLAGS = {"public": 1, "private": 2, "protected": 4, "static": 8, "final": 16, "sync": 32, "abstract": 1024}
handlers, out, seen = {}, [], set()
CAPABILITIES = ["http", "socket", "file", "camera", "bluetooth"]
rows_by_capability, capabilities_of_handler, need = {"": out}, {}, ""

field_offsets, field_constants = {}, []


def in_capitals(name):
    return re.sub(r"(?<=[a-z])(?=[A-Z])", "_", name).upper()


def name_of_field_constant(path, class_name, field):
    maker = "MC_" if "micro3d" in path else "SIEMENS_" if class_name.startswith("com/siemens") else ""
    return f"{maker}{in_capitals(class_name.split('/')[-1])}_{in_capitals(field)}"


DONE_BY_THE_BROWSER = {
    "str_length": 1,
    "str_char_at": 2,
    "sb_length": 3,
    "vec_size": 3,
    "sb_char_at": 4,
    "sb_add_char": 5,
    "vec_at": 6,
    "vec_empty": 7,
    "sys_copy": 8,
    "m_abs_i": 9,
    "m_max_i": 10,
    "m_min_i": 11,
    "g_set_color": 12,
    "box_i": 13,
}
CLASSES_NO_GAME_EXTENDS = {
    "java/lang/String",
    "java/lang/StringBuffer",
    "java/lang/StringBuilder",
    "java/lang/Integer",
    "java/lang/Long",
    "java/lang/Character",
    "java/lang/Boolean",
    "java/lang/Byte",
    "java/lang/Short",
    "java/lang/Float",
    "java/lang/Double",
}


def native_id(name, cls=None):
    if name == ".":
        return 0
    if name[:4] in ("get:", "set:"):
        slots = [field_offsets[cls][f] for f in name[4:].split(",")]
        name = name[:3] + "_words " + ", ".join(map(str, slots))
    if name.endswith("!"):
        name = name[:-1]
        capabilities_of_handler.setdefault(name, set()).add("")
    capabilities_of_handler.setdefault(name, set()).add(need)
    return handlers.setdefault(name, len(handlers) + 1)


for path in sorted(glob.glob(os.path.join(root, "api", "*.api"))):
    need, out = "", rows_by_capability[""]
    for no, raw in enumerate(open(path), 1):
        line = raw.split("#")[0].rstrip() if not raw.startswith("  ") else raw.rstrip()
        if not line.strip():
            continue
        where = f"{os.path.basename(path)}:{no}"
        w = line.split()
        if not line.startswith("  "):
            kind, name = w[0], w[1]
            if kind in ("needs", "names"):
                if name != "-" and name not in CAPABILITIES:
                    sys.exit(f"{where}: unknown capability {name}")
                need = "" if name == "-" else name
                out = rows_by_capability.setdefault(need if kind == "needs" else "", [])
                continue
            if name in seen:
                sys.exit(f"{where}: {name} declared twice")
            seen.add(name)
            field_offsets[name] = dict(field_offsets.get(w[2] if len(w) > 2 else "", {}))
            if kind == "interface":
                out.append(f"C 1537 {name} java/lang/Object {w[2] if len(w) > 2 else '-'}")
            elif kind == "throwable":
                out.append(f"C 1 {name} {w[2]} -")
                out.append(f"M 1 <init> ()V {native_id('throw_init')}")
                out.append(f"M 1 <init> (Ljava/lang/String;)V {native_id('throw_init_msg')}")
            elif kind in ("class", "abstractclass"):
                sup = w[2] if len(w) > 2 else "java/lang/Object"
                flags = 1 + (16 if name in CLASSES_NO_GAME_EXTENDS else 0)
                out.append(f"C {flags} {name} {sup} {w[3] if len(w) > 3 else '-'}")
            else:
                sys.exit(f"{where}: unknown declaration {kind}")
        elif w[0] == "f":
            w = w[1:]
            flags = 1
            while w[0] in FLAGS:
                flags |= FLAGS[w.pop(0)]
            value = "-"
            if "=" in w:
                value = str(int(w[w.index("=") + 1], 0))
            elif w[-1].startswith('"'):
                value = w[-1][:-1]
            if not flags & 8:
                own = field_offsets[name]
                own[w[0]] = own.get("", 8)
                own[""] = own[w[0]] + (8 if w[1] in "JD" else 4)
                field_constants.append((name_of_field_constant(path, name, w[0]), own[w[0]]))
            out.append(f"F {flags} {w[0]} {w[1]} {value}")
        else:
            flags = 1
            while w[0] in FLAGS:
                flags |= FLAGS[w.pop(0)]
            m = re.match(r"^([\w<>$]+)(\(.*\).+)$", w[0])
            if not m:
                sys.exit(f"{where}: bad member {line!r}")
            if flags & 1024:
                out.append(f"M {flags} {m[1]} {m[2]} -")
            else:
                if len(w) < 2:
                    sys.exit(f"{where}: {w[0]} has no handler")
                out.append(f"M {flags | 256} {m[1]} {m[2]} {native_id(w[1], name)}")

tables = {k: "\n".join(v) + "\n" for k, v in rows_by_capability.items() if v}
defined = set()
read_constants = set()
for path in glob.glob(os.path.join(root, "**", "*.blood"), recursive=True):
    src = open(path).read()
    read_constants |= set(re.findall(r"\bjasm\.at\.(\w+)", src))
    if "namespace jasm.nat" in src:
        defined |= set(re.findall(r"^pub fn (\w+)\(mut vm: jasm\.Vm, a: u32\)", src, re.M))
missing = [h for h in handlers if h not in defined and " " not in h]
if missing:
    sys.exit(f"{len(missing)} handlers are not defined: {' '.join(missing)}")
offsets_read = {}
for constant, offset in field_constants:
    if constant in read_constants and offsets_read.setdefault(constant, offset) != offset:
        sys.exit(f"{constant} is a field of two classes")
unknown = read_constants - set(offsets_read)
if unknown:
    sys.exit(f"no class declares {' '.join(sorted(unknown))}")
HANDLERS_PER_FUNCTION = 128
names = list(handlers.items())
optional = [n for n in CAPABILITIES if n in tables]
with open(os.path.join(root, "gen_api.blood"), "w") as f:
    f.write("/// Generated by tools/emulator/generate_api.py from core/api. Do not edit.\nnamespace jasm\n\n")
    for n in ["", *optional]:
        z = zlib.compressobj(9, zlib.DEFLATED, -15, 9)
        d = z.compress(tables[n].encode()) + z.flush()
        f.write(
            f'priv const API{"_" * bool(n)}{n.upper()}: [u8; {len(d)}] = b"'
            + "".join(f"\\x{b:02x}" for b in d)
            + '"\n\n'
        )
    f.write(f"pub const API_PARTS: u64 = {len(optional) + 1}\n\n")
    f.write("pub fn api_part(k: u64) -> Vec<u8> {\n    match k {\n        0 => jasm.zip.unpack(API)\n")
    for i, n in enumerate(optional, 1):
        f.write(
            f"        {i} => if BUILT & CAN_{n.upper()} != 0 {{ jasm.zip.unpack(API_{n.upper()}) }} else {{ [] }}\n"
        )
    f.write("        _ => []\n    }\n}\n\n")
    f.write(f"pub fn Vm.native_at(mut vm: Vm, id: u32, a: u32) {{\n    match id / {HANDLERS_PER_FUNCTION} {{\n")
    count = (len(names) + HANDLERS_PER_FUNCTION) // HANDLERS_PER_FUNCTION
    for p in range(count):
        f.write(f"        {p} => natives_{p}(mut vm, id, a)\n")
    f.write("        _ => {}\n    }\n}\n\n")
    f.write("pub fn shortcut(id: u32) -> u32 {\n    match id {\n")
    for name, i in names:
        if name in DONE_BY_THE_BROWSER:
            f.write(f"        {i} => {DONE_BY_THE_BROWSER[name]}\n")
        elif re.fullmatch(r"get_words \d+", name):
            f.write(f"        {i} => {0x10000 + int(name.split()[1])}\n")
        elif re.fullmatch(r"set_words \d+", name):
            f.write(f"        {i} => {0x20000 + int(name.split()[1])}\n")
    f.write("        _ => 0\n    }\n}\n")
    for p in range(count):
        f.write(f"\npriv fn natives_{p}(mut vm: Vm, id: u32, a: u32) {{\n    match id {{\n")
        for name, i in names:
            if i // HANDLERS_PER_FUNCTION != p:
                continue
            if " " in name:
                f.write(f"        {i} => jasm.nat.{name.split()[0]}(mut vm, a, [{name.split(' ', 1)[1]}])\n")
                continue
            call = f"jasm.nat.{name}(mut vm, a)"
            if len(capabilities_of_handler[name]) == 1 and "" not in capabilities_of_handler[name]:
                call = f"if BUILT & CAN_{next(iter(capabilities_of_handler[name])).upper()} != 0 {{ {call} }}"
            f.write(f"        {i} => {call}\n")
        f.write("        _ => {}\n    }\n}\n")
with open(os.path.join(root, "gen_fields.blood"), "w") as f:
    f.write(
        "/// Generated by tools/emulator/generate_api.py: where the fields of some classes lie. Do not edit.\nnamespace jasm.at\n\n"
    )
    for constant, offset in offsets_read.items():
        f.write(f"pub const {constant}: u32 = {offset}\n")
print(
    f"{len(seen)} classes, {len(handlers)} natives, "
    + ", ".join(f"{len(t)} bytes of {k or 'table'}" for k, t in tables.items())
)
