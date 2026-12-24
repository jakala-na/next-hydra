/* oxlint-disable no-await-in-loop -- Queue writes join the originating content transaction in order. */
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
} from "payload";
import { z } from "zod";

const pageIdentity = z.object({ id: z.number().int().positive() });

export const searchEvents: CollectionConfig = {
  access: {
    create: () => false,
    delete: () => false,
    read: () => false,
    update: () => false,
  },
  admin: { hidden: true },
  fields: [{ index: true, name: "documentId", required: true, type: "number" }],
  slug: "search-events",
  versions: false,
  authorship: false,
};
/** Queue identities inside the content transaction; never put draft text in the queue. */
export const enqueueContentSearch: CollectionAfterChangeHook &
  CollectionAfterDeleteHook = async ({ collection, doc, req }) => {
  if (collection.slug === "pages") {
    const identity = pageIdentity.parse(doc);
    await req.payload.create({
      collection: "search-events",
      data: { documentId: identity.id },
      overrideAccess: true,
      req,
    });
  } else if (collection.slug === "media") {
    // An updated/deleted image changes the cards that reference it. Use all
    // pages because deletion can clear the relationship before this hook.
    let page = 1;
    let more = true;
    while (more) {
      const pages = await req.payload.find({
        collection: "pages",
        depth: 0,
        limit: 100,
        overrideAccess: true,
        page,
        req,
      });
      for (const entry of pages.docs) {
        await req.payload.create({
          collection: "search-events",
          data: { documentId: entry.id },
          overrideAccess: true,
          req,
        });
      }
      more = pages.hasNextPage;
      page += 1;
    }
  }
};
