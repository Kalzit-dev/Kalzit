#!/usr/bin/env bash
# The data source contract against real servers (server/src/datasources/contract), for the jobs
# `datasources`, `datasources-sql-kv` and `datasources-more` of ci.yml and
# tools/local-ci/linux.sh. The servers' addresses come from KALZIT_TEST_*_URL.
#
#   contract-real.sh          every server but those of the groups below
#   contract-real.sh sql-kv   Graphite, Redis, Oracle and ClickHouse's native protocol
#   contract-real.sh more     ArangoDB, Couchbase, Gremlin Server and Zabbix
#
# A test that never started its case still counts as passed for cargo. So the suite prints a line when
# a case comes back without a failure, and those lines have to be exactly the ones real-cases.txt
# names for these servers. This catches a case that was left out or never started, a filter that found
# nothing and a server that is missing. It does not see what a case checked: a case that returns from
# its own middle still prints its line. That an adapter brings something to check, the cases assert
# themselves.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.." || exit 1

tests=datasources::contract::real::
list=server/src/datasources/contract/real-cases.txt
sql_kv=(graphite redis oracle clickhouse_native)
more=(arangodb couchbase gremlin gremlin_login zabbix)

# The lines of the list for the servers named.
of() { grep -E "^($(IFS='|'; echo "$*")) " "$list" | sort; }

filters=()
case "${1-}" in
  "")
    filters=("$tests")
    for server in "${sql_kv[@]}" "${more[@]}"; do filters+=(--skip "$tests$server::"); done
    expected="$(sort "$list" | comm -23 - <(of "${sql_kv[@]}" "${more[@]}"))"
    ;;
  sql-kv)
    for server in "${sql_kv[@]}"; do filters+=("$tests$server::"); done
    expected="$(of "${sql_kv[@]}")"
    ;;
  more)
    for server in "${more[@]}"; do filters+=("$tests$server::"); done
    expected="$(of "${more[@]}")"
    ;;
  *)
    echo "usage: contract-real.sh [sql-kv|more]" >&2
    exit 2
    ;;
esac
if [ -z "$expected" ]; then
  echo "$list names no case for these servers." >&2
  exit 1
fi

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

cargo test --locked --lib -- --ignored --show-output "${filters[@]}" 2>&1 | tee "$log"
status=${PIPESTATUS[0]}

ran="$(sed -n 's/^contract: \(.*\) ran$/\1/p' "$log" | sort)"
if ! diff <(printf '%s\n' "$expected") <(printf '%s\n' "$ran"); then
  echo "The cases that ran (>) are not the ones $list names (<)." >&2
  exit 1
fi
echo "$(wc -l <<< "$expected") contract cases ran against real servers."
exit "$status"
