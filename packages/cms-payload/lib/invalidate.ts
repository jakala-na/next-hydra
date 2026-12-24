/* oxlint-disable no-await-in-loop -- Committed deliveries run after cache expiration in order. */
import { isCmsPagePath } from "@repo/cms-core/routing";
import { internalPaths } from "@repo/i18n/routing";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";

import { getCms } from "../client";
import { contentDeliveries } from "../extensions";
import { changeTags } from "./cache-tags";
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
  const changes = events.docs.map((event) => {
    const paths = z.array(z.string()).safeParse(event.paths);
    return paths.success
      ? { tag: event.tag, paths: paths.data.filter(isCmsPagePath) }
      : { tag: "cms", paths: [] };
  });
  for (const tag of new Set(changes.flatMap(changeTags))) {
    revalidateTag(tag, { expire: 0 });
  }
  const paths = new Set(
    changes.flatMap((change) => change.paths.flatMap(internalPaths))
  );
  for (const path of paths) {
    revalidatePath(path);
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
