/*{% echo imports %}*/
import { HttpApi, OpenApi } from "effect/http-api";

export class AdminApi extends HttpApi.make("admin")
  .addHttpApi(/*{% echo slots.apis | replace: ', ', ').addHttpApi(' %}*/)
  .annotateMerge(
    OpenApi.annotations({ title: "Admin API", version: "1.0.0" })
  ) {}
