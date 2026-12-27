#!/bin/sh
set -e
cd "$(dirname "$0")/../.."
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld@21/bin/wasm-ld}"
blood build jasm.abi.root --cdylib --target wasm32-unknown-unknown --opt="${1:-z}" -o web/bin/jasm.wasm
WASM_OPT_PATH="${WASM_OPT:-$(command -v wasm-opt || true)}"
if [ -n "$WASM_OPT_PATH" ] && [ "$WASM_OPT_PATH" != none ]; then
  "$WASM_OPT_PATH" "${WASM_OPT_LEVEL:--Oz}" --one-caller-inline-max-function-size=300 --enable-bulk-memory --enable-bulk-memory-opt --enable-call-indirect-overlong \
    --enable-multivalue --enable-mutable-globals --enable-nontrapping-float-to-int --enable-reference-types \
    --enable-sign-ext --enable-simd web/bin/jasm.wasm -o web/bin/jasm.wasm
else
  echo "wasm-opt not found: the module is about a tenth larger than it could be"
fi
ls -l web/bin/jasm.wasm
if [ -n "$WASM_OPT_PATH" ] && [ "$WASM_OPT_PATH" != none ] && [ "${1:-z}" = z ] && [ "$(wc -c < web/bin/jasm.wasm)" -ge 1000000 ]; then
  echo "error: the module is a megabyte or more" >&2
  exit 1
fi
if command -v node > /dev/null; then node tools/emulator/release-files.ts built; fi
