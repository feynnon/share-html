#!/bin/bash
# Installs the last commit with Homebrew from a tap of its own, checks it, and removes it again.
#   packaging/try-brew.sh          next to a `tapey` you use: the test one is not linked
#   packaging/try-brew.sh --link   as a new user gets it (for a fresh machine; the workflow does this)
set -euo pipefail
cd "$(dirname "$0")/.."; TAP=tapey-try/tap; F=$TAP/tapey; T=$(mktemp -d); BEFORE=$(command -v tapey || true)
export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_INSTALL_CLEANUP=1 HOMEBREW_NO_INSTALL_UPGRADE=1 HOMEBREW_NO_INSTALLED_DEPENDENTS_CHECK=1 HOMEBREW_NO_ENV_HINTS=1
if brew list --formula tapey >/dev/null 2>&1; then echo "tapey is already installed with Homebrew; not touching it"; exit 1; fi
DEV=$(git -C "$(brew --repository)" config --get homebrew.devcmdrun || true)  # brew tap-new switches developer mode on
clean() { brew uninstall --formula "$F" >/dev/null 2>&1 || true; brew untrust "$TAP" >/dev/null 2>&1 || true; brew untap "$TAP" >/dev/null 2>&1 || true; rm -rf "$T"; hash -r; [ "$DEV" = true ] || brew developer off
  [ "$(command -v tapey || true)" = "$BEFORE" ] || { echo "FAIL: tapey was $BEFORE and is now $(command -v tapey)"; exit 1; }; echo "removed; tapey is: ${BEFORE:-not installed}"; }
trap clean EXIT
packaging/build.sh "$T" >/dev/null
brew tap-new --no-git "$TAP" >/dev/null; brew trust "$TAP" >/dev/null 2>&1 || true
cp "$T/tapey.rb" "$(brew --repository "$TAP")/Formula/"
brew style "$F"; brew audit --strict --formula "$F"
[ "${1:-}" = --link ] || sed -i.bak '/^  license/a\
  keg_only "it is only being tested"
' "$(brew --repository "$TAP")/Formula/tapey.rb"; rm -f "$(brew --repository "$TAP")/Formula/tapey.rb.bak"
time brew install --formula "$F"
brew test "$F"
du -sh "$(brew --cellar)/tapey"; head -1 "$(brew --prefix tapey)/libexec/tapey"
if [ "${1:-}" = --link ]; then
  hash -r; [ "$(command -v tapey)" = "$(brew --prefix)/bin/tapey" ]; tapey --version
  if [ -d node_modules ]; then SHARE_BIN=$(command -v tapey) python3 test-cloud.py; fi  # the whole way, with the installed command
fi
