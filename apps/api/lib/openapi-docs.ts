import { HttpRouter } from "effect/http";
import { HttpApiScalar } from "effect/http-api";

import { ApplicationHttpApi } from "./openapi";

export const { handler: applicationApiDocsHandler } = HttpRouter.toWebHandler(
  HttpApiScalar.layer(ApplicationHttpApi, {
    path: "/docs",
    scalar: {
      showOperationId: true,
    },
  }),
  { disableLogger: true }
);
