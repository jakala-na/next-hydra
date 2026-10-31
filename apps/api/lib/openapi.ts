import { CheckoutHttpApi } from "@repo/commerce-checkout/http/checkout-api";
import { AddressBookHttpApi } from "@repo/commerce-core/http/address-book-api";
import { CommercetoolsCommerceHttpApi } from "@repo/commerce-provider/http/api";
import { RegistrationHttpApi } from "@repo/company-registration/http/registration-api";
import { HttpApi, OpenApi } from "effect/http-api";

export class ApplicationHttpApi extends HttpApi.make("application-api")
  .addHttpApi(CommercetoolsCommerceHttpApi)
  .addHttpApi(AddressBookHttpApi)
  .addHttpApi(CheckoutHttpApi)
  .addHttpApi(RegistrationHttpApi)
  .annotateMerge(
    OpenApi.annotations({
      title: "Application API",
      version: "1.0.0",
    })
  ) {}

export const applicationOpenApi = OpenApi.fromApi(ApplicationHttpApi);
