#!/usr/bin/env bash
# Decides which CI areas a change touches and prints the flags as key=value lines for
# $GITHUB_OUTPUT:
#
#   server     Rust code (the server, the release crate, the plugin API, SDK, tool and examples),
#              manifests, toolchain and lint settings
#   ui         the UI, including the e2e tests in ui/e2e
#   e2e        server or ui
#   audit      server, or the dependency manifests of the UI or the docs site
#   workflows  anything under .github/ or tools/local-ci/ (then every other flag is true as well)
#   docs_only  only documentation changed (docs/, Markdown files, LICENSE)
#   docker     the container image: server or ui, the Dockerfile, .dockerignore or deploy/
#   installer  the Windows installer: server or packaging/
#   devkit     the developer toolkit (tools/devkit, .mcp.json)
#   devgen     the developer generators (tools/devgen, .mcp.json); never part of the product
#   devgen_proof  what the generators scaffold into or generate from: route modules, the
#              settings registry, the UI catalogs and settings pages, and the generators' code
#   sdk        the client SDKs (sdk/typescript, sdk/go); also every server change, since the
#              TypeScript SDK's types are generated from the server
#   upgrades   the migrations, server/src/db.rs, which runs them, the upgrade tests and the stored
#              states of released versions: the fast gate, which leaves these tests to the full
#              suite otherwise, then runs them
#   roadmap    the README's milestone progress bars: docs/roadmap/, tools/roadmap/, README.md and
#              the design tokens they take their colors from
#   site_ui    the component docs site (site/ui, ui.kalzit.dev) and what it builds from: the kit's
#              components, styles, catalogs and assets, what they import from the rest of ui/src
#              (site-ui-inputs.mjs lists it, changes.test.sh compares), the notes of released
#              versions and the list of the kit's gaps (job `site-ui`). Not the fragments in
#              docs/releases/unreleased, which nearly every pull request adds: the page Changes
#              shows only their "## Kit" lines, and the full run on main builds it with them
#
# changes.sh BASE HEAD   compares two commits (renames count as a deletion and an addition, so
#                        the old path counts too)
# changes.sh             reads NUL-separated paths, relative to the repository root, on stdin
#
# A path that fits no known area turns every flag on, so a new top-level file or folder runs
# the full check until this script learns about it. No paths at all also runs everything.
# The changed paths are listed on stderr.
set -euo pipefail

server=false
ui=false
audit=false
workflows=false
docs=false
image=false
packaging=false
devkit=false
devgen=false
devgen_proof=false
roadmap=false
sdk=false
upgrades=false
site_ui=false
unknown=false
count=0

