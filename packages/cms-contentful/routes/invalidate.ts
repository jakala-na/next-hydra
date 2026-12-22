import { timingSafeEqual } from "node:crypto";

import {
  invalidationRoute,
  readAll,
  readDeliveryPage,
} from "@repo/cms-core/invalidation";
import { revalidateTag } from "next/cache";
import { z } from "zod";

import { webhookKeys } from "../keys";
import type { WebhookKeys } from "../keys";
import { queryTags } from "../lib/cache-tags";

const link = z.object({ sys: z.object({ id: z.string().min(1) }) });
const event = z.object({
  fields: z.record(z.unknown()).optional(),
  sys: z.object({
    contentType: link.optional(),
    environment: link,
    id: z.string().regex(/^[\w-]{1,64}$/u),
    space: link,
  }),
});
const page = z.object({
  items: z.array(link),
  total: z.number().int().nonnegative(),
});

export function contentfulInvalidation(
  env: WebhookKeys,
  expire: (tag: string) => void
) {
  const space = env.CONTENTFUL_SPACE_ID;
  const environment = env.CONTENTFUL_ENVIRONMENT ?? "master";
  return invalidationRoute({
    expire,
    provider: "contentful",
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
        selectors: asset ? [] : queryTags(type, fields?.path),
      };
    },
    verify: () => {
      const secret = env.CMS_WEBHOOK_SECRET;
      if (!secret || secret.length < 32) {
        return;
      }
      return (headers) => {
        const incoming = Buffer.from(headers["x-cms-webhook-secret"] ?? "");
        const key = Buffer.from(secret);
        return incoming.length === key.length && timingSafeEqual(incoming, key);
      };
    },
  });
}
export async function POST(request: Request) {
  const handle = contentfulInvalidation(webhookKeys(), (tag) => {
    revalidateTag(tag, { expire: 0 });
  });
  return await handle(request);
}
