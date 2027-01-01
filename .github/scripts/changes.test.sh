#!/usr/bin/env bash
# Tests changes.sh: which flags a set of changed paths turns on, from a path list and from the
# diff between two commits of a scratch repository (deletions and renames).
set -euo pipefail

script="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/changes.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failures=0

flags() {
  # The devgen, devkit, roadmap, sdk, upgrades and site_ui flags have checks of their own (expect_flag), so the columns below stay as they are.
  grep -v -e '^devgen' -e '^devkit' -e '^roadmap' -e '^sdk' -e '^upgrades' -e '^site_ui' | cut -d= -f2 | tr '\n' ' ' | sed 's/ $//'
}

# expect_flag <flag> "<true|false>" path...
expect_flag() {
  local flag=$1 want=$2 got
  shift 2
  got=$( (for p in "$@"; do printf '%s\0' "$p"; done) | "$script" 2> /dev/null | sed -n "s/^$flag=//p")
  check "$flag: $*" "$got" "$want"
}

check() {
  local label=$1 got=$2 want=$3
  if [ "$got" != "$want" ]; then
    echo "FAIL: $label gave '$got', expected '$want'"
    failures=$((failures + 1))
  fi
}

# expect "<want>" path... ; want is "<server> <ui> <e2e> <audit> <workflows> <docs_only> <docker> <installer>"
expect() {
  local want=$1 got
  shift
  got=$( (for p in "$@"; do printf '%s\0' "$p"; done) | "$script" 2> /dev/null | flags)
  check "$*" "$got" "$want"
}

#      server ui e2e audit workflows docs_only docker installer   paths
expect "false false false false false true false false"   docs/ARCHITECTURE.md
expect "false false false false false true false false"   README.md docs/screenshots/start.png
expect "false false false false false true false false"   LICENSE
expect "false false false false false true false false"   "docs/a file with spaces.md"
expect "true false true true false false true true"       server/src/main.rs
expect "true false true true false false true true"       server/migrations/sqlite/0001_init.sql
expect "true false true true false false true true"       Cargo.lock
expect "true false true true false false true true"       release/src/main.rs
expect "true false true true false false true true"       plugin-api/src/panel.rs
expect "true false true true false false true true"       plugin-sdk/src/lib.rs
expect "true false true true false false true true"       plugin-tool/src/main.rs
expect "true false true true false false true true"       examples/plugins/panel-kpi/panel.js
expect "true false true true false false true true"       rust-toolchain
expect "true false true true false false true true"       rust-toolchain.toml
expect "true false true true false false true true"       .cargo/config.toml
expect "true false true true false false true true"       rustfmt.toml docs/PLAN.md
expect "true true true true false false true true"        server/src/analysis/conformance.json
expect "true true true true false false true true"        server/src/analysis/engine.rs
expect "false true true false false false true false"     ui/src/app.tsx
expect "false true true false false false true false"     ui/e2e/viewer.spec.ts
expect "false true true true false false true false"      ui/package.json
expect "false true true true false false true false"      ui/package-lock.json
expect "true true true true false false true true"        ui/src/api/generated/shapes.ts
expect "true true true true false false true true"        docs/api/datasources.md
expect "false true true false false false true false"     docs/glossary.md
expect "true true true true false false true true"        docs/glossary.md server/src/lib.rs
expect "true true true true true false true true"         .github/workflows/ci.yml
expect "true true true true true false true true"         .github/dependabot.yml docs/PLAN.md
expect "true true true true true false true true"         tools/local-ci/linux.sh
expect "false false false false false false true false"   Dockerfile
expect "false false false false false false false true"   packaging/windows/Kalzit.wxs
expect "false false false false false false false true"   packaging/windows/build.ps1 docs/guide/installation.md
expect "false false false false false false true false"   .dockerignore
expect "false false false false false false true false"   deploy/docker/compose.sqlite.yaml
expect "false false false false false false true false"   deploy/docker/example.env docs/guide/installation.md
expect "true true true true false false true true"        .gitattributes
expect "true true true true false false true true"
# The developer generators run their own job only; the product checks stay off.
expect "false false false false false false false false"  tools/devgen/src/cli.ts
expect "false false false false false false false false"  .mcp.json
expect "false false false false false false false false"  tools/devgen/README.md docs/PLAN.md

expect_flag devgen true   tools/devgen/src/cli.ts
expect_flag devgen true   .mcp.json
expect_flag devgen true   .github/workflows/ci.yml
expect_flag devgen true
expect_flag devgen false  server/src/main.rs ui/src/app.tsx docs/PLAN.md

# The scaffolds' proof: only for what they write into or read from, and for their own code.
expect_flag devgen_proof true   server/src/routes/usage.rs
expect_flag devgen_proof true   server/src/settings.rs
expect_flag devgen_proof true   ui/src/i18n/de/admin.json
expect_flag devgen_proof true   ui/src/features/settings/sections.ts
expect_flag devgen_proof true   tools/devgen/src/lib/routeScaffold.ts
expect_flag devgen_proof true   .github/workflows/ci.yml
expect_flag devgen_proof false  tools/devgen/README.md tools/devgen/test/rules.test.ts .mcp.json
expect_flag devgen_proof false  server/src/main.rs ui/src/app.tsx

