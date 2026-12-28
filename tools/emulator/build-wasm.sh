#!/bin/sh
set -e
cd "$(dirname "$0")/../.."
TOOLS="$(node tools/emulator/build-tools.ts)"
eval "$TOOLS"
export PATH="$BLOOD:$PATH" BLOOD_CC="$WASI_SDK/bin/clang" BLOOD_WASM_LD="$WASI_SDK/bin/wasm-ld"
blood build jasm.abi.root --cdylib --target wasm32-unknown-unknown --opt="${1:-z}" -o web/bin/jasm.wasm
if [ "$WASM_OPT" != none ]; then
  "$BINARYEN/bin/wasm-opt" "${WASM_OPT_LEVEL:--Oz}" --one-caller-inline-max-function-size=300 --enable-bulk-memory --enable-bulk-memory-opt --enable-call-indirect-overlong \
    --enable-multivalue --enable-mutable-globals --enable-nontrapping-float-to-int --enable-reference-types \
    --enable-sign-ext --enable-simd web/bin/jasm.wasm -o web/bin/jasm.wasm
  if [ "${1:-z}" = z ] && [ "$(wc -c < web/bin/jasm.wasm)" -ge 1000000 ]; then
    echo "error: the module is a megabyte or more" >&2
    exit 1
  fi
fi
ls -l web/bin/jasm.wasm
node tools/emulator/release-files.ts built
