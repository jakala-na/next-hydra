/*{% echo imports %}*/
import { OpenApi } from "effect/http-api";

import { AdminApi } from "@/lib/admin-api";

const document = OpenApi.fromApi(AdminApi);
export const GET = () => Response.json(document);
