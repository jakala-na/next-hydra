/*{% echo imports %}*/
import { RegistrationHttpApi } from "@repo/company-registration/http/registration-api";
import { HttpApi, OpenApi } from "effect/http-api";
export class ApplicationHttpApi extends HttpApi.make("application-api")
  .addHttpApi(RegistrationHttpApi)
  /*{% if enabled.checkout %}*/ .addHttpApi(
    /*{% echo slots.checkout %}*/
  ) /*{% endif %}*/
  /*{% if enabled.addressBook %}*/ .addHttpApi(
    /*{% echo slots.addressBook %}*/
  ) /*{% endif %}*/
  /*{% if enabled.commerce %}*/ .addHttpApi(
    /*{% echo slots.commerce %}*/
  ) /*{% endif %}*/
  .annotateMerge(
    OpenApi.annotations({ title: "Application API", version: "1.0.0" })
  ) {}
export const applicationOpenApi = OpenApi.fromApi(ApplicationHttpApi);
