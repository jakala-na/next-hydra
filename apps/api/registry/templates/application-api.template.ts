/*{% echo imports %}*/
import { HttpRouter } from "effect/http";
import { HttpApi, HttpApiScalar, OpenApi } from "effect/http-api";

import { AdminApi } from "./admin-api";
import { StorefrontApi } from "./storefront-api";

export class ApplicationHttpApi extends HttpApi.make("application-api")
  .addHttpApi(StorefrontApi)
  .addHttpApi(AdminApi)
  .annotateMerge(
    OpenApi.annotations({ title: "Application API", version: "1.0.0" })
  ) {}
export const applicationOpenApi = OpenApi.fromApi(ApplicationHttpApi);

const docs = HttpRouter.toWebHandler(
  HttpApiScalar.layer(ApplicationHttpApi, {
    path: "/docs",
    scalar: {
      showOperationId: true,
    },
  }),
  { disableLogger: true }
);

export const applicationApiDocsHandler = async (request: Request) =>
  await docs.handler(request);
