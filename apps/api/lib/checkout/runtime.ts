import { apiAuthenticationLayer } from "../auth/runtime";
import { commerceApp } from "../commerce/runtime";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Builds an HTTP handler, not a service.
import { makeCheckoutHttpHandler } from "./http";

const checkoutHttpDependencies = {
  authenticationLayer: apiAuthenticationLayer,
  commerceApp,
};

const checkoutHttp = makeCheckoutHttpHandler(checkoutHttpDependencies);

export const checkoutHttpHandler = checkoutHttp.handler;
