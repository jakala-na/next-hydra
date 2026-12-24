#!/usr/bin/env bash
set -euo pipefail

name=${1:?Usage: pnpm lint:workspace <name>}
pnpm --filter create-next-hydra compose "$name" --check
cd "workspaces/$name"
pnpm exec effect-tsgo patch --typescript --oxlint
pnpm --recursive --if-present run typegen

# Oxlint respects the workspace's .gitignore even with --no-ignore.
# Oxfmt only discovers a regular config file, so copy it into the view.
view=$(mktemp -d)
trap 'rm -rf "$view"' EXIT
for item in "$PWD"/*; do
  if [[ "$item" == */oxfmt.config.ts ]]; then
    cp "$item" "$view/"
  else
    ln -s "$item" "$view/"
  fi
done

# Include both composed files and workspace-owned settings. An explicit list
# also keeps Oxlint from following the node_modules link into dependencies.
{
  node -e 'for (const {target} of require("./.workspace-composition.json").entries) console.log(target)'
  git ls-files
} | sort -u > "$view/.targets"
cd "$view"
files=()
while IFS= read -r file; do
  files+=("$file")
done < .targets
export PATH="$PWD/node_modules/.bin:$PATH"
ultracite check --max-warnings=0 "${files[@]}"
