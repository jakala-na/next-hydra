import { GRAPHQL_POST } from "@payloadcms/next/routes";

import config from "../config";
import { withSearchDelivery } from "../lib/search-delivery";

const handler = GRAPHQL_POST(config);
export async function POST(request: Request) {
  return await withSearchDelivery(async () => await handler(request));
}
