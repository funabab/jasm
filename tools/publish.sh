#!/bin/sh
# Builds the site for its address and puts it on GitHub Pages: web/dist becomes the branch gh-pages,
# always as one commit, so old builds do not pile up. The emulator is built here (tools/wasm.sh),
# since it needs Blood. Whoever runs this puts the site online.
#
# usage: sh tools/publish.sh [REMOTE]      origin by default; SITE_URL is the address it is built for
#
# Once, in the repository's settings under Pages: deploy from the branch gh-pages, folder / (root).
set -e
cd "$(dirname "$0")/.."
export SITE_URL="${SITE_URL:-https://funabab.github.io/jasm}" ASTRO_TELEMETRY_DISABLED=1
to="$(git remote get-url "${1:-origin}" 2>/dev/null || echo "$1")"
[ -f web/bin/jasm.wasm ] || { echo "error: no web/bin/jasm.wasm; run sh tools/wasm.sh first" >&2; exit 1; }
npm --prefix web run build
# GitHub would leave out _astro/ without this file. _headers is for other hosts.
touch web/dist/.nojekyll
export GIT_DIR="$(mktemp -d)" GIT_WORK_TREE="$PWD/web/dist"
git init -q -b gh-pages
git add -Af . && git rm -q --cached _headers
git -c user.name=JASM -c user.email=publish@localhost -c commit.gpgsign=false commit -q -m "The site, built for $SITE_URL"
git push -q --force "$to" gh-pages
echo "sent to gh-pages; it will be at $SITE_URL/"
