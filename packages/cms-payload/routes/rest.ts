import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from "@payloadcms/next/routes";

import config from "../config";
import { withSearchDelivery } from "../lib/search-delivery";

type Handler = ReturnType<typeof REST_POST>;
const withDelivery =
  (handler: Handler): Handler =>
  async (request, context) =>
    await withSearchDelivery(async () => await handler(request, context));

export const GET = REST_GET(config);
export const OPTIONS = REST_OPTIONS(config);
export const POST = withDelivery(REST_POST(config));
export const PATCH = withDelivery(REST_PATCH(config));
export const PUT = withDelivery(REST_PUT(config));
export const DELETE = withDelivery(REST_DELETE(config));
