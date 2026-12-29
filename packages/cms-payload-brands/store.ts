import type { CollectionSlug, Payload } from "payload";

import { routeRecord } from "./routing";

// These collections are installed by this add-on's plugin. The baseline's
// generated Payload types intentionally omit add-on collections.
// SAFETY: brandsPlugin registers this collection, and readBrandRoutes parses its response.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Registered add-on collection; responses are parsed below.
const routesCollection = "brand-routes" as CollectionSlug;
// SAFETY: brandsPlugin registers this collection in opted-in compositions.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- Registered add-on collection, absent from baseline generated types.
const brandsCollection = "brands" as CollectionSlug;
export { routesCollection, brandsCollection };

export async function readBrandRoutes(cms: Payload, host?: string) {
  // Routing metadata is server-owned. This bypass is never used for content.
  const result = await cms.find({
    collection: routesCollection,
    depth: 0,
    overrideAccess: true,
    pagination: false,
    where: host ? { host: { equals: host } } : {},
  });
  return result.docs.map((doc) => routeRecord.parse(doc));
}
