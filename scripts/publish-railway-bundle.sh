#!/usr/bin/env bash
set -euo pipefail

# Publish only a CI-built artifact from the current main head.
bundle=$(realpath "${1:?bundle directory required}")
source_sha=${2:?source SHA required}
branch=railway-bundle

test -f "$bundle/Dockerfile" && test -f "$bundle/server.js" && test -f "$bundle/dist/index.html" || {
  echo "Incomplete deploy bundle" >&2; exit 1;
}
if [[ -n $(find "$bundle" \( -name .npmrc -o -name .git \) -print -quit) ]]; then
  echo "Unexpected credential config or Git metadata in deploy bundle" >&2; exit 1
fi

remote_head=$(git ls-remote --exit-code origin refs/heads/main | cut -f1)
if [[ "$remote_head" != "$source_sha" ]]; then
  echo "main has moved; skipping stale bundle"; exit 0
fi

if remote_bundle=$(git ls-remote --exit-code origin "refs/heads/$branch"); then
  git fetch --depth 1 origin "refs/heads/$branch"
  git checkout -B "$branch" FETCH_HEAD
else
  [[ $? == 2 ]] || exit 1
  git switch --orphan "$branch"
fi
git rm -rf --ignore-unmatch .
cp -a "$bundle"/. .
printf "%s\n" "$source_sha" > SOURCE_COMMIT
git add --all
if git diff --cached --quiet; then
  echo "Bundle unchanged"; exit 0
fi
git -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com" commit -m "Deploy $source_sha"
git push origin "HEAD:refs/heads/$branch"
