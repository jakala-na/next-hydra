import {
  REST_DELETE,
  REST_GET,
  REST_OPTIONS,
  REST_PATCH,
  REST_POST,
  REST_PUT,
} from "@payloadcms/next/routes";

import config from "../config";
import { deliverInvalidations } from "../lib/invalidate";

type Handler = ReturnType<typeof REST_POST>;
const withInvalidation =
  (handler: Handler): Handler =>
  async (request, context) => {
    const response = await handler(request, context);
    if (response.ok) {
      await deliverInvalidations();
    }
    return response;
  };

export const GET = REST_GET(config);
export const OPTIONS = REST_OPTIONS(config);
export const POST = withInvalidation(REST_POST(config));
export const PATCH = withInvalidation(REST_PATCH(config));
export const PUT = withInvalidation(REST_PUT(config));
export const DELETE = withInvalidation(REST_DELETE(config));
