import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
} from "payload";

import { cacheChange } from "./cache-tags";

// The event joins the content transaction. A separate reader sees it only after
// commit, so a cache miss cannot race the content transaction and cache old data.
export const enqueueInvalidation: CollectionAfterChangeHook &
  CollectionAfterDeleteHook = async (event) => {
  const { req } = event;
  await req.payload.create({
    collection: "cache-events",
    data: cacheChange(
      event.collection.slug,
      event.doc,
      "previousDoc" in event ? event.previousDoc : undefined
    ),
    overrideAccess: true,
    req,
  });
};
