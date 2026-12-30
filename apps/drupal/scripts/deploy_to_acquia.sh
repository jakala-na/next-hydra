#!/usr/bin/env bash

set -euo pipefail

: "${ACQUIA_ENVIRONMENT_ALIAS:?ACQUIA_ENVIRONMENT_ALIAS is required}"

if [[ $# -gt 1 || ( $# -eq 1 && $1 != --artifact-only ) ]]; then
  echo "Usage: deploy_to_acquia.sh [--artifact-only]" >&2
  exit 64
fi

# Acquia may still serve the previous release after push:artifact returns.
# Wait for the intended dependencies and custom update hooks before running Drush.
checksums="$(
  {
    shasum -a 256 composer.lock
    find docroot/modules/custom -type f \( -name '*.post_update.php' -o -name '*.install' \) -exec shasum -a 256 {} +
  } | base64 | tr -d '\n'
)"

acli push:artifact "$ACQUIA_ENVIRONMENT_ALIAS" \
  --dir=. \
  --no-ansi \
  --no-interaction

# Check and update on the same host, following the release symlink on each attempt.
acli remote:ssh "$ACQUIA_ENVIRONMENT_ALIAS" -- "
  root=\$PWD
  for attempt in \$(seq 1 60); do
    cd -P \"\$root\" || exit 1
    if echo '$checksums' | base64 -d | sha256sum --check --status; then
      echo 'Drupal dependencies and update hooks match.'
      if [ '${1:-}' = '--artifact-only' ]; then
        exit 0
      fi
      cd docroot && ../vendor/bin/drush updatedb --yes && ../vendor/bin/drush cache:rebuild
      exit \$?
    fi
    sleep 5
  done
  echo 'Timed out waiting for Drupal dependencies and update hooks.' >&2
  exit 1
"
