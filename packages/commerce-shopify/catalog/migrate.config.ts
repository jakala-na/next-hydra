import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { fileURLToPath } from "node:url";

import { loadCatalogSources } from "@repo/commerce-core/catalog/files";
import { Effect } from "effect";
import { defineMigrationCliConfig } from "migrate-sdk/cli";
import { FileMigrationStore } from "migrate-sdk/stores/file";

// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- This Migrate configuration is the import tool composition root.
import { makeCatalogDestination, settingsFromEnvironment } from "./destination";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Registry assembly belongs in this Migrate configuration, not a storefront runtime.
import { makeCatalogRegistry } from "./migrations";

const environmentFile = new URL(".env", import.meta.url);
if (existsSync(environmentFile)) {
  loadEnvFile(fileURLToPath(environmentFile));
}

// Destination identity keeps progress from one shop/publication/location out of another.
const target = createHash("sha256")
  .update(
    JSON.stringify([
      process.env.SHOPIFY_STORE_DOMAIN,
      process.env.SHOPIFY_CATALOG_PUBLICATION_ID,
      process.env.SHOPIFY_CATALOG_LOCATION_ID,
    ])
  )
  .digest("hex");
const store = FileMigrationStore.layer({
  directory: fileURLToPath(new URL(`.migrate/${target}`, import.meta.url)),
});
const catalogs = loadCatalogSources(process.env);
export const catalogSettings = await Effect.runPromise(
  settingsFromEnvironment(process.env)
);
const destination = makeCatalogDestination({
  catalogs,
  settings: catalogSettings,
});

export default defineMigrationCliConfig({
  registry: makeCatalogRegistry({ catalogs, destination, store }),
});
