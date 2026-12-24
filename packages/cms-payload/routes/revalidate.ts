import { timingSafeEqual } from "node:crypto";

import { drainContentEvents } from "../lib/invalidate";

export async function GET(request: Request) {
  const secret = process.env.CMS_REVALIDATION_SECRET || process.env.CRON_SECRET;
  const received = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const supplied = Buffer.from(received);
  const required = Buffer.from(expected);
  if (
    !secret ||
    supplied.length !== required.length ||
    !timingSafeEqual(supplied, required)
  ) {
    return new Response("Unauthorized", { status: 401 });
  }
  // Return normally even after an optional delivery fails: Next commits pending
  // tag expiration after this handler completes. An uncaught error aborts it.
  const result = await drainContentEvents();
  return Response.json(result, {
    status: result.search.some((delivery) => delivery.error) ? 503 : 200,
  });
}
