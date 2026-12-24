#!/bin/bash
# pack.sh OUT.ipynb : colab.ipynb with everything it needs inside. Run tools/wasm.sh first.
set -e
here=$(cd "$(dirname "$0")" && pwd); root=$here/../..; out=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; mkdir "$t/u"
cp "$here"/*.py "$here/play.mjs" "$root/web/bin/jasm.wasm" "$root/tools/keys.txt" "$root/web/catalog/archive.json" "$t/u"; sed "s/jit.js/jit.mjs/" "$root/web/js/core.js" > "$t/u/core.mjs"; cp "$root/web/js/jit.js" "$t/u/jit.mjs"
(cd "$t/u"; zip -qr ../u.zip .)
python3 - "$here/colab.ipynb" "$t/u.zip" "$out" <<'PY'
import sys, json, base64, textwrap
d = json.load(open(sys.argv[1])); b = base64.b64encode(open(sys.argv[2], 'rb').read()).decode()
lines = '\n'.join(b[i:i + 2000] for i in range(0, len(b), 2000))
for c in d['cells']:
    if c['source'] == 'BUNDLE': c['source'] = '#@title The scripts, the player and the list of games\nimport base64\nopen("/content/upscaler.zip", "wb").write(base64.b64decode("""\n' + lines + '\n"""))'
json.dump(d, open(sys.argv[3], 'w'))
PY
ls -la "$out"
