#!/usr/bin/env python3
import argparse
import json

EMULATORS = {
    "jasm": "Jasm",
    "j2meweb": "j2me-web",
    "freej2me": "freej2me-web",
    "plus": "FreeJ2ME-Plus",
    "wie": "wie",
    "loader": "J2ME-Loader",
}
TESTS = [
    "ints",
    "arrays",
    "calls",
    "objects",
    "longs",
    "floats",
    "strings",
    "fill",
    "sprites",
    "turned",
    "pixels",
    "text",
    "scene",
]
VISIT_ROWS = [
    ("Page ready, s", "ready", 1000, 1),
    ("JAR chosen to first picture, s", "start", 1000, 1),
    ("Downloaded, MB", "total", 1e6, 1),
    ("Memory, MB", "memory", 1, 0),
]
REPLY_ROWS = [
    ("Processor, % of one core", "load", 0.01, 0),
    ("Key to picture, ms", "key", 1, 0),
    ("Longest gap between pictures, ms", "longest", 1, 0),
    ("Memory, MB", "memory", 1, 0),
]


def best_rate(rounds, emulator, test):
    tests = [measured.get(emulator, {}).get("tests", {}).get(test) for measured in rounds]
    rates = [result["rate"] for result in tests if result and result["ok"] == "ok"]
    return round(max(rates)) if rates else None


def in_unit(value, unit, places):
    if value is None:
        return None
    return round(value / unit, places) if places else round(value / unit)


def row_with_best_in_bold(name, values, choose_best):
    known = [value for value in values if value is not None]
    best = choose_best(known) if known else None
    cells = ["–" if value is None else f"**{value:,}**" if value == best else f"{value:,}" for value in values]
    return [name, *cells]


def print_table(head, rows):
    print("| " + " | ".join(head) + " |")
    print("| --- |" + " ---: |" * (len(head) - 1))
    for row in rows:
        print("| " + " | ".join(row) + " |")


def main():
    parser = argparse.ArgumentParser(description="Prints the tables of docs/benchmarks.md.")
    parser.add_argument("kind", choices=["bench", "visit", "reply"], help="made by bench.ts, measure.ts or reply.ts")
    parser.add_argument("files", nargs="+", metavar="FILE.json", help="bench takes the best of several rounds")
    options = parser.parse_args()
    if options.kind != "bench" and len(options.files) > 1:
        parser.error(f"{options.kind} takes one file")
    measured = []
    for name in options.files:
        with open(name) as file:
            measured.append(json.load(file))
    emulators = [emulator for emulator in EMULATORS if any(emulator in results for results in measured)]
    if options.kind == "bench":
        rows = [
            row_with_best_in_bold(test, [best_rate(measured, emulator, test) for emulator in emulators], max)
            for test in TESTS
        ]
    else:
        [results] = measured
        by_emulator = [
            results[emulator]["middle"] if options.kind == "visit" else results[emulator] for emulator in emulators
        ]
        rows = [
            row_with_best_in_bold(name, [in_unit(values.get(field), unit, places) for values in by_emulator], min)
            for name, field, unit, places in (VISIT_ROWS if options.kind == "visit" else REPLY_ROWS)
        ]
    print_table(["", *(EMULATORS[emulator] for emulator in emulators)], rows)


if __name__ == "__main__":
    main()
