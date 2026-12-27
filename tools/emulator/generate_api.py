#!/usr/bin/env python3
"""Compiles core/api/*.api into core/gen_api.blood: the class table the linker reads and the
switch that sends a native id to its handler. Run it after editing an .api file.

A line `needs http` (or socket, file, camera, bluetooth) puts the classes after it, up to
`needs -` or the end of the file, behind that capability of `core/port.blood`: a build without
it has neither their rows nor the code of their handlers.

`names bluetooth` keeps the rows in every build and leaves out only the handlers, which then do
nothing: for classes a game must find even where the thing itself is absent, as on a phone with
Bluetooth switched off. A handler written with `!` after its name is called in every build; it
has to refuse by itself (`vm.can`)."""

import glob
import os
import re
import sys
import zlib

root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "core")
FLAGS = {"public": 1, "private": 2, "protected": 4, "static": 8, "final": 16, "sync": 32, "abstract": 1024}
handlers, out, seen = {}, [], set()
NEEDS = ["http", "socket", "file", "camera", "bluetooth"]
# Rows by capability ('' for every build), and under which capabilities each handler is named.
parts, used, need = {"": out}, {}, ""

# Instance field offsets by class, so that handlers can name fields: `get:x`, `set:x,y`.
layout, consts = {}, []

