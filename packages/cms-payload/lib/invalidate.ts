/* oxlint-disable no-await-in-loop -- Committed deliveries run after cache expiration in order. */
import { revalidateTag } from "next/cache";

import { getCms } from "../client";
import { contentDeliveries } from "../extensions";
import { runContentDeliveries } from "./content-delivery";

export async function drainInvalidations() {
  const cms = await getCms();
  // Only committed events are visible on this independent database request.
  // Delete after expiration; a failed delivery leaves the event for retry.
  const events = await cms.find({
    collection: "cache-events",
    limit: 100,
    overrideAccess: true,
    sort: "createdAt",
  });
  const tags = new Set(events.docs.map((event) => event.tag));
  for (const tag of tags) {
    revalidateTag(tag, { expire: 0 });
  }
  if (events.docs.length > 0) {
    await cms.delete({
      collection: "cache-events",
      overrideAccess: true,
      where: { id: { in: events.docs.map((event) => event.id) } },
    });
  }
  return { drained: events.docs.length, remaining: events.hasNextPage };
}

export async function drainContentEvents() {
  return await runContentDeliveries({
    deliveries: contentDeliveries,
    expireCache: drainInvalidations,
    reportFailure: async (failure) => {
      const cms = await getCms();
      cms.logger.error({
        err: failure.cause,
        msg: "CMS search delivery failed; pending events will be retried",
      });
    },
  });
}

export async function deliverInvalidations() {
  try {
    await drainContentEvents();
  } catch (error) {
    const cms = await getCms();
    cms.logger.error({
      err: error,
      msg: "CMS content delivery failed; committed events will be retried",
    });
  }
}
