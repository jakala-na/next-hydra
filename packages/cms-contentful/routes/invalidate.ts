import {
  invalidationRoute,
  readAll,
  readDeliveryPage,
} from "@repo/cms-core/invalidation";
import type {
  RevalidationOperations,
  VerifyEvent,
} from "@repo/cms-core/invalidation";
import { internalPaths } from "@repo/i18n/routing";
import { revalidatePath, revalidateTag } from "next/cache";
import { z } from "zod";

import { webhookKeys } from "../keys";
import type { WebhookKeys } from "../keys";
import { resourceId } from "../lib/fields";
import { withSignedDelivery } from "../lib/signed-webhook";

const link = z.object({ sys: z.object({ id: z.string().min(1) }) });
const event = z.object({
  fields: z.record(z.unknown()).optional(),
  sys: z.object({
    contentType: link.optional(),
    environment: link,
    id: resourceId,
    space: link,
  }),
});
const page = z.object({
  items: z.array(link),
  total: z.number().int().nonnegative(),
});

function queryChanges(type: string | undefined, path: unknown) {
  if (type === "landingPage" || type === "article") {
    const localized = z.record(z.unknown()).safeParse(path).data;
    return { paths: Object.values(localized ?? {}), selectors: ["sitemap"] };
  }
  // Removal events can omit contentType. The sitemap has no entry tags.
  if (!type) {
    return { selectors: ["sitemap"] };
  }
  if (type === "navigation") {
    return { selectors: ["menu"] };
  }
  return { selectors: type === "announcement" ? ["announcement"] : [] };
}

function receiver(
  env: WebhookKeys,
  operations: RevalidationOperations,
  verify: VerifyEvent
) {
  const space = env.CONTENTFUL_SPACE_ID;
  const environment = env.CONTENTFUL_ENVIRONMENT ?? "master";
  return invalidationRoute({
    internalPaths,
    operations,
    publication: (payload, headers) => {
      const topic =
        /^ContentManagement\.(?<kind>Entry|Asset)\.(?<action>publish|unpublish|delete)$/u.exec(
          headers.get("x-contentful-topic") ?? ""
        );
      const { sys, fields } = event.parse(payload);
      if (
        !topic ||
        !space ||
        sys.space.sys.id !== space ||
        sys.environment.sys.id !== environment
      ) {
        return;
      }
      const asset = topic.groups?.kind === "Asset";
      const type = sys.contentType?.sys.id;
      return {
        id: sys.id,
        kind: asset ? "asset" : "entry",
        parents: async () => {
          if (topic.groups?.action !== "publish") {
            return [];
          }
          const token = env.CONTENTFUL_DELIVERY_TOKEN;
          if (!token) {
            throw new Error("Missing delivery token");
          }
          return await readAll(async (skip) => {
            const url = new URL(
              `https://cdn.contentful.com/spaces/${encodeURIComponent(space)}/environments/${encodeURIComponent(environment)}/entries`
            );
            url.search = new URLSearchParams({
              [asset ? "links_to_asset" : "links_to_entry"]: sys.id,
              include: "0",
              limit: "100",
              locale: "*",
              select: "sys.id",
              skip: String(skip),
            }).toString();
            const result = await readDeliveryPage(
              url,
              { authorization: `Bearer ${token}` },
              page
            );
            return {
              items: result.items.map((x) => x.sys.id),
              total: result.total,
            };
          });
        },
        ...(asset ? { selectors: [] } : queryChanges(type, fields?.path)),
      };
    },
    verify: () => verify,
  });
}

export function contentfulInvalidation(
  env: WebhookKeys,
  operations: RevalidationOperations
) {
  return async (request: Request) =>
    await withSignedDelivery(
      env.CONTENTFUL_WEBHOOK_SIGNING_SECRET,
      async (verify) => await receiver(env, operations, verify)(request)
    );
}

export async function POST(request: Request) {
  const handle = contentfulInvalidation(webhookKeys(), {
    revalidatePath,
    revalidateTag,
  });
  return await handle(request);
}
