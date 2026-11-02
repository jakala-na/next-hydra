/*{% echo imports %}*/
import { accessTokenVerifierLayer } from "@repo/auth/access-token";
import { makeCommerceHttpHandler } from "@repo/commerce-provider/http/runtime";

import { CommerceBaseApp, orderPrograms } from "@/lib/app-runtime";

export const runtime = "nodejs";

const commerceHttp = makeCommerceHttpHandler({
  authenticationLayer: accessTokenVerifierLayer(),
  orderPrograms,
  commerceApp: CommerceBaseApp,
  basePath: "/api/commerce",
});

export const GET = async (request: Request) =>
  await commerceHttp.handler(request);
export const POST = GET;
export const PATCH = GET;
export const DELETE = GET;
