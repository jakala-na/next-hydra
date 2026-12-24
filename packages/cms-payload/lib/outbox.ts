import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
} from "payload";
import { z } from "zod";

import { contentTag, pagePath } from "./paths";

const pageRoute = z.object({ slug: z.string() });

// The event joins the content transaction. A separate reader sees it only after
// commit, so a cache miss cannot race the content transaction and cache old data.
export const enqueueInvalidation: CollectionAfterChangeHook &
  CollectionAfterDeleteHook = async (event) => {
  const { req } = event;
  const paths = new Set<string>();
  if (event.collection.slug === "pages") {
    for (const document of [
      event.doc,
      "previousDoc" in event ? event.previousDoc : null,
    ]) {
      const parsed = pageRoute.safeParse(document);
      if (parsed.success) {
        paths.add(pagePath(parsed.data.slug));
      }
    }
  }
  await req.payload.create({
    collection: "cache-events",
    data: { paths: [...paths], tag: contentTag },
    overrideAccess: true,
    req,
  });
};
