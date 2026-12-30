#!/bin/bash
# Releases what is on main:  packaging/release.sh 1.1.0 [--dry-run]
# Works in copies of its own, so it doesn't matter what your checkout looks like.
#   1. version in package.json, "Next" in CHANGELOG.md gets number and date, commit and tag
#   2. GitHub release with the package
#   3. formula and a line in the README of the Homebrew tap
#   4. npm: the tag starts .github/workflows/npm.yml; this waits until the version is there
# --dry-run does all of it except the pushes and the release, and shows the result.
set -euo pipefail
VERSION=${1:?which version? e.g. packaging/release.sh 1.1.0}; DRY=${2:-}
NAME=tapey; REPO=${RELEASE_REPO:-feynnon/tapey}; TAP=feynnon/homebrew-tap; BRANCH=${RELEASE_BRANCH:-main}
[[ $VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "not a version: $VERSION"; exit 1; }
[ -z "$DRY" ] || [ "$DRY" = --dry-run ] || { echo "unknown: $DRY"; exit 1; }
[ "$BRANCH $REPO" = "main feynnon/tapey" ] || [ -n "$DRY" ] || { echo "only main of feynnon/tapey is released"; exit 1; }
cd "$(dirname "$0")/.."; MAIL=$(git config user.email); WHO=$(git config user.name)
[[ $MAIL == *@users.noreply.github.com ]] || { echo "set the noreply address first: git config user.email …"; exit 1; }
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
clone() { git clone -q "https://github.com/$1.git" "$T/$2" ${3:+--branch "$3"}; git -C "$T/$2" config user.email "$MAIL"; git -C "$T/$2" config user.name "$WHO"; }
push() { if [ -n "$DRY" ]; then echo "(dry run) would push: $*"; else git -C "$1" push -q "${@:2}"; fi; }

clone $REPO src "$BRANCH"; cd "$T/src"
! git rev-parse -q --verify "v$VERSION" >/dev/null || { echo "v$VERSION exists already"; exit 1; }
grep -q '^## Next$' CHANGELOG.md || { echo 'CHANGELOG.md has no "## Next"'; exit 1; }
if [ -z "$DRY" ]; then
  STATE=$(gh api "repos/$REPO/commits/$(git rev-parse HEAD)/check-runs" -q '[.check_runs[]|.conclusion]|if length==0 then "none" elif all(.=="success") then "success" else "not green" end')
  [ "$STATE" = success ] || { echo "the checks of main are: $STATE"; exit 1; }
fi
python3 - "$VERSION" <<'P'
import re, sys, time
v = sys.argv[1]
for f, most in ("package.json", 1), ("package-lock.json", 2):
    t = open(f).read()
    open(f, "w").write(re.sub(r'("version": ")[^"]+"', rf'\g<1>{v}"', t, count=most))
t = open("CHANGELOG.md").read()
notes = re.search(r"^## Next\n(.*?)(?=^## |\Z)", t, re.S | re.M).group(1).strip()
open("CHANGELOG.md", "w").write(t.replace("## Next\n", f"## {v} ({time.strftime('%Y-%m-%d')})\n", 1))
open("../notes.md", "w").write(notes + "\n")
P
[ -s ../notes.md ]
git commit -qam "Release $VERSION"; git tag "v$VERSION"; git show --stat --format='%an <%ae>%n%s' HEAD
packaging/build.sh "$T/out" "https://github.com/$REPO/releases/download/v$VERSION" >/dev/null
[ "$(tar -xOzf "$T/out/$NAME-$VERSION.tar.gz" "$NAME-$VERSION/package.json" | python3 -c 'import json,sys; print(json.load(sys.stdin)["version"])')" = "$VERSION" ]
push "$T/src" origin "HEAD:$BRANCH" "v$VERSION"
if [ -n "$DRY" ]; then echo "(dry run) would create the release v$VERSION with:"; cat ../notes.md; tar -tzf "$T/out/$NAME-$VERSION.tar.gz"
else gh release create "v$VERSION" "$T/out/$NAME-$VERSION.tar.gz" --repo $REPO --title "$NAME $VERSION" --notes-file ../notes.md; fi

clone $TAP tap; cd "$T/tap"; mkdir -p Formula; cp "$T/out/$NAME.rb" Formula/
python3 - <<'P'
import re
name, line = "tapey", "| [tapey](https://github.com/feynnon/tapey) | Put a local HTML page online: private by default, with comments your coding agent can read |"
t = open("README.md").read()
if name not in t:
    t = t.rstrip("\n") + "\n" + line + "\n"
    t = re.sub(r"(brew install feynnon/tap/\w+ .*\n)(```)", rf"\1brew install feynnon/tap/{name}   # a local HTML page, online\n\2", t, count=1)
    open("README.md", "w").write(t)
P
git add -A; git commit -qm "$NAME $VERSION"; git show --format=%s HEAD; push "$T/tap" origin HEAD
[ -z "$DRY" ] || exit 0
for _ in $(seq 40); do curl -sf -o /dev/null "https://registry.npmjs.org/@feynnon%2f$NAME/$VERSION" && ON_NPM=1 && break; sleep 15; done  # npm took minutes to show the first one
echo "Released. Look at it as a new user: brew update && brew info feynnon/tap/$NAME"
[ -n "${ON_NPM:-}" ] || { echo "But $NAME $VERSION is not on npm yet: gh run list --repo $REPO --workflow npm.yml"; exit 1; }
