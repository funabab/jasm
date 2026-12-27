# Makes web/catalog/archive.json, the list of games, and checks it and the site built with it.
# Nothing of a game stays in the repository.
#
#   sh tools/library/build.sh WORK [-j JOBS] [-t SECONDS] [-f STEP] [-u STEP]
#
# WORK is an empty folder with 40 GB of room, or one an earlier run worked in: every step goes on
# where it stopped, and does nothing twice. `-t` ends the playing after that many seconds, `-f` begins
# with a step and `-u` ends after one. After a change in the Archive the same command does what is
# new: it fetches the packs that changed and plays the games in them that it does not know.
# WORK/zips may be deleted after `ingest`. Needs web/bin/jasm.wasm, blood, Python, Node 24, and for
# `cards` Chrome and Pillow, and for `site` Chrome and a JDK.
#
# The list
#   get       downloads the collections and checks them
#   ingest    reads every JAR in them once: names, makers, checksums of what is inside
#   group     puts the files of one game together, whatever they are called
#   pick      the files of each game worth trying, best first, and the language they are in
#   tongues   what they are written in; more files where English or another language is missing
#   jads      what the descriptors beside them say that a game needs
#   play      asks each for its screen (web/src/emulator/discovery/screen-size.ts), plays it by a script, finds the moment for its picture
#   speak     which of its languages a file can be had in: by the phone's, by asking, or not at all
#   turn      which are drawn sideways, for a phone held so: finds those to look at (macOS)
#   write     joins the last doubles (doubles.py), then one entry for a game, by the best file that
#             plays, its editions in other languages, and the checksums of the packs
#   cards     draws each game's picture for shared links into web/pictures, from the moment `play` found
# The checks
#   check     that the list is whole and has no game twice, that the landing page's games are in it,
#             and that a sample out of every pack comes from the Archive as the list says; what is new and gone
#   watch     that the packs are still the ones that were read
#   site      builds the site, pages and search included, and uses it in Chrome as a visitor would
#
# What a person decided is in three files the steps read: looked.json has the names, makers and
# screens of the first 1,357 games, doubles.txt says which names are one game, and ../known.json has
# what no script can tell about a file. compare.py helps to decide on two names. No step reads the
# list it makes, so the same packs and the same decisions make the same list.
set -e
[ -n "$1" ] || { sed -n '1,/^set -e/p' "$0" | sed 's/^# \{0,1\}//;$d'; exit 2; }
mkdir -p "$1"; W=$(cd "$1" && pwd); H=$(cd "$(dirname "$0")" && pwd); R=$(cd "$H/../.." && pwd); shift
JOBS=4; TIME=; FROM=get; UNTIL=site
while getopts j:t:f:u: o; do case $o in j) JOBS=$OPTARG;; t) TIME=$OPTARG;; f) FROM=$OPTARG;; u) UNTIL=$OPTARG;; *) exit 2;; esac; done
STEPS="get ingest group pick tongues jads play speak turn write cards check watch site"
for s in "$FROM" "$UNTIL"; do case " $STEPS " in *" $s "*) ;; *) echo "No step $s. There are: $STEPS"; exit 2;; esac; done

site() {
  cd "$R"; mkdir -p .blood
  [ .blood/screens.jar -nt tests/games/Screens.java ] || python3 tests/emulator/class_library.py --screens .blood/screens.jar
  [ .blood/letters.jar -nt tests/games/Letters.java ] || python3 tests/emulator/class_library.py --letters .blood/letters.jar
  ASTRO_TELEMETRY_DISABLED=1 npm --prefix web run build
  node tools/website/serve.ts 8129 > "$W/serve.log" 2>&1 & server=$!; trap 'kill $server' EXIT; sleep 1
  node tests/emulator/text-entry.ts .blood/letters.jar
  node tests/browser/run.ts http://localhost:8129
  node tests/browser/download-cache.ts http://localhost:8129
}
on=
for s in $STEPS; do
  [ "$s" = "$FROM" ] && on=1
  [ -n "$on" ] || continue
  echo "== $s, $(date +%H:%M:%S)"
  case $s in
    play) [ -x "$W/jasm" ] || (cd "$R" && blood build jasm.cli.main -o "$W/jasm"); python3 "$H/play.py" "$W" "$JOBS" $TIME;;
    speak) python3 "$H/speak.py" "$W" "$JOBS" $TIME;;
    turn) if [ "$(uname)" = Darwin ]; then python3 "$H/turn.py" "$W" "$JOBS" $TIME; else echo 'Only on macOS, which reads text in pictures.'; fi;;
    write) cp "$R/web/catalog/archive.json" "$W/before.json"; python3 "$H/write.py" "$W";;
    cards) python3 "$H/cards.py" "$W" "$JOBS" $TIME;;
    check) if [ -f "$W/before.json" ]; then node "$H/check.ts" --sample 60 --before "$W/before.json"; else node "$H/check.ts" --sample 60; fi;;
    watch) node "$R/tools/library/watch-packs.ts" --report "$W/changed.md";;
    site) site;;
    *) python3 -I "$H/$s.py" "$W";;
  esac
  [ "$s" = "$UNTIL" ] && exit 0
done
