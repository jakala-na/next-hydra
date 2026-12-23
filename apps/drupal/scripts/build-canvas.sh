#!/usr/bin/env bash
# Development Canvas checkouts do not ship the compiled assets of the editor and
# of the frontend preview that Drupal embeds on content pages.
set -euo pipefail
cd "$(dirname "$0")/../docroot/modules/contrib/canvas"
if [[ -f ui/dist/assets/index.js && -f packages/headless-embedded-preview/dist/canvas-headless-preview.js ]]; then
  exit 0
fi
CYPRESS_INSTALL_BINARY=0 npm ci --ignore-scripts --no-audit --no-fund
npm run build
npx turbo run build --filter=@drupal-canvas/headless-embedded-preview
