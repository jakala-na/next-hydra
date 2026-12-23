import { verifyRequest } from "@contentful/node-apps-toolkit/requests";
import type { VerifyEvent } from "@repo/cms-core/invalidation";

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

export async function withSignedDelivery(
  secret: string | undefined,
  handle: (verify: VerifyEvent) => Promise<Response>
) {
  let claimed: string | undefined;
  let busy = false;
  let accepted = false;
  try {
    const response = await handle((request, body) => {
      const delivery = signedDelivery(secret, request, body);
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
    accepted = response.ok;
    return busy ? new Response(null, { status: 503 }) : response;
  } finally {
    if (claimed && !accepted) {
      deliveries.delete(claimed);
    }
  }
}
