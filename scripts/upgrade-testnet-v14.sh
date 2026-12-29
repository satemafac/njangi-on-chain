#!/usr/bin/env bash
# Upgrades the live TESTNET contracts from v13 to v14 (one round per period).
# What v14 is and why it is not built from main: move/releases/testnet-v14/README.md
#
#   bash scripts/upgrade-testnet-v14.sh         checks, tests, dry run; signs nothing
#   bash scripts/upgrade-testnet-v14.sh --yes   the same, then asks before publishing
set -euo pipefail

BASE=d1f89fa95368b5da5b3536fdaeb13748eeb7bc32 # what v13 was published from (PR 238)
V13=0x3ba09c3ae74ada5b372d3159e9ddabc93809678a1ce1d40bbebecdd25e3ed84c
CAP=0xc590f7b3ad86a637d2a85100703417b1a918dd02d64ebdc2c8413d0d179a7cb4
DEPLOYER=0xdde1086c98c6023db8e3d8267992e4c9aeba3d0271f6bac85dc2f6daa8301c77
GAS_BUDGET=2500000000 # 2.5 SUI; the simulated upgrade used 1.94

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fail() { echo "STOP: $*" >&2; exit 1; }

case "${1:-}" in ''|--yes) ;; *) fail "unknown option $1 (only --yes)";; esac
command -v sui >/dev/null || fail "the sui CLI is not installed here"
[ "$(sui client active-env)" = testnet ] || fail "the sui CLI is not on testnet. Run: sui client switch --env testnet"
[ "$(sui client active-address)" = "$DEPLOYER" ] || fail "the active address is not the deployer. Run: sui client switch --address $DEPLOYER"
grep -q "published-at = \"$V13\"" "$ROOT/move/Published.toml" || fail "move/Published.toml no longer names v13. Is v14 already out?"

git -C "$ROOT" cat-file -e "$BASE^{commit}" 2>/dev/null || git -C "$ROOT" fetch --quiet origin "$BASE"
WORK="$(mktemp -d)"
git -C "$ROOT" archive "$BASE" move | tar -x -C "$WORK"
(cd "$WORK" && git init --quiet . && git apply "$ROOT/move/releases/testnet-v14/pacing.patch")
cp "$ROOT/move/Published.toml" "$WORK/move/Published.toml"
cd "$WORK/move"
echo "Building v14 in $WORK/move"

sui move test --build-env testnet </dev/null >"$WORK/test.log" 2>&1 || { tail -40 "$WORK/test.log"; fail "Move tests failed"; }
grep "Test result" "$WORK/test.log"

echo "Dry run (signs nothing):"
sui client upgrade --upgrade-capability "$CAP" --gas-budget "$GAS_BUDGET" --dry-run >"$WORK/dry-run.log" 2>&1 || { tail -40 "$WORK/dry-run.log"; fail "the dry run failed"; }
grep -qiE "status: *success|execution status: success" "$WORK/dry-run.log" || { tail -40 "$WORK/dry-run.log"; fail "the dry run did not report success"; }
echo "The dry run succeeded."

if [ "${1:-}" != --yes ]; then
  echo "Nothing was published. Run again with --yes to publish."
  exit 0
fi

read -r -p "Publish v14 to Sui TESTNET now? Type publish to go ahead: " answer
[ "$answer" = publish ] || fail "nothing was published"
sui client upgrade --upgrade-capability "$CAP" --gas-budget "$GAS_BUDGET" | tee "$WORK/publish.log"

NEW="$(sed -n '/\[published.testnet\]/,/^\[/s/^published-at = "\(0x[0-9a-f]*\)"/\1/p' Published.toml)"
[ -n "$NEW" ] && [ "$NEW" != "$V13" ] || fail "no new package id was recorded. Read $WORK/publish.log before trying again."
cp Published.toml "$ROOT/move/Published.toml"
echo
echo "Published. The new Testnet package id is:"
echo "  $NEW"
echo "Do not change Vercel yet: the pull request that approves this id has to merge first."
