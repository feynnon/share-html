#!/bin/bash
# Packs the last commit and writes the formula for it:  packaging/build.sh <folder> [<address the package will have>]
set -euo pipefail
NAME=share-html
cd "$(dirname "$0")/.."; mkdir -p "$1"; OUT=$(cd "$1" && pwd)
VERSION=$(git show HEAD:package.json | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')
FILE=$NAME-$VERSION.tar.gz
git archive --prefix="$NAME-$VERSION/" HEAD share worker.js ui.js agent-rule.md package.json README.md LICENSE | gzip -n >"$OUT/$FILE"
SHA=$(python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$OUT/$FILE")
sed "s|@URL@|${2:-file://$OUT}/$FILE|; s|@SHA256@|$SHA|" packaging/formula.rb >"$OUT/$NAME.rb"
echo "$OUT/$NAME.rb"
