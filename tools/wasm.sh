#!/bin/sh
# Builds the emulator for the browser into web/bin/jasm.wasm. Needs wasm-ld: brew install lld@21
set -e
cd "$(dirname "$0")/.."
export BLOOD_WASM_LD="${BLOOD_WASM_LD:-/opt/homebrew/opt/lld@21/bin/wasm-ld}"
blood build jasm.abi.root --cdylib --target wasm32-unknown-unknown --opt="${1:-z}" -o web/bin/jasm.wasm
ls -l web/bin/jasm.wasm
