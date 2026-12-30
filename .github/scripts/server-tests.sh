#!/usr/bin/env bash
# The server's tests, in the parts the job `server tests` of ci.yml shares out over its runners:
#
#   server-tests.sh SUITE PART          runs a part
#   server-tests.sh --print SUITE PART  prints the cargo commands instead
#
# SUITE: `gate` (the fast gate before a merge) or `full`. PART: `unit` (the unit tests of every
# crate, and in the full suite the examples and doc tests), `suites` (the integration tests, each
# file under tests/ a program of its own) or `all` (both, for a system without a split).
#
# Every integration test stands in exactly one of the two lists below; the full suite runs all of
# them without a list. server-tests.test.sh holds the lists to the files, to GATE_RUST_TESTS in
# tools/local-ci/common.sh and to the parts ci.yml starts, so a new test cannot get lost.
set -uo pipefail

# The core flows, part of the fast gate.
gate_tests=(access access_matrix alerting alerting_delivery alerting_routing analyses api dashboard_features
  datasource_purge explore_history network_profiles provisioning reports service_accounts
  settings_dashboards sharing shell team_spaces two_factor warehouses)

# In the full suite only. `upgrades` also in a gate whose change touches it (changes.sh).
full_only_tests=(access_backups accounts acme_pebble ai ai_calls ai_chat api_fuzz app_plugins arangodb
  cluster couchbase datasources datasources_sql_kv db_copy explorations gremlin http_proxy ldap
  mail_invitations mongodb one_connection org_trash panel_plugins plugin_catalog plugins round_trips
  saml scim serve server_admin_reach sso tigergraph_real tls two_factor_setup update_rights upgrades
  usage)

if [ "${1:-}" = --lists ]; then
  printf 'gate %s\n' "${gate_tests[@]}"
  printf 'full %s\n' "${full_only_tests[@]}"
  exit 0
fi

print=false
if [ "${1:-}" = --print ]; then
  print=true
  shift
fi
suite=${1:-} part=${2:-}
case "$suite $part" in
  "gate unit" | "gate suites" | "gate all" | "full unit" | "full suites" | "full all") ;;
  *)
    echo "usage: server-tests.sh [--print] gate|full unit|suites|all" >&2
    exit 2
    ;;
esac

# Every command runs, whatever the one before it did, and each goes on after a failing test
# program, so one run shows every failure.
status=0
run() {
  echo "+ cargo test --locked $*"
  [ "$print" = true ] || cargo test --locked "$@" || status=1
}

# The upgrade tests belong to the gate when the change touches them or the stored states; also
# when that cannot be told. KIT_BASE: the commit the change is compared with.
upgrades_changed() {
  local base=${KIT_BASE:-main} areas
  git fetch --no-tags --depth=1 origin "$base" && base=$(git rev-parse FETCH_HEAD) \
    && areas=$(.github/scripts/changes.sh "$base" HEAD) || return 0
  grep -qx upgrades=true <<< "$areas"
}

args=()
if [ "$suite" = gate ]; then
  if [ "$part" != suites ]; then args+=(--lib --bins); fi
  if [ "$part" != unit ]; then
    for name in "${gate_tests[@]}"; do args+=(--test "$name"); done
    if [ "$print" = false ] && upgrades_changed; then args+=(--test upgrades); fi
  fi
  run --no-fail-fast "${args[@]}"
elif [ "$part" = all ]; then
  run --no-fail-fast
elif [ "$part" = suites ]; then
  run --no-fail-fast --test '*'
else
  run --no-fail-fast --lib --bins --examples
  run --no-fail-fast --doc
fi
exit "$status"