# The developer toolkit runs its own job only.
expect "false false false false false false false false"  tools/devkit/src/cli.ts
expect_flag devkit true   tools/devkit/src/cli.ts
expect_flag devkit true   tools/devkit/README.md
expect_flag devkit true   .github/workflows/ci.yml
expect_flag devkit true
expect_flag devkit false  tools/devgen/src/cli.ts server/src/main.rs docs/PLAN.md
# .mcp.json registers both tools' servers: both jobs run.
expect_flag devkit true   .mcp.json
expect_flag devgen true   .mcp.json

# The README's progress bars: their data, script, the README and the tokens they take colors from.
expect "false false false false false false false false"  tools/roadmap/render-progress.mjs
expect "false false false false false true false false"   docs/roadmap/progress.json
expect_flag roadmap true   docs/roadmap/progress.json
expect_flag roadmap true   tools/roadmap/render-progress.mjs
expect_flag roadmap true   README.md
expect_flag upgrades true  server/tests/upgrades/states/0.9.0/rows.jsonl
expect_flag upgrades true  server/tests/upgrades.rs
expect_flag upgrades true  server/migrations/0090_example.sql
expect_flag upgrades true  server/src/db.rs
expect_flag upgrades true  server/tests/support/old_state.rs
expect_flag upgrades true  .github/workflows/ci.yml
expect_flag upgrades true
expect_flag upgrades false server/src/main.rs server/tests/api.rs ui/src/app.tsx docs/PLAN.md
expect_flag sdk true       sdk/typescript/src/index.ts
expect_flag sdk true       sdk/go/kalzit.go
expect_flag sdk true       server/src/shapes.rs
expect_flag sdk false      ui/src/app.tsx
expect_flag sdk false      docs/guide/sdk-go.md
expect_flag server false   sdk/go/kalzit.go
expect_flag roadmap true   ui/src/styles/tokens.css
expect_flag roadmap true   .github/workflows/ci.yml
expect_flag roadmap true
expect_flag roadmap false  docs/PLAN.md server/src/main.rs ui/src/app.tsx
# The docs site: its own job (and the audit for its lock file), nothing of the product's checks.
expect "false false false false false false false false"  site/ui/src/pages/index.astro site/ui/README.md
expect "false false false true false false false false"   site/ui/package-lock.json
expect_flag site_ui true   site/ui/src/pages/index.astro
expect_flag site_ui true   ui/src/components/Button.tsx
expect_flag site_ui true   ui/src/styles/tokens.css
expect_flag site_ui true   ui/src/i18n/de.ts
expect_flag site_ui true   ui/src/assets/fonts/OFL-newsreader.txt
expect_flag site_ui true   docs/releases/v0.9.0.md
expect_flag site_ui true   ui/src/lib/ime.ts
expect_flag site_ui true   ui/src/test/contrast.ts
expect_flag site_ui true   docs/quality/ui/kit-gaps.md
expect_flag site_ui true   tools/local-ci/run.sh
expect_flag site_ui true
expect_flag site_ui false  ui/src/app.tsx server/src/main.rs docs/PLAN.md
expect_flag site_ui false  docs/releases/unreleased/900-example.md docs/releases/unreleased/README.md
# Every file of ui/src the site imports, directly or through another, starts its job. A failure
# here means the site or the kit imports from a new place: add it to changes.sh.
if inputs=$(node "$(dirname "$script")/site-ui-inputs.mjs"); then
  while IFS= read -r path; do
    expect_flag site_ui true "$path"
  done <<< "$inputs"
else
  echo "FAIL: site-ui-inputs.mjs did not list the site's inputs"
  failures=$((failures + 1))
fi
expect_flag devkit false   site/ui/scripts/build.mjs
expect_flag sdk false      site/ui/scripts/build.mjs
expect_flag roadmap false  site/ui/scripts/build.mjs

# From commits: a deletion and a move out of server/ into docs/ both count as server changes.
repo="$work/repo"
git init -q "$repo"
git -C "$repo" config user.name test
git -C "$repo" config user.email test@example.invalid
git -C "$repo" config core.autocrlf false
git -C "$repo" commit -q --allow-empty -m base
mkdir -p "$repo/server/src" "$repo/docs"
printf 'fn main() {}\n' > "$repo/server/src/main.rs"
printf 'notes\n' > "$repo/server/src/notes.txt"
printf 'plan\n' > "$repo/docs/PLAN.md"
git -C "$repo" add -A
git -C "$repo" commit -q -m files
git -C "$repo" rm -q server/src/main.rs
git -C "$repo" commit -q -m deletion
git -C "$repo" mv server/src/notes.txt docs/notes.txt
git -C "$repo" commit -q -m rename
printf 'more\n' >> "$repo/docs/PLAN.md"
git -C "$repo" commit -q -am docs

run() { (cd "$repo" && "$script" "$@" 2> /dev/null | flags); }
check "deletion" "$(run HEAD~3 HEAD~2)" "true false true true false false true true"
check "rename" "$(run HEAD~2 HEAD~1)" "true false true true false false true true"
check "docs commit" "$(run HEAD~1 HEAD)" "false false false false false true false false"
if (cd "$repo" && "$script" HEAD~1 no-such-commit > /dev/null 2>&1); then
  echo "FAIL: a failing git diff did not fail the script"
  failures=$((failures + 1))
fi

if [ "$failures" -gt 0 ]; then
  echo "$failures case(s) failed"
  exit 1
fi
echo "all cases passed"
