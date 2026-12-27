import os
import re
import subprocess
import sys
import tempfile
import zipfile

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if len(sys.argv) < 2:
    sys.exit("usage: python3 demo/build.py ART_DIR [OUT.jar], where demo/art.py wrote ART_DIR")
art = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else f"{root}/web/demo/red-route.jar"
tmp = tempfile.mkdtemp()
home = (
    os.environ.get("JAVA_HOME")
    or subprocess.run(["/usr/libexec/java_home", "-v", "17"], capture_output=True, text=True).stdout.strip()
)


def is_phone_class(name):
    return "." in name and not name.startswith("java.")


def types(d):
    out, i = [], 0
    while i < len(d):
        n = 0
        while d[i] == "[":
            n += 1
            i += 1
        if d[i] == "L":
            j = d.index(";", i)
            t = d[i + 1 : j].replace("/", ".").replace("$", ".")
            i = j + 1
        else:
            t = dict(B="byte", C="char", D="double", F="float", I="int", J="long", S="short", Z="boolean", V="void")[
                d[i]
            ]
            i += 1
        out.append(t + "[]" * n)
    return out


want = {
    "javax/microedition/midlet/MIDlet",
    "javax/microedition/lcdui/Display",
    "javax/microedition/lcdui/Displayable",
    "javax/microedition/lcdui/Canvas",
    "javax/microedition/lcdui/game/GameCanvas",
    "javax/microedition/lcdui/Graphics",
    "javax/microedition/lcdui/Image",
    "javax/microedition/lcdui/Font",
    "javax/microedition/media/Manager",
    "javax/microedition/media/Player",
    "javax/microedition/rms/RecordStore",
}
cur = None
src = {}
for f in ("lcdui.api", "more.api", "java.api", "vendor.api"):
    p = f"{root}/core/api/{f}"
    if not os.path.exists(p):
        continue
    for l in open(p):
        if l[:1] not in " \n#":
            w = l.split()
            kind = w[0]
            name = w[1]
            cur = name if name in want and name not in src else None
            if cur:
                src[cur] = [kind, [x for x in w[2:] if x in want], []]
        elif cur and l.strip():
            t = l.split()
            if t[0] == "f":
                k = [x for x in t[1:] if x != "static"]
                src[cur][2].append(
                    f"public static final {types(k[1])[0]} {k[0]} = {k[3]};"
                    if "=" in l and k[1] in "IZBSJ" and re.fullmatch(r"-?\d+", k[3])
                    else ""
                )
                continue
            m = re.match(r"\s*((?:static |abstract |final |protected |native )*)([\w<>]+)\((.*?)\)(\S+)", l)
            if not m or m[2] == "<clinit>":
                continue
            args = ", ".join(f"{a} a{i}" for i, a in enumerate(types(m[3])))
            r = types(m[4])[0]
            if any(is_phone_class(x) and x.replace(".", "/").rstrip("[]") not in want for x in types(m[3]) + [r]):
                continue
            if m[2] == "<init>":
                src[cur][2].append(f"public {cur.split('/')[-1]}({args}) {{ }}")
            elif src[cur][0] == "interface":
                src[cur][2].append(
                    f"{r} {m[2]}({args}) throws MediaException;" if "media" in cur else f"{r} {m[2]}({args});"
                )
            else:
                vis = (
                    "protected"
                    if m[2]
                    in (
                        "startApp",
                        "pauseApp",
                        "destroyApp",
                        "keyPressed",
                        "keyReleased",
                        "keyRepeated",
                        "pointerPressed",
                        "pointerReleased",
                        "pointerDragged",
                        "paint",
                        "showNotify",
                        "hideNotify",
                        "sizeChanged",
                    )
                    else "public"
                )
                src[cur][2].append(
                    f"{vis} {'static ' if 'static' in m[1] else ''}{r} {m[2]}({args}) {'throws Exception ' if cur.split('/')[-1] in ('RecordStore', 'Manager') or m[2] == 'createImage' else ''}{{ {'' if r == 'void' else 'return ' + ('false' if r == 'boolean' else '0' if r in ('int', 'long', 'byte', 'short', 'char', 'float', 'double') else 'null') + ';'} }}"
                )
for n, (kind, up, body) in src.items():
    d, c = n.rsplit("/", 1)
    os.makedirs(f"{tmp}/s/{d}", exist_ok=True)
    head = f"public {'interface' if kind == 'interface' else 'class'} {c}" + (
        f" extends {up[0].replace('/', '.')}" if up and kind != "interface" else ""
    )
    if n.endswith("Displayable") or not up or kind == "interface":
        pass
    else:
        body = (
            [f"protected {c}() {{ super(); }}"] * (not any(b.startswith(f"public {c}()") for b in body)) + body
            if c not in ("GameCanvas",)
            else [b.replace("{ }", "{ super(); }") for b in body]
        )
    open(f"{tmp}/s/{n}.java", "w").write(
        f"package {d.replace('/', '.')};\n"
        + ("class MediaException extends Exception { }\n" if c == "Player" else "")
        + head
        + " {\n"
        + "\n".join(sorted(set(b for b in body if b)))
        + "\n}\n"
    )
os.makedirs(f"{tmp}/api")
os.makedirs(f"{tmp}/out")


def javac(out, files, *a):
    r = subprocess.run(
        [f"{home}/bin/javac", "--release", "8", "-nowarn", "-g:none", "-d", out, *a, *files],
        capture_output=True,
        text=True,
    )
    if r.returncode:
        sys.exit(r.stderr[:4000])


javac(f"{tmp}/api", [f"{tmp}/s/{n}.java" for n in src])
javac(f"{tmp}/out", [f"{root}/demo/src/RedRoute.java"], "-cp", f"{tmp}/api")
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    z.writestr(
        "META-INF/MANIFEST.MF",
        "Manifest-Version: 1.0\r\nMIDlet-Name: Red Route\r\nMIDlet-Version: 1.0\r\nMIDlet-Vendor: Bloody Jasm\r\nMIDlet-1: Red Route,,RedRoute\r\nMicroEdition-Configuration: CLDC-1.1\r\nMicroEdition-Profile: MIDP-2.0\r\nNokia-MIDlet-Original-Display-Size: 240,320\r\n",
    )
    for d in (f"{tmp}/out", art):
        for n in sorted(os.listdir(d)):
            z.write(os.path.join(d, n), n)
print(out, os.path.getsize(out))
