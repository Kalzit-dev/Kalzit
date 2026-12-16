#!/usr/bin/env bash
# Lists the findings in docs/quality/** that are still open for a release: table rows whose last
# cell (the status) says "not fixed" and names a target release at or below the given version
# ("not fixed; target 0.8.6", "not fixed, moves to 0.8.6"). The release pull request shows this
# output empty, or each row moved to a later release with a reason (docs/process.md, step 9).
#
#   tools/quality-open.sh <version> [--untargeted]
#
# --untargeted also lists "not fixed" rows that name no release at all.
# Exit status: 0 when nothing is listed, 1 when rows are listed, 2 on wrong use.
set -euo pipefail

usage() {
  echo "usage: tools/quality-open.sh <version> [--untargeted]" >&2
  exit 2
}

version="${1:-}"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage
untargeted=0
case "${2:-}" in
  "") ;;
  --untargeted) untargeted=1 ;;
  *) usage ;;
esac

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

# One pass of awk over every file: Git Bash on Windows starts processes slowly, so no command
# runs per line. The target is the release named after "target", "moves to" or "moved to"; a
# version elsewhere in the status ("still says 0.7.5") is not a target.
mapfile -t files < <(find docs/quality -name '*.md' -type f | sort)
exec awk -v version="$version" -v untargeted="$untargeted" '
  function trim(text) { gsub(/^[ \t]+|[ \t]+$/, "", text); return text }
  # Whether a <= b, as versions of three numbers.
  function at_or_below(a, b,    x, y, i) {
    split(a, x, "."); split(b, y, ".")
    for (i = 1; i <= 3; i++) {
      if (x[i] + 0 < y[i] + 0) return 1
      if (x[i] + 0 > y[i] + 0) return 0
    }
    return 1
  }
  FNR == 1 { line = 0 }
  { line++ }
  !/^\|/ { next }
  /^\|[ \t:|-]+$/ { next }
  {
    row = $0
    sub(/\|[ \t]*$/, "", row)
    n = split(row, cells, "|")
    status = trim(cells[n])
    if (tolower(status) !~ /not fixed/) next
    id = trim(cells[2])
    target = ""
    if (match(tolower(status), /(target|moves to|moved to)[^0-9|]*[0-9]+\.[0-9]+\.[0-9]+/)) {
      found = substr(status, RSTART, RLENGTH)
      match(found, /[0-9]+\.[0-9]+\.[0-9]+$/)
      target = substr(found, RSTART, RLENGTH)
    }
    if (target == "") {
      if (untargeted == 1) { print FILENAME ":" line ": " id ": " status " (no target release)"; listed++ }
      next
    }
    if (at_or_below(target, version)) { print FILENAME ":" line ": " id ": " status; listed++ }
  }
  END {
    if (listed > 0) {
      print listed " open finding(s) with a target release at or below " version > "/dev/stderr"
      exit 1
    }
    print "no open findings with a target release at or below " version > "/dev/stderr"
  }
' "${files[@]}"
