import { GRAPHQL_POST } from "@payloadcms/next/routes";

import config from "../config";
import { withContentDelivery } from "../lib/invalidate";

const handler = GRAPHQL_POST(config);
export async function POST(request: Request) {
  return await withContentDelivery(async () => await handler(request));
}