classify() {
  local path=$1
  # In addition to the area below: the scaffolds' proof (job `devgen proof`) runs for these.
  case "$path" in
    server/src/routes/* | server/src/settings* | ui/src/i18n/* | ui/src/features/settings/* \
      | tools/devgen/src/* | tools/devgen/package.json | tools/devgen/package-lock.json)
      devgen_proof=true ;;
  esac
  # In addition to the area below: the progress bars' check (job `roadmap`) runs for these.
  case "$path" in
    docs/roadmap/* | tools/roadmap/* | README.md | ui/src/styles/tokens.css)
      roadmap=true ;;
  esac
  # In addition to the area below: the fast gate runs the upgrade tests for these.
  case "$path" in
    server/migrations/* | server/src/db.rs | server/tests/upgrades.rs | server/tests/upgrades/* \
      | server/tests/support/old_state.rs | server/tests/support/db_rows.rs)
      upgrades=true ;;
  esac
  # In addition to the area below: the docs site (job `site-ui`) builds from these.
  case "$path" in
    ui/src/components/* | ui/src/styles/* | ui/src/i18n/* | ui/src/assets/* \
      | ui/src/appearance/* | ui/src/lib/* | ui/src/shell/* | ui/src/shortcuts/* \
      | ui/src/api/client.ts | ui/src/api/generated/shapes.ts | ui/src/test/contrast.ts \
      | docs/releases/v*.md | docs/quality/ui/kit-gaps.md)
      site_ui=true ;;
  esac
  case "$path" in
    # The component docs site: its own job, and the audit for its dependencies.
    site/ui/package.json | site/ui/package-lock.json)
      site_ui=true
      audit=true ;;
    site/ui/*)
      site_ui=true ;;
    # The workflows and the local CI that runs them (tools/local-ci).
    .github/* | tools/local-ci/*)
      workflows=true ;;
    # Both developer tools register their MCP servers here.
    .mcp.json)
      devkit=true
      devgen=true ;;
    tools/devkit/*)
      devkit=true ;;
    tools/devgen/*)
      devgen=true ;;
    sdk/*)
      sdk=true ;;
    # Only the roadmap job above.
    tools/roadmap/*)
      ;;
    # The UI's conformance test runs server/src/analysis/conformance.json, which the Rust
    # engine there must also pass.
    server/src/analysis/*)
      server=true
      ui=true ;;
    server/* | release/* | plugin-api/* | plugin-sdk/* | plugin-tool/* | examples/* | Cargo.toml | Cargo.lock | rust-toolchain | rust-toolchain.toml | clippy.toml \
      | .clippy.toml | rustfmt.toml | .rustfmt.toml | .cargo/*)
      server=true ;;
    # The server's tests compare the generated TypeScript types with the Rust shapes.
    ui/src/api/generated/*)
      server=true
      ui=true ;;
    ui/package.json | ui/package-lock.json)
      ui=true
      audit=true ;;
    ui/*)
      ui=true ;;
    # Server and UI tests check the reason codes in docs/api/datasources.md, the UI's i18n test
    # reads the glossary.
    docs/api/*)
      server=true
      ui=true ;;
    docs/glossary.md)
      ui=true ;;
    Dockerfile | .dockerignore | deploy/*)
      image=true ;;
    packaging/*)
      packaging=true ;;
    docs/* | *.md | LICENSE)
      docs=true ;;
    *)
      unknown=true ;;
  esac
}

paths() {
  if [ $# -eq 2 ]; then
    git diff --no-renames --name-only -z "$1" "$2"
  else
    cat
  fi
}

while IFS= read -r -d '' path; do
  [ -n "$path" ] || continue
  count=$((count + 1))
  echo "  $path" >&2
  classify "$path"
done < <(paths "$@")
# A failed git diff must not look like "no changes"; wait reports the substitution's status.
wait $! || exit 1

if [ "$workflows" = true ] || [ "$unknown" = true ] || [ "$count" -eq 0 ]; then
  server=true
  ui=true
  devkit=true
  devgen=true
  devgen_proof=true
  roadmap=true
  sdk=true
  upgrades=true
  site_ui=true
fi
[ "$server" = true ] && sdk=true
[ "$server" = true ] && audit=true
e2e=false
if [ "$server" = true ] || [ "$ui" = true ]; then e2e=true; fi
docker=false
if [ "$e2e" = true ] || [ "$image" = true ]; then docker=true; fi
installer=false
if [ "$server" = true ] || [ "$packaging" = true ]; then installer=true; fi
docs_only=false
if [ "$docs" = true ] && [ "$server" = false ] && [ "$ui" = false ] && [ "$audit" = false ] \
  && [ "$image" = false ] && [ "$packaging" = false ] && [ "$devkit" = false ] \
  && [ "$devgen" = false ]; then
  docs_only=true
fi

echo "server=$server"
echo "ui=$ui"
echo "e2e=$e2e"
echo "audit=$audit"
echo "workflows=$workflows"
echo "docs_only=$docs_only"
echo "docker=$docker"
echo "installer=$installer"
echo "devkit=$devkit"
echo "devgen=$devgen"
echo "devgen_proof=$devgen_proof"
echo "roadmap=$roadmap"
echo "sdk=$sdk"
echo "upgrades=$upgrades"
echo "site_ui=$site_ui"
