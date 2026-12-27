#!/bin/sh
set -e
cd "$(dirname "$0")/.."
blood build jasm.abi.root --emit=staticlib --release --emit-header .blood/jasm.h -o .blood/libjasm.a
clang -O2 -fobjc-arc -Wno-deprecated-declarations -I.blood native/mac.m native/ports.m .blood/libjasm.a \
  -framework Cocoa -framework AVFoundation -framework AudioToolbox -framework QuartzCore -framework Network -framework CoreMedia -framework CoreVideo -framework ImageIO \
  -sectcreate __TEXT __info_plist native/Info.plist -o .blood/jasm-mac
echo "built .blood/jasm-mac"
