#!/bin/bash
# Installs the last commit with Homebrew from a tap of its own, checks it, and removes it again.
#   packaging/try-brew.sh          next to a `share` you use: the test one is not linked
#   packaging/try-brew.sh --link   as a new user gets it (for a fresh machine; the workflow does this)
set -euo pipefail
cd "$(dirname "$0")/.."; TAP=share-html-try/tap; F=$TAP/share-html; T=$(mktemp -d); BEFORE=$(command -v share || true)
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_INSTALL_UPGRADE=1 HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK=1 HOMEBREW_NO_ENV_HINTS=1
if brew list --formula share-html >/dev/null 2>&1; then echo "share-html is already installed with Homebrew; not touching it"; exit 1; fi
DEV=$(git -C "$(brew --repository)" config --get homebrew.devcmdrun || true)  # brew tap-new switches developer mode on
clean() { brew uninstall --formula "$F" >/dev/null 2>&1 || true; brew untrust "$TAP" >/dev/null 2>&1 || true; brew untap "$TAP" >/dev/null 2>&1 || true; rm -rf "$T"; hash -r; [ "$DEV" = true ] || brew developer off
  [ "$(command -v share || true)" = "$BEFORE" ] || { echo "FAIL: share was $BEFORE and is now $(command -v share)"; exit 1; }; echo "removed; share is: ${BEFORE:-not installed}"; }
trap clean EXIT
packaging/build.sh "$T" >/dev/null
brew tap-new --no-git "$TAP" >/dev/null; brew trust "$TAP" >/dev/null 2>&1 || true
cp "$T/share-html.rb" "$(brew --repository "$TAP")/Formula/"
brew style "$F"; brew audit --strict --formula "$F"
[ "${1:-}" = --link ] || sed -i.bak '/^  license/a\
  keg_only "it is only being tested"
' "$(brew --repository "$TAP")/Formula/share-html.rb"; rm -f "$(brew --repository "$TAP")/Formula/share-html.rb.bak"
time brew install --formula "$F"
brew test "$F"
du -sh "$(brew --cellar)/share-html"; head -1 "$(brew --prefix share-html)/libexec/bin/share"
if [ "${1:-}" = --link ]; then
  hash -r; [ "$(command -v share)" = "$(brew --prefix)/bin/share" ]; share --version
  if [ -d node_modules ]; then SHARE_BIN=$(command -v share) python3 test-cloud.py; fi  # the whole way, with the installed command
fi
