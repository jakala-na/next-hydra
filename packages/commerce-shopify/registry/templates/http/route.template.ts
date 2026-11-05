/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";
import { authUsersLayer } from "@repo/auth/users";
import { customerAccountKeys } from "@repo/commerce-provider/customer-account/keys";
import { makeShopifyHttpHandler } from "@repo/commerce-provider/http/runtime";
import { keys } from "@repo/commerce-provider/keys";

import { purchasingMode, orderPrograms } from "@/lib/app-runtime";

const commerceHttp = makeShopifyHttpHandler({
  authenticationLayer: accessTokenVerifierLayer(),
  /*{% if enabled.permissionAdapter %}*/
  permissionAdapterLayer: {/*{{ slots.permissionAdapter }}*/},
  /*{% endif %}*/
  orderPrograms,
  authUsersLayer,
  mode: purchasingMode,
  customerEnvironment: customerAccountKeys(),
  storefrontEnvironment: keys(),
});

export const GET = async (request: Request) =>
  await commerceHttp.handler(request);
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
