#!/bin/bash
# pack.sh FRAMES_DIR OUT.zip : everything colab.ipynb needs, in one file.
set -e
here=$(cd "$(dirname "$0")" && pwd); frames=$(cd "$1" && pwd); out=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT
cp "$here"/{data,train,nets,target,export}.py "$t"; ln -s "$frames" "$t/frames"
cd "$t"; rm -f "$out"; zip -qr "$out" .; ls -la "$out"
