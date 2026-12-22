import { verifyRequest } from "@contentful/node-apps-toolkit/requests";
import {
  invalidationRoute,
  readAll,
  readDeliveryPage,
} from "@repo/cms-core/invalidation";
import type { VerifyEvent } from "@repo/cms-core/invalidation";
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

const lifetimeSeconds = 60;
const futureSkewMs = 5000;

// The SDK checks age. Also bound future timestamps and require the topic used
// for routing to be covered by the signature.
function signedDelivery(
  secret: string | undefined,
  request: Request,
  body: Buffer
) {
  const headers = Object.fromEntries(request.headers);
  const timestamp = headers["x-contentful-timestamp"] ?? "";
  const signature = headers["x-contentful-signature"];
  const signed = new Set(headers["x-contentful-signed-headers"]?.split(","));
  const url = new URL(request.url);
  if (
    !secret ||
    !/^[0-9a-zA-Z+/=_-]{64}$/u.test(secret) ||
    !signature ||
    !/^\d{13}$/u.test(timestamp) ||
    Number(timestamp) > Date.now() + futureSkewMs ||
    !signed.has("x-contentful-timestamp") ||
    !signed.has("x-contentful-signed-headers") ||
    !signed.has("x-contentful-topic") ||
    !headers["x-contentful-topic"] ||
    request.method !== "POST" ||
    !verifyRequest(
      secret,
      {
        body: body.toString("utf-8"),
        headers,
        method: request.method,
        path: url.pathname + url.search,
      },
      lifetimeSeconds
    )
  ) {
    return;
  }
  return { expires: Number(timestamp) + lifetimeSeconds * 1000, signature };
}

// A warm instance can suppress immediate duplicates as well as stale requests.
// Keep the check and reservation synchronous, and allow retries after failures.
const deliveries = new Map<string, number>();
function reserve(signature: string, expires: number) {
  const now = Date.now();
  for (const [key, until] of deliveries) {
    if (until <= now) {
      deliveries.delete(key);
    }
  }
  if (deliveries.has(signature)) {
    return "duplicate";
  }
  if (deliveries.size >= 4096) {
    return "busy";
  }
  deliveries.set(signature, expires);
  return "reserved";
}

function receiver(
  env: WebhookKeys,
  expire: (tag: string) => void,
  verify: VerifyEvent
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
    verify: () => verify,
  });
}

export function contentfulInvalidation(
  env: WebhookKeys,
  expire: (tag: string) => void
) {
  return async (request: Request) => {
    let claimed: string | undefined;
    let busy = false;
    const post = receiver(env, expire, (incoming, body) => {
      const delivery = signedDelivery(
        env.CONTENTFUL_WEBHOOK_SIGNING_SECRET,
        incoming,
        body
      );
      if (!delivery) {
        return false;
      }
      const status = reserve(delivery.signature, delivery.expires);
      if (status !== "reserved") {
        busy = status === "busy";
        return false;
      }
      claimed = delivery.signature;
      return true;
    });
    const response = await post(request);
    if (claimed && !response.ok) {
      deliveries.delete(claimed);
    }
    return busy ? new Response(null, { status: 503 }) : response;
  };
}

export async function POST(request: Request) {
  const handle = contentfulInvalidation(webhookKeys(), (tag) => {
    revalidateTag(tag, { expire: 0 });
  });
  return await handle(request);
}
