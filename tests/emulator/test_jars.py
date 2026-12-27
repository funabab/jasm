import os
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

from java_stubs import StubWriter

root = Path(__file__).resolve().parents[2]
GAMES = root / "tests" / "games"
GAMES_ALONE = ("Probe", "Bench", "Reply", "Screens", "Letters")
CLASS_VERSION = slice(4, 8)
CLASS_VERSION_OF_PHONES = b"\0\3\0\x2d"


def find_javac():
    home = os.environ.get("JAVA_HOME")
    finder = Path("/usr/libexec/java_home")
    if not home and finder.exists():
        home = subprocess.run([finder], capture_output=True, text=True).stdout.strip()
    javac = Path(home, "bin", "javac") if home else shutil.which("javac")
    if not javac or not Path(javac).exists():
        sys.exit("selftest: no JDK found (set JAVA_HOME)")
    return javac


def compile_java(javac, sources, output, *options):
    output.mkdir(parents=True, exist_ok=True)
    command = [javac, "--release", "8", "-nowarn", "-Xlint:-options", "-g:none", "-d", output, *options, *sources]
    result = subprocess.run(command, capture_output=True, text=True)
    if result.returncode:
        sys.exit("selftest: javac failed\n" + result.stderr[:6000])


def compile_games(folder):
    javac = find_javac()
    stubs = StubWriter(root / "core" / "api").write(folder / "s")
    compile_java(javac, stubs, folder / "api")
    compile_java(javac, sorted(GAMES.glob("*.java")), folder / "out", "-cp", folder / "api")
    return sorted((folder / "out").iterdir())


def manifest(name, *more):
    lines = [
        "Manifest-Version: 1.0",
        f"MIDlet-Name: {name}",
        "MIDlet-Version: 1.0",
        "MIDlet-Vendor: Bloody Jasm",
        f"MIDlet-1: {name},,{name}",
        "MicroEdition-Configuration: CLDC-1.1",
        "MicroEdition-Profile: MIDP-2.0",
        *more,
    ]
    return "".join(line + "\r\n" for line in lines)


def write_game_jar(name, folder, output):
    classes = compile_games(folder)
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as jar:
        jar.writestr("META-INF/MANIFEST.MF", manifest(name))
        for file in classes:
            if file.name.startswith(name):
                code = bytearray(file.read_bytes())
                code[CLASS_VERSION] = CLASS_VERSION_OF_PHONES
                jar.writestr(file.name, bytes(code))


def write_checks_jar(folder):
    output = folder / "checks.jar"
    classes = compile_games(folder)
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as jar:
        jar.writestr("META-INF/MANIFEST.MF", manifest("Checks", "Checks-Number: 42"))
        for file in classes:
            if not file.name.startswith(GAMES_ALONE):
                jar.write(file, file.name)
        jar.writestr("data/hello.txt", "hello from the jar")
        jar.writestr("data/caf\u00e9.txt", "hello from the jar")
        jar.writestr("side.bin", bytes(range(16)))
    return output
