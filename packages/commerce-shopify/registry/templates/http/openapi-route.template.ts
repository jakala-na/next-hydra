/*{% echo imports %}*/
import { ShopifyCommerceHttpApi } from "@repo/commerce-provider/http/api";
import { OpenApi } from "effect/http-api";

const document = OpenApi.fromApi(ShopifyCommerceHttpApi);
export const GET = () => Response.json(document);
