/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";
import { authUsersLayer } from "@repo/auth/users";
import { customerAccountKeys } from "@repo/commerce-provider/customer-account/keys";
import { makeShopifyHttpHandler } from "@repo/commerce-provider/http/runtime";
import { keys } from "@repo/commerce-provider/keys";

/*{% if enabled.permissionAdapter %}*/
import {
  findOrderDetail as companyDetail,
  listOrders as companyOrders,
} from "@repo/commerce-b2b/orders/programs";
/*{% else %}*/
import {
  findOrderDetail as personalDetail,
  listOrders as personalOrders,
} from "@repo/commerce-b2c/orders/programs";
/*{% endif %}*/

const commerceHttp = makeShopifyHttpHandler({
  authUsersLayer,
  authenticationLayer: accessTokenVerifierLayer(),
  customerEnvironment: customerAccountKeys(),
  /*{% if enabled.permissionAdapter %}*/
  mode: "b2b",
  /*{% else %}*/
  /*{% echo 'mode: "b2c",' %}*/
  /*{% endif %}*/
  orderPrograms: {
    /*{% if enabled.permissionAdapter %}*/
    company: { findOrderDetail: companyDetail, listOrders: companyOrders },
    /*{% else %}*/
    personal: { findOrderDetail: personalDetail, listOrders: personalOrders },
    /*{% endif %}*/
  },
  /*{% if enabled.permissionAdapter %}*/
  permissionAdapterLayer: {/*{{ slots.permissionAdapter }}*/},
  /*{% endif %}*/
  storefrontEnvironment: keys(),
});

export const GET = async (request: Request) =>
  await commerceHttp.handler(request);
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
