import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect, Redacted } from "effect";

import { ShopifyCustomerAccounts } from "../customer-account/accounts";
// oxlint-disable-next-line anti-slop-effect/no-service-constructor-imports -- Provider-owned product Layer composition.
import { productDiscoveryLayerWith } from "../product";

export const companyProductDiscoveryLayer = productDiscoveryLayerWith(
  Effect.gen(function* () {
    const { principal } = yield* CommerceContext;
    const accounts = yield* ShopifyCustomerAccounts;
    const identity = yield* accounts.read.pipe(Effect.orDie);
    if (
      principal._tag !== "CustomerCommercePrincipal" ||
      !identity?.accessToken ||
      identity.customer.id !== principal.customerId ||
      identity.authUserId !== principal.authUserId
    ) {
      return yield* Effect.die(
        "A verified Shopify company buyer is required for this catalog"
      );
    }
    return {
      companyLocationId: principal.businessUnitId,
      customerAccessToken: Redacted.value(identity.accessToken),
    };
  })
);
