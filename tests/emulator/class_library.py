#!/usr/bin/env python3
"""Plays tests/games/Checks.java, a game that tries the class library, in the emulator.

    python3 tests/emulator/class_library.py [JASM] [--keep DIR]
    python3 tests/emulator/class_library.py --browser
    python3 tests/emulator/class_library.py --probe OUT.jar     (or --bench, --reply, --screens, --letters)

It is compiled against empty classes made from core/api/*.api, and played by the command-line build (JASM, .blood/jasm
if not said) and by the browser build, web/bin/jasm.wasm. No Java machine ever runs it. Every check prints
`ok NAME` or `FAIL NAME`; all have to pass, and the game has to come to its end.
  --browser   plays only the browser build, which needs no Blood
  --keep      leaves the sources, classes and JAR in DIR
The others only build the JAR of one game of tests/games: Probe, Bench, Reply, Screens or Letters.
Needs a JDK: JAVA_HOME, or the newest one that /usr/libexec/java_home knows.
"""

import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from test_jars import GAMES_ALONE, root, write_checks_jar, write_game_jar

BROWSER_BUILD = root / "web" / "bin" / "jasm.wasm"
SCREEN = 64
HOST_WITH_EVERYTHING = "31"
HOST_WITH_NOTHING = "0"
CAMERA_LEFT, CAMERA_TOP, CAMERA_RIGHT, CAMERA_BOTTOM = 8, 4, 23, 15
CAMERA_RED = 200


class Results:
    def __init__(self):
        self.passed, self.failed, self.is_complete = 0, [], True

    def add(self, name, log, exit_code, errors=""):
        self.passed += sum(line.startswith("ok ") for line in log)
        self.failed += [f"{name}: {line}" for line in log if is_failure(line)]
        if exit_code or "done" not in log:
            self.is_complete = False
            said = errors or "\n".join(line for line in log if not line.startswith("ok "))
            print(f"{name}:\n{said[-3000:]}")

    def finish(self):
        for line in self.failed:
            print(line)
        if self.failed or not self.is_complete:
            unfinished = "" if self.is_complete else ", and it did not finish"
            sys.exit(f"selftest: {self.passed} passed, {len(self.failed)} failed{unfinished}")


def is_failure(line):
    return line.startswith(("FAIL", "fault")) or "uncaught" in line or "not found" in line


def write_attributes(folder, host_has_everything):
    file = folder / "attrs.jad"
    file.write_text(
        "Checks-Extra: from the jad\n"
        "@microedition.locale: de-DE\n"
        "@checks.own: yes\n"
        f"@checks.host: {'yes' if host_has_everything else 'no'}\n"
    )
    return file


def check_viewfinder(frames):
    picture = frames[-SCREEN * SCREEN * 4 :]

    def pixel(x, y):
        return tuple(picture[(y * SCREEN + x) * 4 :][:4])

    first, last = pixel(CAMERA_LEFT, CAMERA_TOP), pixel(CAMERA_RIGHT, CAMERA_BOTTOM)
    beside = [
        pixel(CAMERA_LEFT - 1, CAMERA_TOP),
        pixel(CAMERA_RIGHT + 1, CAMERA_TOP),
        pixel(CAMERA_LEFT, CAMERA_TOP - 1),
        pixel(CAMERA_LEFT, CAMERA_BOTTOM + 1),
    ]
    is_right = (
        len(picture) == SCREEN * SCREEN * 4
        and first == (0, 0, CAMERA_RED, 255)
        and last == (15, 11, CAMERA_RED, 255)
        and all(red != CAMERA_RED for _blue, _green, red, _alpha in beside)
    )
    return "ok camera.viewfinder" if is_right else f"FAIL camera.viewfinder {first} {last} {beside}"


def play_command_line_build(jasm, jar, folder, host, results):
    has_everything = host == HOST_WITH_EVERYTHING
    frames = folder / "frames.raw"
    options = {
        "--attrs": write_attributes(folder, has_everything),
        "--size": f"{SCREEN}x{SCREEN}",
        "--ms": "6000",
        "--work": "20000",
        "--host": host,
        "--keys": "1500:aside 2500:back",
        "--every": "500",
        "--frames": frames,
    }
    command = [jasm, jar, *(word for option in options.items() for word in option)]
    run = subprocess.run(command, capture_output=True, text=True, timeout=120)
    log = run.stderr.split("\n")
    if has_everything:
        log.append(check_viewfinder(frames.read_bytes()))
    results.add(f"host {host}", log, run.returncode)


def play_browser_build(node, jar, folder, translates_everything, results):
    script = root / "tests" / "emulator" / "class-library.ts"
    command = [node, script, BROWSER_BUILD, jar, write_attributes(folder, False)]
    if translates_everything:
        command.append("all")
    run = subprocess.run(command, capture_output=True, text=True)
    name = "browser build" + (", translated" if translates_everything else "")
    results.add(name, run.stdout.split("\n"), run.returncode, run.stderr)


def check_class_library(folder, jasm, only_browser):
    node = shutil.which("node")
    has_browser_build = BROWSER_BUILD.exists() and node
    if only_browser and not has_browser_build:
        sys.exit("selftest: no web/bin/jasm.wasm (node tools/emulator/release-files.ts), or no Node")
    jar = write_checks_jar(folder)
    results = Results()
    if not only_browser:
        for host in (HOST_WITH_EVERYTHING, HOST_WITH_NOTHING):
            play_command_line_build(jasm, jar, folder, host, results)
    if has_browser_build:
        for translates_everything in (False, True):
            play_browser_build(node, jar, folder, translates_everything, results)
    results.finish()
    print(f"selftest: {results.passed} passed" + ("" if has_browser_build else " (there is no browser build to try)"))


def read_arguments():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("jasm", nargs="?", default=root / ".blood" / "jasm")
    parser.add_argument("--browser", action="store_true")
    parser.add_argument("--keep", type=Path, metavar="DIR")
    for name in GAMES_ALONE:
        parser.add_argument(f"--{name.lower()}", metavar="OUT.jar")
    return parser.parse_args()


def main():
    arguments = read_arguments()
    folder = arguments.keep or Path(tempfile.mkdtemp())
    wanted_jars = [(name, getattr(arguments, name.lower())) for name in GAMES_ALONE]
    try:
        for name, output in wanted_jars:
            if output:
                write_game_jar(name, folder, output)
                print(output)
        if not any(output for _name, output in wanted_jars):
            check_class_library(folder, arguments.jasm, arguments.browser)
    finally:
        if not arguments.keep:
            shutil.rmtree(folder, ignore_errors=True)


main()
