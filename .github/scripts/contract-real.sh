#!/usr/bin/env bash
# The data source contract against real servers (server/src/datasources/contract), for the job
# `datasources` of ci.yml and tools/local-ci/linux.sh. The servers' addresses come from
# KALZIT_TEST_*_URL.
#
# A test that returns early still counts as passed for cargo. So every case prints a line once it is
# through, and those lines have to be exactly the ones real-cases.txt names: a missing server, a case
# that ended early and a filter that found nothing all fail here.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

expected=server/src/datasources/contract/real-cases.txt
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

cargo test --locked --lib -- --ignored --show-output datasources::contract::real:: 2>&1 | tee "$log"
status=${PIPESTATUS[0]}

ran="$(sed -n 's/^contract: \(.*\) ran$/\1/p' "$log" | sort)"
if ! diff <(sort "$expected") <(printf '%s\n' "$ran"); then
  echo "The cases that ran (>) are not the ones $expected names (<)." >&2
  exit 1
fi
echo "$(wc -l < "$expected") contract cases ran against real servers."
exit "$status"
