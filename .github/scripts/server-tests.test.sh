#!/usr/bin/env bash
# Tests server-tests.sh: no server test may stand in no part or in two. Checks the lists against
# the test files of the workspace, against the local CI's list, and the parts ci.yml starts.
#   server-tests.test.sh [ROOT]   ROOT: the checkout to check (default: this one)
set -euo pipefail

root=${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}
script="$root/.github/scripts/server-tests.sh"
failures=0
fail() {
  echo "FAIL: $*"
  failures=$((failures + 1))
}

# The integration tests as Cargo finds them: tests/<name>.rs and tests/<name>/main.rs of every
# member of the workspace.
members=$(sed -n 's/^members = \[\(.*\)\].*/\1/p' "$root/Cargo.toml" | tr -d '" ' | tr ',' '\n')
[ -n "$members" ] || fail "Cargo.toml names no members on one line"
files=$(
  for member in $members; do
    for path in "$root/$member"/tests/*.rs "$root/$member"/tests/*/main.rs; do
      [ -e "$path" ] || continue
      name=${path#"$root/$member/tests/"}
      name=${name%/main.rs}
      echo "${name%.rs}"
    done
    # A test named in the manifest could live anywhere: the search above would miss it.
    if grep -q -e '^\[\[test\]\]' -e '^autotests' "$root/$member/Cargo.toml"; then
      echo "FAIL: $member/Cargo.toml sets its tests by hand; server-tests.test.sh does not read them" >&2
      echo "unreadable:$member"
    fi
  done
)
listed=$("$script" --lists | cut -d' ' -f2)

for name in $(sort <<< "$files" | uniq -d); do
  fail "two crates have an integration test called $name: --test $name would run both"
done
for name in $(sort <<< "$listed" | uniq -d); do
  fail "the integration test $name stands twice in the lists of server-tests.sh"
done
for name in $(comm -23 <(sort -u <<< "$files") <(sort -u <<< "$listed")); do
  fail "the integration test $name stands in no list of server-tests.sh: add it to gate_tests or full_only_tests"
done
for name in $(comm -13 <(sort -u <<< "$files") <(sort -u <<< "$listed")); do
  fail "server-tests.sh lists $name, but there is no such test file"
done

# The local CI runs the same gate.
gate=$("$script" --lists | sed -n 's/^gate //p' | sort)
local_gate=$(tr '\n' ' ' < "$root/tools/local-ci/common.sh" | sed 's/.*GATE_RUST_TESTS=(\([^)]*\)).*/\1/' \
  | tr -s ' ' '\n' | sed '/^$/d' | sort)
if [ "$gate" != "$local_gate" ]; then
  fail "gate_tests and GATE_RUST_TESTS (tools/local-ci/common.sh) differ:"
  diff <(echo "$gate") <(echo "$local_gate") || true
fi

# The two parts of the gate together are the whole gate, with nothing twice.
targets() { "$script" --print "$@" | sed 's/^+ //' | grep -oE -e '--(lib|bins|examples|doc)|--test [^ ]+' | sort; }
whole=$( (printf '%s\n' --lib --bins; sed 's/^/--test /' <<< "$gate") | sort)
if [ "$(targets gate all)" != "$whole" ] || [ "$( (targets gate unit; targets gate suites) | sort)" != "$whole" ]; then
  fail "the commands of the gate do not run the unit tests and every test of gate_tests once"
fi
# The full suite without a list: every kind of target `cargo test` runs, each in one part.
if [ "$( (targets full unit; targets full suites) | sort | tr '\n' ' ')" != "--bins --doc --examples --lib --test * " ]; then
  fail "the parts unit and suites of the full suite do not hold every kind of test once"
fi

# ci.yml starts, per system, either `all` or `unit` and `suites`, each once, and fmt and clippy
# in one of them.
entries=$(sed -n '/^  server:$/,/^  [a-z-]*:$/p' "$root/.github/workflows/ci.yml" | grep -E '^ *- \{ os: ' || true)
started=$(sed -n 's/^ *- { os: \([a-z-]*\), part: \([a-z]*\),.*/\1 \2/p' <<< "$entries" | sort)
for os in ubuntu-latest windows-latest; do
  parts=$(sed -n "s/^$os //p" <<< "$started" | tr '\n' ' ')
  case "$parts" in
    "all " | "suites unit ") ;;
    *) fail "the job server of ci.yml starts the parts '$parts' on $os" ;;
  esac
  [ "$(grep -c "os: $os, .*lint: true" <<< "$entries")" = 1 ] || fail "fmt and clippy do not run exactly once on $os"
done

if [ "$failures" -gt 0 ]; then
  echo "$failures checks of the server's test parts failed"
  exit 1
fi
echo "Server test parts: $(wc -l <<< "$files" | tr -d ' ') integration tests, each in one list."
