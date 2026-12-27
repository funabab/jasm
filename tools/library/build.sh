#!/bin/sh
set -e

usage() {
  cat << 'USAGE'
usage: sh tools/library/build.sh WORK [-j JOBS] [-t SECONDS] [-f STEP] [-u STEP]

Makes web/catalog/archive.json, the list of games, and checks it and the site built with it.
WORK is an empty folder with 40 GB of room, or one that an earlier run worked in: every step goes on where it stopped.

  -j JOBS      how many games are played at a time, 4 if not said
  -t SECONDS   begins no game after that time, in each step that plays
  -f STEP      begins with this step
  -u STEP      ends after this step

  download     downloads the collections and checks them
  ingest       reads every JAR in them once; WORK/zips is not needed after it
  group        puts the files of one game together, whatever they are called
  pick         chooses the files of each game that are worth trying
  languages    finds what the files are written in, and more files for missing languages
  descriptors  reads what the descriptors beside the files say that a game needs
  play         tries the files of every game until one plays, and finds its picture (hours)
  selectable   finds which of its languages a visitor can have a file in (hours)
  orientation  finds the games that are drawn sideways, for a person to look at (hours, macOS)
  write        writes the list
  pictures     draws the pictures for shared links into web/pictures (hours)
  check        checks the list, and fetches a few files from the Internet Archive
  watch        checks that the packs are still the ones that were read
  site         builds the site and uses it in Chrome as a visitor would

Needs web/bin/jasm.wasm, blood, Python and Node; for pictures also Chrome, NumPy and Pillow; for site Chrome and a JDK.
USAGE
}

[ -n "$1" ] && [ "$1" != --help ] || { usage; exit 2; }
mkdir -p "$1"
work=$(cd "$1" && pwd)
library=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$library/../.." && pwd)
shift

jobs=4
seconds=
first=download
last=site
while getopts j:t:f:u: option; do
  case $option in
    j) jobs=$OPTARG ;;
    t) seconds=$OPTARG ;;
    f) first=$OPTARG ;;
    u) last=$OPTARG ;;
    *) usage; exit 2 ;;
  esac
done

steps="download ingest group pick languages descriptors play selectable orientation write pictures check watch site"
for step in "$first" "$last"; do
  case " $steps " in
    *" $step "*) ;;
    *) echo "There is no step $step. There are: $steps"; exit 2 ;;
  esac
done

run() {
  script=$1
  shift
  python3 "$library/$script.py" "$work" "$@"
}

build_player() {
  [ -x "$work/jasm" ] || (cd "$root" && blood build jasm.cli.main -o "$work/jasm")
}

check_list() {
  if [ -f "$work/before.json" ]; then
    node "$library/check.ts" --sample 60 --before "$work/before.json"
  else
    node "$library/check.ts" --sample 60
  fi
}

make_test_game() {
  [ ".blood/$1.jar" -nt "tests/games/$2.java" ] || python3 tests/emulator/class_library.py "--$1" ".blood/$1.jar"
}

use_site() {
  cd "$root"
  mkdir -p .blood
  make_test_game screens Screens
  make_test_game letters Letters
  ASTRO_TELEMETRY_DISABLED=1 npm --prefix web run build
  node tools/website/serve.ts 8129 > "$work/serve.log" 2>&1 &
  server=$!
  trap 'kill $server' EXIT
  sleep 1
  node tests/emulator/text-entry.ts .blood/letters.jar
  node tests/browser/run.ts http://localhost:8129
  node tests/browser/download-cache.ts http://localhost:8129
}

is_due=
for step in $steps; do
  [ "$step" = "$first" ] && is_due=1
  [ -n "$is_due" ] || continue
  echo "== $step, $(date +%H:%M:%S)"
  case $step in
    play) build_player; run play "$jobs" $seconds ;;
    selectable | orientation | pictures) run "$step" "$jobs" $seconds ;;
    write) cp "$root/web/catalog/archive.json" "$work/before.json"; run write ;;
    check) check_list ;;
    watch) node "$library/watch-packs.ts" --report "$work/changed.md" ;;
    site) use_site ;;
    *) run "$step" ;;
  esac
  [ "$step" = "$last" ] && exit 0
done
