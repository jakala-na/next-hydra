import { GRAPHQL_POST } from "@payloadcms/next/routes";

import config from "../config";
import { deliverInvalidations } from "../lib/invalidate";

const handler = GRAPHQL_POST(config);
export async function POST(request: Request) {
  const response = await handler(request);
  if (response.ok) {
    await deliverInvalidations();
  }
  return response;
}
