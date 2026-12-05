#!/bin/sh
# Run every check in the repository. Exit with an error when one check fails.
set -e
cd "$(dirname "$0")/.."
for file in shared/*.js games.js library.js sw.js tools/sw-files.js; do node --check "$file"; done
node tools/check-library.js
node tools/sw-files.js --check
for game in games/*/; do
  echo "== $game"
  for file in "$game"js/*.js "$game"js/*/*.js; do [ -f "$file" ] && node --check "$file"; done
  for check in validate-content smoke-test; do
    [ -f "$game"tools/$check.js ] || continue
    # Keep the exit code: a pipe into tail would hide a failure.
    if output=$(cd "$game" && node tools/$check.js 2>&1); then
      echo "$check: $(echo "$output" | tail -1)"
    else
      echo "$output"
      echo "FAILED: $game $check"
      exit 1
    fi
  done
done
echo "All checks passed."
