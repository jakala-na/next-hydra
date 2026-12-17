import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import {
  CommerceCustomerId,
  CommerceBusinessUnitId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AuthUserId,
  CustomerCommerceContextRequest,
} from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import { Effect, Layer } from "effect";
import { describe, expect, it } from "vitest";

import { makePurchasingCommerceContextLayer } from "../commerce-context/purchasing-context";

const purchasingCommerceContextLayer = makePurchasingCommerceContextLayer(
  companyCommerceContextLayer
);

const authUserId = AuthUserId.make("retail-user");
const customerId = CommerceCustomerId.make("retail-customer");
const store = resolveStore({ locale: CommerceLocale.make("en-US") });
const accounts = CommerceAccounts.layerMemoryFrom({
  customers: [{ authUserId, customerId }],
});

describe("blended purchasing composition", () => {
  it("lets a mapped customer without company membership use personal purchasing by default", async () => {
    const principal = await Effect.runPromise(
      CommerceContext.customerPrincipal().pipe(
        Effect.provide(
          purchasingCommerceContextLayer(
            new CustomerCommerceContextRequest({ authUserId, store })
          ).pipe(Layer.provide(accounts))
        )
      )
    );
    expect(principal._tag).toBe("B2CPurchasingPrincipal");
  });

  it("keeps an explicit unavailable company selection as an error", async () => {
    const failure = await Effect.runPromise(
      CommerceContext.pipe(
        Effect.provide(
          purchasingCommerceContextLayer(
            new CustomerCommerceContextRequest({
              authUserId,
              businessUnitId: CommerceBusinessUnitId.make("unavailable"),
              store,
            })
          ).pipe(Layer.provide(accounts))
        ),
        Effect.flip
      )
    );
    expect(failure).toMatchObject({ reason: "noBuyingContext" });
  });
});
