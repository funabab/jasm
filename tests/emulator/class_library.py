#!/usr/bin/env python3
"""Runs tests/games/Checks.java, a MIDlet that exercises the class library, inside the emulator.

    selftest.py [JASM] [--keep DIR]
    selftest.py --browser
    selftest.py --probe OUT.jar
    selftest.py --bench OUT.jar
    selftest.py --reply OUT.jar
    selftest.py --screens OUT.jar
    selftest.py --letters OUT.jar

The test is compiled with javac against empty classes made from core/api/*.api, packed as a
JAR and played by the command-line build (default .blood/jasm). It is never run on a JVM. Every
check prints `ok NAME` or `FAIL NAME ...`; the script fails unless all pass and `done` is seen.
`--browser` tries only the browser build, web/bin/jasm.wasm, which needs no Blood.
`--probe` only builds tests/games/Probe.java, a MIDlet for trying a real host (tests/browser/host-requests.ts, the
macOS player), as a JAR and runs nothing; `--bench` does so with tests/games/Bench.java,
`--reply` with tests/games/Reply.java, `--screens` with tests/games/Screens.java, which tests/emulator/phone-screens.ts plays,
and `--letters` with tests/games/Letters.java, which tests/emulator/text-entry.ts plays.
Needs a JDK (JAVA_HOME, or the newest one `/usr/libexec/java_home` knows).
"""

import os
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile

root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
args = sys.argv[1:]
keep = args[args.index("--keep") + 1] if "--keep" in args else None
only = "--browser" in args  # the command-line build is not here, or not wanted
build = next((x for x in ("--probe", "--bench", "--reply", "--screens", "--letters") if x in args), None)
probe = args[args.index(build) + 1] if build else None
jasm = next(
    (
        a
        for i, a in enumerate(args)
        if not a.startswith("--")
        and (i == 0 or args[i - 1] not in ("--keep", "--probe", "--bench", "--reply", "--screens", "--letters"))
    ),
    os.path.join(root, ".blood", "jasm"),
)
home = os.environ.get("JAVA_HOME") or (
    os.path.exists("/usr/libexec/java_home")
    and subprocess.run(["/usr/libexec/java_home"], capture_output=True, text=True).stdout.strip()
)
javac = os.path.join(home, "bin", "javac") if home else shutil.which("javac")
if not javac or not os.path.exists(javac):
    sys.exit("selftest: no JDK found (set JAVA_HOME)")

PRIM = dict(B="byte", C="char", D="double", F="float", I="int", J="long", S="short", Z="boolean", V="void")


def types(d):
    """Java type names for a descriptor fragment, and the classes it names."""
    out, i = [], 0
    while i < len(d):
        n = 0
        while d[i] == "[":
            n += 1
            i += 1
        if d[i] == "L":
            j = d.index(";", i)
            t = d[i + 1 : j]
            i = j + 1
        else:
            t = PRIM[d[i]]
            i += 1
        out.append((t, n))
    return out


def java(t):
    return t[0].replace("/", ".") + "[]" * t[1]


# Every class the emulator provides outside java.*, as source with empty bodies.
classes, cur = {}, None
for f in sorted(os.listdir(os.path.join(root, "core", "api"))):
    for line in open(os.path.join(root, "core", "api", f)):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        w = line.split()
        if w[0] in ("needs", "names"):
            continue
        if not line.startswith(" "):
            kind, name = w[0], w[1]
            sup = w[2] if len(w) > 2 and kind != "interface" else None
            ifs = w[2] if kind == "interface" and len(w) > 2 else w[3] if len(w) > 3 else "-"
            cur = classes[name] = dict(kind=kind, sup=sup, ifs=[] if ifs == "-" else ifs.split(","), body=[])
        elif w[0] == "f":
            k = [x for x in w[1:] if x != "static"]
            if "=" in w and re.fullmatch(r"-?\d+", w[-1]) and k[1] in PRIM:
                cur["body"].append(
                    (
                        None,
                        f"public static final {PRIM[k[1]]} {k[0]} = ({PRIM[k[1]]}) {w[-1]}{'L' if k[1] == 'J' else ''};",
                    )
                )
            elif len(k) > 2 and k[1] == "Ljava/lang/String;" and k[-1].startswith('"'):
                cur["body"].append((None, f"public static final String {k[0]} = {k[-1]};"))
        else:
            m = re.match(r"\s*((?:\w+ )*)([\w<>$]+)\((.*?)\)(\S+)", line)
            if m and m[2] != "<clinit>":
                cur["body"].append(((m[1], m[2], types(m[3]), types(m[4])[0]), None))


