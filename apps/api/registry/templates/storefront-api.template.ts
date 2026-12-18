/*{% echo imports %}*/
import { HttpApi, OpenApi } from "effect/http-api";

export class StorefrontApi extends HttpApi.make("storefront")
  .addHttpApi(/*{% echo slots.apis | replace: ', ', ').addHttpApi(' %}*/)
  .annotateMerge(
    OpenApi.annotations({ title: "Storefront API", version: "1.0.0" })
  ) {}
