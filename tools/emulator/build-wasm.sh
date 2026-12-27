#!/bin/sh
# Builds the emulator for the browser into web/bin/jasm.wasm. Needs wasm-ld: brew install lld@21
#
# usage: sh tools/emulator/build-wasm.sh [z|s|2|3]      the optimisation level blood builds at, z by default
#
# If Binaryen's wasm-opt is installed (brew install binaryen, or npm i -g binaryen, or point
# WASM_OPT at it) the module goes through it afterwards, which takes about an eighth off. It runs
# at -Oz: on a quiet machine -O2, -Os and -Oz play the test games equally fast (within 3%), so
# the smallest wins. WASM_OPT_LEVEL picks another level, WASM_OPT=none skips the step. Either way the module behaves the same (node tools/same.mjs).
set -e
cd "$(dirname "$0")/../.."
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld@21/bin/wasm-ld}"
blood build jasm.abi.root --cdylib --target wasm32-unknown-unknown --opt="${1:-z}" -o web/bin/jasm.wasm
OPT="${WASM_OPT:-$(command -v wasm-opt || true)}"
if [ -n "$OPT" ] && [ "$OPT" != none ]; then
  # Only what the build itself uses; nothing a browser from 2023 on lacks.
  # Left alone it merges the thousand built-in methods into one function of 150 KB, which a phone
  # takes seconds to compile well; the limit keeps functions below 16 KB and the module is no larger.
  "$OPT" "${WASM_OPT_LEVEL:--Oz}" --one-caller-inline-max-function-size=300 --enable-bulk-memory --enable-bulk-memory-opt --enable-call-indirect-overlong \
    --enable-multivalue --enable-mutable-globals --enable-nontrapping-float-to-int --enable-reference-types \
    --enable-sign-ext --enable-simd web/bin/jasm.wasm -o web/bin/jasm.wasm
else
  echo "wasm-opt not found: the module is about a tenth larger than it could be"
fi
ls -l web/bin/jasm.wasm
# The module stays below a megabyte. If this trips, python3 tools/emulator/wasm_functions.py on a build with
# --symbols shows what grew; core/plain.blood is there because parts of std are large.
if [ -n "$OPT" ] && [ "$OPT" != none ] && [ "${1:-z}" = z ] && [ "$(wc -c < web/bin/jasm.wasm)" -ge 1000000 ]; then
  echo "error: the module is a megabyte or more" >&2
  exit 1
fi
# What it was built from, so that the site is never built with an emulator that does not fit it.
if command -v node > /dev/null; then node tools/emulator/release-files.ts built; fi
