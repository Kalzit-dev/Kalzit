#!/usr/bin/env bash
# Makes the states of released versions (README.md): downloads each release's Linux program, checks
# it against the checksum GitHub keeps for it, and runs make.mjs with it. Every version runs, also
# after one that failed.
#
#   UPGRADE_POSTGRES=postgres://user:password@host make.sh OUT VERSION...
#
# Needs Linux x64, Node 24, gh, and psql; UPGRADE_POSTGRES names a PostgreSQL server where
# the user may create databases (one per version, dropped afterwards).
set -euo pipefail

out=$1
shift
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=()

for version in "$@"; do
  asset=kalzit-$version-linux-x64
  digest=$(gh api "repos/{owner}/{repo}/releases/tags/v$version" \
    --jq ".assets[] | select(.name == \"$asset\") | .digest")
  gh release download "v$version" --pattern "$asset" --dir "$work"
  echo "${digest#sha256:}  $work/$asset" | sha256sum -c -
  chmod +x "$work/$asset"
  database=upgrade_${version//./_}
  psql "$UPGRADE_POSTGRES/postgres" -qc "DROP DATABASE IF EXISTS $database" -c "CREATE DATABASE $database"
  # The release gets no token: only the download above needs one.
  env -u GH_TOKEN -u GITHUB_TOKEN node --disable-warning=ExperimentalWarning "$here/make.mjs" --binary "$work/$asset" --version "$version" \
    --out "$out" --postgres "$UPGRADE_POSTGRES/$database" || failed+=("$version")
  psql "$UPGRADE_POSTGRES/postgres" -qc "DROP DATABASE IF EXISTS $database WITH (FORCE)"
  rm "$work/$asset"
done

if [ ${#failed[@]} -gt 0 ]; then
  echo "failed: ${failed[*]}" >&2
  exit 1
fi
