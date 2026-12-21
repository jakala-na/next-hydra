/*{% echo imports %}*/
import { OpenApi } from "effect/http-api";

import { StorefrontApi } from "@/lib/storefront-api";

const document = OpenApi.fromApi(StorefrontApi);
export const GET = () => Response.json(document);