def known(t):
    return (
        t[0] in PRIM.values()
        or t[0].startswith("java/")
        or t[0] in classes
        and "$" not in t[0]
        and not t[0].startswith("jasm/")
    )


def source(name, c):
    pkg, short = name.rsplit("/", 1)
    face = c["kind"] == "interface"
    out = []
    for sig, text in c["body"]:
        if text:
            out.append(text)
            continue
        flags, n, ps, r = sig
        if not all(known(t) for t in ps + [r]):
            continue
        a = ", ".join(f"{java(t)} a{i}" for i, t in enumerate(ps))
        back = (
            ""
            if r == ("void", 0)
            else "return false;"
            if r == ("boolean", 0)
            else "return 0;"
            if r[1] == 0 and r[0] in PRIM.values()
            else "return null;"
        )
        if n == "<init>":
            out.append(f"public {short}({a}) {{ }}")
        elif face:
            out.append(f"{'static' if 'static' in flags else 'default'} {java(r)} {n}({a}) {{ {back} }}")
        else:
            out.append(f"public {'static ' if 'static' in flags else ''}{java(r)} {n}({a}) {{ {back} }}")
    if not face and not any(o.startswith(f"public {short}()") for o in out):
        out.append(f"public {short}() {{ }}")
    head = f"public interface {short}" if face else f"public class {short}"
    sup = c["sup"] or ("java/lang/Object" if c["kind"] != "throwable" else "java/lang/Exception")
    ifs = [i for i in c["ifs"] if known((i, 0))]
    if face:
        head += (" extends " + ", ".join(i.replace("/", ".") for i in ifs)) if ifs else ""
    else:
        head += f" extends {sup.replace('/', '.')}" + (
            (" implements " + ", ".join(i.replace("/", ".") for i in ifs)) if ifs else ""
        )
    return f"package {pkg.replace('/', '.')};\n{head} {{\n" + "\n".join(dict.fromkeys(out)) + "\n}\n"


tmp = keep or tempfile.mkdtemp()
for d in ("s", "api", "out"):
    os.makedirs(os.path.join(tmp, d), exist_ok=True)
files = []
for name, c in classes.items():
    if name.startswith(("java/", "jasm/")) or "$" in name:
        continue
    p = os.path.join(tmp, "s", name + ".java")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    open(p, "w").write(source(name, c))
    files.append(p)


def compile_(out, srcs, *more):
    r = subprocess.run(
        [javac, "--release", "8", "-nowarn", "-Xlint:-options", "-g:none", "-d", out, *more, *srcs],
        capture_output=True,
        text=True,
    )
    if r.returncode:
        sys.exit("selftest: javac failed\n" + r.stderr[:6000])


compile_(os.path.join(tmp, "api"), files)
tests = os.path.join(root, "tests", "games")
compile_(
    os.path.join(tmp, "out"),
    [os.path.join(tests, f) for f in sorted(os.listdir(tests)) if f.endswith(".java")],
    "-cp",
    os.path.join(tmp, "api"),
)
if probe:
    name = build[2:].capitalize()
    with zipfile.ZipFile(probe, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "META-INF/MANIFEST.MF",
            f"Manifest-Version: 1.0\r\nMIDlet-Name: {name}\r\nMIDlet-Version: 1.0\r\nMIDlet-Vendor: Bloody Jasm\r\nMIDlet-1: {name},,{name}\r\nMicroEdition-Configuration: CLDC-1.1\r\nMicroEdition-Profile: MIDP-2.0\r\n",
        )
        for n in sorted(os.listdir(os.path.join(tmp, "out"))):
            if n.startswith(name):
                c = bytearray(open(os.path.join(tmp, "out", n), "rb").read())
                c[4:8] = b"\0\3\0\x2d"  # the version phones knew; some emulators refuse later ones
                z.writestr(n, bytes(c))
    if not keep:
        shutil.rmtree(tmp, ignore_errors=True)
    print(probe)
    sys.exit(0)
