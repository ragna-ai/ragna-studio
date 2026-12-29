#!/usr/bin/env bash
# Sends Claude back once with the lint errors when it tries to finish. Once only: they may belong to another agent.
input=$(cat)
[ "$(jq -r '.stop_hook_active // false' <<<"$input")" = true ] && exit 0

root=$(git -C "$(jq -r '.cwd // "."' <<<"$input")" rev-parse --show-toplevel 2>/dev/null) || exit 0
cd "$root" || exit 0
[ -f .oxlintrc.json ] && [ -x node_modules/.bin/oxlint ] || exit 0

if ! output=$(node_modules/.bin/oxlint 2>&1); then
  printf 'pnpm lint fails. Fix what you caused, report the rest:\n%s\n' "$output" | head -c 8000 >&2
  exit 2
fi
