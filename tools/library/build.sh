# Makes web/catalog/archive.json, the list of games. Nothing of a game stays in the repository.
#
#   sh tools/library/build.sh WORK [JOBS] [SECONDS]
#
# WORK is an empty folder with 40 GB of room, or one an earlier run worked in: every step goes on
# where it stopped, and `play.py` stops by itself after SECONDS. Needs web/bin/jasm.wasm.
#
#   get.py      downloads the collections and checks them
#   ingest.py   reads every JAR in them once: names, makers, checksums of what is inside
#   group.py    puts the files of one game together, whatever they are called
#   pick.py     the files of each game worth trying, best first, and the language they are in
#   jads.py     what the descriptors beside them say that a game needs
#   play.py     asks each for its screen (web/js/size.js), plays it by a script, finds the moment for its picture
#   write.py    joins the last doubles (doubles.py, doubles.txt), then one entry for a game, by the best file that plays, and the checksums of the packs
set -e
W=$(cd "$1" && pwd); H=$(cd "$(dirname "$0")" && pwd)
[ -x "$W/jasm" ] || (cd "$H/../.." && blood build jasm.cli.main -o "$W/jasm")
for s in get ingest group pick jads; do python3 -I "$H/$s.py" "$W"; done
python3 "$H/play.py" "$W" "${2:-4}" ${3:+"$3"}
python3 "$H/write.py" "$W"
