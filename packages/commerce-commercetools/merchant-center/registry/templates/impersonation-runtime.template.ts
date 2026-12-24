import { makeImpersonationHttpHandler } from "@repo/auth-contract/impersonation-http";
/*{% echo imports %}*/
import { impersonationLayer } from "@repo/auth/impersonation";
import { authUsersLayer } from "@repo/auth/users";
import { merchantCenterImpersonationAuthenticationLayer } from "@repo/commerce-provider/merchant-center/impersonation";
import { Layer } from "effect";

const transport = makeImpersonationHttpHandler({
  authentication: merchantCenterImpersonationAuthenticationLayer,
  basePath: "/impersonation",
  services: Layer.mergeAll(impersonationLayer, authUsersLayer),
});
export const impersonationHttpHandler = transport.handler;
