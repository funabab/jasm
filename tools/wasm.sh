#!/bin/sh
# Builds the emulator for the browser into web/bin/jasm.wasm. Needs wasm-ld: brew install lld@21
#
# usage: sh tools/wasm.sh [z|s|2|3]      the optimisation level blood builds at, z by default
#
# If Binaryen's wasm-opt is installed (brew install binaryen, or npm i -g binaryen, or point
# WASM_OPT at it) the module goes through it afterwards, which takes about a tenth off. It runs
# at -O2: -Oz makes the file 1.5% smaller still but the interpreter loop half as fast again.
# WASM_OPT=none skips the step. Either way the module behaves the same (node tools/same.mjs).
set -e
cd "$(dirname "$0")/.."
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld@21/bin/wasm-ld}"
blood build jasm.abi.root --cdylib --target wasm32-unknown-unknown --opt="${1:-z}" -o web/bin/jasm.wasm
OPT="${WASM_OPT:-$(command -v wasm-opt || true)}"
if [ -n "$OPT" ] && [ "$OPT" != none ]; then
  # Only what the build itself uses; nothing a browser from 2023 on lacks.
  "$OPT" "${WASM_OPT_LEVEL:--O2}" --enable-bulk-memory --enable-bulk-memory-opt --enable-call-indirect-overlong \
    --enable-multivalue --enable-mutable-globals --enable-nontrapping-float-to-int --enable-reference-types \
    --enable-sign-ext --enable-simd web/bin/jasm.wasm -o web/bin/jasm.wasm
else
  echo "wasm-opt not found: the module is about a tenth larger than it could be"
fi
ls -l web/bin/jasm.wasm
