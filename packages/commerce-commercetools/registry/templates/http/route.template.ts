/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";
import { makeCommerceHttpHandler } from "@repo/commerce-provider/http/runtime";

import {
  CommerceBaseApp,
  orderPrograms,
  purchasingMode,
} from "@/lib/http-commerce";

const commerceHttp = makeCommerceHttpHandler({
  authenticationLayer: accessTokenVerifierLayer(),
  basePath: "/api/commerce",
  commerceApp: CommerceBaseApp,
  orderPrograms,
  /*{% if enabled.permissionAdapter %}*/
  permissionAdapterLayer: {/*{{ slots.permissionAdapter }}*/},
  /*{% endif %}*/
  purchasingMode,
});

export const GET = async (request: Request) =>
  await commerceHttp.handler(request);
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