jar = os.path.join(tmp, "checks.jar")
with zipfile.ZipFile(jar, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr(
        "META-INF/MANIFEST.MF",
        "Manifest-Version: 1.0\r\nMIDlet-Name: Checks\r\nMIDlet-Version: 1.0\r\nMIDlet-Vendor: Bloody Jasm\r\nMIDlet-1: Checks,,Checks\r\nMicroEdition-Configuration: CLDC-1.1\r\nMicroEdition-Profile: MIDP-2.0\r\nChecks-Number: 42\r\n",
    )
    for n in sorted(os.listdir(os.path.join(tmp, "out"))):
        if not n.startswith(("Probe", "Bench", "Reply", "Screens", "Letters")):
            z.write(os.path.join(tmp, "out", n), n)
    z.writestr("data/hello.txt", "hello from the jar")
    z.writestr("data/caf\u00e9.txt", "hello from the jar")
    z.writestr("side.bin", bytes(range(16)))
ok, bad, done = [], [], True
# Once with a host that can do everything a game may ask of it (cli/host.blood), once with one that can do nothing.
for host in () if only else ("31", "0"):
    open(os.path.join(tmp, "attrs.jad"), "w").write(
        f"Checks-Extra: from the jad\n@microedition.locale: de-DE\n@checks.own: yes\n@checks.host: {'yes' if host != '0' else 'no'}\n"
    )
    raw = os.path.join(tmp, "frames.raw")
    run = subprocess.run(
        [
            jasm,
            jar,
            "--attrs",
            os.path.join(tmp, "attrs.jad"),
            "--size",
            "64x64",
            "--ms",
            "6000",
            "--work",
            "20000",
            "--host",
            host,
            "--keys",
            "1500:aside 2500:back",
            "--every",
            "500",
            "--frames",
            raw,
        ],
        capture_output=True,
        text=True,
        timeout=120,
    )
    log = run.stderr.split("\n")
    if host != "0":
        # The run ends with the test camera's stripes over the canvas at (8, 4), 16 by 12.
        last = open(raw, "rb").read()[-64 * 64 * 4 :]

        def at(x, y, last=last):
            return tuple(last[(y * 64 + x) * 4 :][:4])

        good = (
            len(last) == 64 * 64 * 4
            and at(8, 4) == (0, 0, 200, 255)
            and at(23, 15) == (15, 11, 200, 255)
            and all(at(x, y)[2] != 200 for x, y in ((7, 4), (24, 4), (8, 3), (8, 16)))
        )
        log.append("ok camera.viewfinder" if good else f"FAIL camera.viewfinder {at(8, 4)} {at(23, 15)} {at(7, 4)}")
    ok += [l for l in log if l.startswith("ok ")]
    bad += [f"host {host}: {l}" for l in log if l.startswith("FAIL") or "uncaught" in l or l.startswith("fault")]
    if run.returncode or "done" not in log:
        done = False
        print("\n".join(l for l in log if not l.startswith("ok "))[-3000:])
# And in the browser build, which leaves out what a page can never do: there the checks of the run
# without a host have to pass just the same. Skipped when that build or Node is not there.
module, node = os.path.join(root, "web", "bin", "jasm.wasm"), shutil.which("node")
module_wanted = os.path.exists(module) and node
if only:
    if not module_wanted:
        sys.exit("selftest: no web/bin/jasm.wasm (node tools/emulator/release-files.ts), or no Node")
    open(os.path.join(tmp, "attrs.jad"), "w").write(
        "Checks-Extra: from the jad\n@microedition.locale: de-DE\n@checks.own: yes\n@checks.host: no\n"
    )
for way in ([], ["all"]) if module_wanted else ():
    # Once interpreted and once with everything translated to WebAssembly.
    name = "browser build" + (", translated" if way else "")
    run = subprocess.run(
        [
            node,
            os.path.join(root, "tests", "emulator", "class-library.ts"),
            module,
            jar,
            os.path.join(tmp, "attrs.jad"),
            *way,
        ],
        capture_output=True,
        text=True,
    )
    log = run.stdout.split("\n")
    ok += [l for l in log if l.startswith("ok ")]
    bad += [
        f"{name}: {l}"
        for l in log
        if l.startswith("FAIL") or "uncaught" in l or l.startswith("fault") or "not found" in l
    ]
    if run.returncode or "done" not in log:
        done = False
        print(f"{name}:\n" + (run.stderr or "\n".join(l for l in log if not l.startswith("ok ")))[-3000:])
for l in bad:
    print(l)
if not keep:
    shutil.rmtree(tmp, ignore_errors=True)
if bad or not done:
    sys.exit(f"selftest: {len(ok)} passed, {len(bad)} failed" + ("" if done else ", and it did not finish"))
print(f"selftest: {len(ok)} passed" + ("" if module_wanted else " (the browser build was not there to try)"))
