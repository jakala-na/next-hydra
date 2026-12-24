import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
} from "payload";

import { contentTag } from "./paths";

// The event joins the content transaction. A separate reader sees it only after
// commit, so a cache miss cannot race the content transaction and cache old data.
export const enqueueInvalidation: CollectionAfterChangeHook &
  CollectionAfterDeleteHook = async ({ req }) => {
  await req.payload.create({
    collection: "cache-events",
    data: { tag: contentTag },
    overrideAccess: true,
    req,
  });
};
