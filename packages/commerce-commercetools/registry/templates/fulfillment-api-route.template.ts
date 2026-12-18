/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";
import { makeCommercetoolsFulfillmentLayer } from "@repo/commerce-provider/fulfillment/http";

export const fulfillmentHttp = makeCommercetoolsFulfillmentLayer(
  accessTokenVerifierLayer({ configPrefix: "ADMIN" })
);
