#!/usr/bin/env bash

set -euo pipefail

if [[ "$#" -ne 1 || -z "$1" ]]; then
  echo "Usage: bash apps/drupal/scripts/bootstrap_acquia.sh <environment-alias>" >&2
  exit 64
fi

if ! command -v acli >/dev/null 2>&1; then
  echo "Acquia CLI is required. Install it and run 'acli auth:login' first." >&2
  exit 69
fi

target_alias="$1"
script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
locale_payload="$(
  node --disable-warning=ExperimentalWarning --experimental-strip-types "$script_directory/render-locales.mjs" |
    base64 | tr -d '\n'
)"
confirmation=""

echo "This will install Drupal into the fresh Acquia environment: $target_alias"
if ! read -r -p "Type the environment alias to continue: " confirmation; then
  echo "Confirmation is required." >&2
  exit 64
fi

if [[ "$confirmation" != "$target_alias" ]]; then
  echo "Confirmation must exactly match the Acquia environment alias." >&2
  exit 64
fi

remote_drush() {
  acli remote:drush "$target_alias" -- "$@"
}

remote_ssh() {
  acli remote:ssh "$target_alias" -- "$@"
}

echo "Checking whether Drupal is already installed..."
bootstrap_status="$(
  remote_drush status --field=bootstrap --format=string
)"
if [[ "$bootstrap_status" == "Successful" ]]; then
  echo "Refusing to replace an installed Drupal database." >&2
  exit 65
fi

search_recipe=""
if remote_ssh test -f recipes/search-algolia/recipe.yml; then
  search_recipe=../recipes/search-algolia
  if ! remote_ssh test -f docroot/modules/contrib/search_api/search_api.info.yml || \
     ! remote_ssh test -f docroot/modules/contrib/search_api_algolia/search_api_algolia.info.yml; then
    echo "Search dependencies are missing. Run bash scripts/prepare-search.sh in your local Drupal app, commit composer.json and composer.lock, and redeploy before bootstrap." >&2
    exit 65
  fi
fi

echo "Initializing persistent Acquia settings..."
remote_ssh php scripts/initialize_acquia_secrets.php

echo "Installing Drupal..."
remote_drush site:install minimal --verbose --yes

echo "Applying the selected Drupal recipe..."
site_recipe=../recipes/next-hydra-editorial
if remote_ssh test -f recipes/next-hydra-commerce/recipe.yml; then
  site_recipe=../recipes/next-hydra-commerce
fi
remote_drush recipe "$site_recipe" --verbose
remote_ssh "printf '%s' '$locale_payload' | base64 -d > .site-locales.json"
remote_drush php:script ../scripts/locales
if [[ -n "$search_recipe" ]]; then
  echo "Applying the Algolia Content search recipe..."
  remote_drush recipe "$search_recipe" --verbose
fi
remote_drush cache:rebuild

echo "Creating OAuth scopes and consumers..."
remote_drush php:script ../scripts/canvas-components
remote_drush php:script ../scripts/cache-tags
remote_drush php:script ../scripts/scopes
remote_drush php:script ../scripts/consumers

echo "Configuring frontend revalidation..."
remote_drush php:script ../scripts/revalidation

echo "Rebuilding node access and caches..."
remote_drush php:eval "'node_access_rebuild();'"
remote_drush cache:rebuild

echo "Drupal bootstrap completed for $target_alias."