# What web/src/emulator/machine/jit.ts does itself instead of calling the handler; the numbers are its cases.
SHORT = {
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
# No game can extend these, so a call through one of them always means the same method.
FINAL = {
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


def native(name, cls=None):
    if name == ".":
        return 0
    if name[:4] in ("get:", "set:"):
        slots = [layout[cls][f] for f in name[4:].split(",")]
        name = name[:3] + "_words " + ", ".join(map(str, slots))
    if name.endswith("!"):
        name = name[:-1]
        used.setdefault(name, set()).add("")
    used.setdefault(name, set()).add(need)
    return handlers.setdefault(name, len(handlers) + 1)


for path in sorted(glob.glob(os.path.join(root, "api", "*.api"))):
    need, out = "", parts[""]
    for no, raw in enumerate(open(path), 1):
        line = raw.split("#")[0].rstrip() if not raw.startswith("  ") else raw.rstrip()
        if not line.strip():
            continue
        where = f"{os.path.basename(path)}:{no}"
        w = line.split()
        if not line.startswith("  "):
            kind, name = w[0], w[1]
            if kind in ("needs", "names"):
                if name != "-" and name not in NEEDS:
                    sys.exit(f"{where}: unknown capability {name}")
                need = "" if name == "-" else name
                out = parts.setdefault(need if kind == "needs" else "", [])
                continue
            if name in seen:
                sys.exit(f"{where}: {name} declared twice")
            seen.add(name)
            layout[name] = dict(layout.get(w[2] if len(w) > 2 else "", {}))
            if kind == "interface":
                out.append(f"C 1537 {name} java/lang/Object {w[2] if len(w) > 2 else '-'}")
            elif kind == "throwable":
                out.append(f"C 1 {name} {w[2]} -")
                out.append(f"M 1 <init> ()V {native('throw_init')}")
                out.append(f"M 1 <init> (Ljava/lang/String;)V {native('throw_init_msg')}")
            elif kind in ("class", "abstractclass"):
                sup = w[2] if len(w) > 2 else "java/lang/Object"
                flags = 1 + (16 if name in FINAL else 0)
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
                own = layout[name]
                own[w[0]] = own.get("", 8)
                own[""] = own[w[0]] + (8 if w[1] in "JD" else 4)
                if "m3g" in path or "vendor" in path or "port" in path:
                    consts.append((name.split("/")[-1], w[0], own[w[0]]))
                elif "micro3d" in path:
                    consts.append(("MC_" + name.split("/")[-1], w[0], own[w[0]]))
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
                out.append(f"M {flags | 256} {m[1]} {m[2]} {native(w[1], name)}")

tables = {k: "\n".join(v) + "\n" for k, v in parts.items() if v}
# Handlers without a definition log themselves when called, so an unfinished API still runs.
defined = set()
for path in glob.glob(os.path.join(root, "**", "*.blood"), recursive=True):
    src = open(path).read()
    if "namespace jasm.nat" in src:
        defined |= set(re.findall(r"^pub fn (\w+)\(mut vm: jasm\.Vm, a: u32\)", src, re.M))
missing = [h for h in handlers if h not in defined and " " not in h]
# The match is split so that no single function grows out of hand.
CHUNK = 128
names = list(handlers.items())
optional = [n for n in NEEDS if n in tables]
with open(os.path.join(root, "gen_api.blood"), "w") as f:
    f.write("/// Generated by tools/emulator/generate_api.py from core/api. Do not edit.\nnamespace jasm\n\n")
    f.write(
        "/// The class table, one line for a class (C), field (F) or method (M): flags, name and so on, then\n/// the constant or the handler. Packed with raw deflate, which makes 118 KB into 24.\n"
    )
    for n in ["", *optional]:
        z = zlib.compressobj(9, zlib.DEFLATED, -15, 9)
        d = z.compress(tables[n].encode()) + z.flush()
        f.write(
            f'priv const API{"_" * bool(n)}{n.upper()}: [u8; {len(d)}] = b"'
            + "".join(f"\\x{b:02x}" for b in d)
            + '"\n\n'
        )
    f.write("/// Part 0 is in every build; the others are the classes a capability brings, empty without it.\n")
    f.write(f"pub const API_PARTS: u64 = {len(optional) + 1}\n")
    f.write("pub fn api_part(k: u64) -> Vec<u8> {\n    match k {\n        0 => jasm.zip.unpack(API)\n")
    for i, n in enumerate(optional, 1):
        f.write(
            f"        {i} => if BUILT & CAN_{n.upper()} != 0 {{ jasm.zip.unpack(API_{n.upper()}) }} else {{ [] }}\n"
        )
    f.write("        _ => []\n    }\n}\n\n")
    f.write("/// Runs native `id` with its arguments at guest address `a`.\n")
    f.write(f"pub fn Vm.native_at(mut vm: Vm, id: u32, a: u32) {{\n    match id / {CHUNK} {{\n")
    count = (len(names) + CHUNK) // CHUNK
    for p in range(count):
        f.write(f"        {p} => natives_{p}(mut vm, id, a)\n")
    f.write("        _ => {}\n    }\n}\n")
    f.write("/// The case of web/js/jit.js that does the same as native `id`, or 0.\n")
    f.write("pub fn shortcut(id: u32) -> u32 {\n    match id {\n")
    for name, i in names:
        if name in SHORT:
            f.write(f"        {i} => {SHORT[name]}\n")
        elif re.fullmatch(r"get_words \d+", name):
            f.write(f"        {i} => {0x10000 + int(name.split()[1])}\n")
        elif re.fullmatch(r"set_words \d+", name):
            f.write(f"        {i} => {0x20000 + int(name.split()[1])}\n")
    f.write("        _ => 0\n    }\n}\n")
    for p in range(count):
        f.write(f"priv fn natives_{p}(mut vm: Vm, id: u32, a: u32) {{\n    match id {{\n")
        for name, i in names:
            if i // CHUNK != p:
                continue
            if " " in name:
                f.write(f"        {i} => jasm.nat.{name.split()[0]}(mut vm, a, [{name.split(' ', 1)[1]}])\n")
                continue
            call = f"jasm.nat.{name}(mut vm, a)" if name in defined else f'vm.unfinished("{name}")'
            # A handler only classes of one capability name goes with that capability.
            if len(used[name]) == 1 and "" not in used[name]:
                call = f"if BUILT & CAN_{next(iter(used[name])).upper()} != 0 {{ {call} }}"
            f.write(f"        {i} => {call}\n")
        f.write("        _ => {}\n    }\n}\n")
with open(os.path.join(root, "gen_fields.blood"), "w") as f:
    f.write(
        "/// Generated by tools/emulator/generate_api.py: where the fields of some classes lie. Do not edit.\nnamespace jasm.at\n\n"
    )
    for c, n, o in consts:
        f.write(f"pub const {c.upper()}_{n.upper()}: u32 = {o}\n")
print(
    f"{len(seen)} classes, {len(handlers)} natives, "
    + ", ".join(f"{len(t)} bytes of {k or 'table'}" for k, t in tables.items())
)
if missing:
    print(len(missing), "undefined:", " ".join(missing))
