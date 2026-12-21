#!/usr/bin/env bash
# Run on a disposable CI checkout after the normal cold Compose build.
set -euo pipefail

scratch=$(mktemp -d)
# A prior run may have cached the mutated inputs as well as the normal build.
probe_id=${scratch##*/}
frontend=index.html
backend=server/app.ts
docs=docs-site/src/content/docs/faq.md
cp -p "$frontend" "$scratch/frontend"
cp -p "$backend" "$scratch/backend"
cp -p server/package.json "$scratch/backend-manifest"
cp -p "$docs" "$scratch/docs"
cp -p bun.lock "$scratch/frontend-lock"
cp -p server/bun.lock "$scratch/backend-lock"

restore() {
  cp -p "$scratch/frontend" "$frontend"
  cp -p "$scratch/backend" "$backend"
  cp -p "$scratch/backend-manifest" server/package.json
  cp -p "$scratch/docs" "$docs"
  cp -p "$scratch/frontend-lock" bun.lock
  cp -p "$scratch/backend-lock" server/bun.lock
}
cleanup() {
  restore
  rm -rf "$scratch"
}
trap cleanup EXIT

build() {
  local scenario=$1
  echo "::group::Warm build: $scenario"
  docker compose --progress plain build 2>&1 | tee "$scratch/$scenario.log"
  echo "::endgroup::"
}

assert_step() {
  local log=$1 stage=$2 instruction=$3 result=$4
  if ! awk -v stage="$stage" -v instruction="$instruction" -v result="$result" '
    (index($0, "[" stage " ") || index($0, "[app " stage " ")) && index($0, instruction) { match_id[$1] = 1 }
    match_id[$1] && $2 == result { ok = 1 }
    END { exit !ok }
  ' "$log"; then
    echo "::error::Expected $result for [$stage] $instruction in $(basename "$log")"
    return 1
  fi
  printf '%s: %s %s\n' "$stage" "$instruction" "$result"
}

same_dependencies() {
  local log=$1
  assert_step "$log" 'frontend-deps' 'bun install --frozen-lockfile' CACHED
  assert_step "$log" 'server-deps' 'bun install --frozen-lockfile' CACHED
}
check_frontend() {
  local log=$1 app_result=$2 docs_result=$3
  assert_step "$log" 'builder' 'bun run vite build' "$app_result"
  assert_step "$log" 'docs-builder' 'bun run docs:user' "$docs_result"
}
check_backend() {
  local log=$1 source_result=$2
  assert_step "$log" 'release' 'mkdir -p /app/uploads' CACHED
  assert_step "$log" 'release' 'server/ ./' "$source_result"
}

printf '\n<!-- Temporary frontend cache probe: %s -->\n' "$probe_id" >> "$frontend"
build frontend
same_dependencies "$scratch/frontend.log"
check_frontend "$scratch/frontend.log" DONE CACHED
check_backend "$scratch/frontend.log" CACHED
restore

printf '\n// Temporary backend cache probe: %s\n' "$probe_id" >> "$backend"
build backend
same_dependencies "$scratch/backend.log"
check_frontend "$scratch/backend.log" CACHED CACHED
check_backend "$scratch/backend.log" DONE
restore

printf '\nTemporary documentation cache probe: %s\n' "$probe_id" >> "$docs"
build docs
same_dependencies "$scratch/docs.log"
check_frontend "$scratch/docs.log" CACHED DONE
check_backend "$scratch/docs.log" CACHED
restore

# JSONC comments invalidate both install layers without changing dependencies.
printf '\n// Temporary lockfile cache probe: %s\n' "$probe_id" >> bun.lock
printf '\n// Temporary lockfile cache probe: %s\n' "$probe_id" >> server/bun.lock
build lockfiles
assert_step "$scratch/lockfiles.log" 'frontend-deps' 'bun install --frozen-lockfile' DONE
assert_step "$scratch/lockfiles.log" 'server-deps' 'bun install --frozen-lockfile' DONE
restore

# Exercise the Compose startup smoke with server files from a restrictive checkout.
chmod 600 server/package.json "$backend"
build restored
docker compose run --rm --no-deps -T app sh -ec '
  test "$(id -u)" -ne 0
  for file in package.json app.ts; do
    test -r "$file"
    test ! -w "$file"
  done
'
