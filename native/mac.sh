#!/bin/sh
# Builds the emulator as a static library and the macOS player around it into .blood/jasm-mac.
set -e
cd "$(dirname "$0")/.."
blood build jasm.abi.root --emit=staticlib --release --emit-header .blood/jasm.h -o .blood/libjasm.a
clang -O2 -fobjc-arc -I.blood native/mac.m .blood/libjasm.a -framework Cocoa -framework AVFoundation -framework QuartzCore -o .blood/jasm-mac
echo "built .blood/jasm-mac"
