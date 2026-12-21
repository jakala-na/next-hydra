import { describe, expect, it } from "@effect/vitest";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceBusinessUnitLabel,
  CommerceBusinessUnitMembership,
  CommerceCustomerId,
  CommerceCustomerProfile,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AnonymousCommerceContextRequest,
  AuthUserId,
  CustomerCommerceContextRequest,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CommerceLocale, Store, StoreKey } from "@repo/commerce-core/store";
import { Effect, Layer, Redacted } from "effect";

import { companyCommerceContextLayer } from "./commerce-context";

const customerId = CommerceCustomerId.make("customer-1");
const store = new Store({
  currency: "USD",
  locale: CommerceLocale.make("en-US"),
  storeKey: StoreKey.make("default-store"),
});
const authUserId = AuthUserId.make("user-1");
const businessUnit = new CommerceBusinessUnitMembership({
  businessUnitId: CommerceBusinessUnitId.make("business-unit-1"),
  businessUnitKey: CommerceBusinessUnitKey.make("business-unit-key-1"),
  businessUnitLabel: CommerceBusinessUnitLabel.make("Business Unit One"),
  roles: ["admin", "buyer"],
});
const customerRequest = new CustomerCommerceContextRequest({
  authUserId,
  store,
});
const customerProfile = new CommerceCustomerProfile({
  customerId,
  email: Redacted.make("buyer@example.com", { label: "email" }),
  firstName: Redacted.make("Hydra", { label: "personName" }),
  lastName: Redacted.make("Buyer", { label: "personName" }),
});

const provideCommerceContext = <A, E>(
  program: Effect.Effect<A, E, CommerceContext>,
  request:
    | AnonymousCommerceContextRequest
    | CustomerCommerceContextRequest = customerRequest,
  memberships: readonly CommerceBusinessUnitMembership[] = [businessUnit]
) =>
  program.pipe(
    Effect.provide(
      companyCommerceContextLayer(request).pipe(
        Layer.provide(
          CommerceAccounts.layerMemoryFrom({
            businessUnitMemberships: memberships.map((membership) => ({
              customerId,
              membership,
              storeKey: store.storeKey,
            })),
            customerProfiles: [customerProfile],
            customers: [{ authUserId, customerId }],
          })
        )
      )
    )
  );

describe(CommerceContext, () => {
  it.effect("owns the current customer and profile", () =>
    provideCommerceContext(
      Effect.gen(function* () {
        expect(yield* CommerceContext.companyPrincipal()).toStrictEqual(
          new CustomerCommercePrincipal({
            authUserId,
            businessUnitId: businessUnit.businessUnitId,
            businessUnitKey: businessUnit.businessUnitKey,
            customerId,
            roles: ["admin", "buyer"],
          })
        );
        expect(yield* CommerceContext.customerProfile()).toStrictEqual(
          customerProfile
        );
        const context = yield* CommerceContext;
        expect(context.store).toStrictEqual(store);
      })
    )
  );

  it.effect("reports that an anonymous request has no current customer", () =>
    provideCommerceContext(
      Effect.gen(function* () {
        const customerError = yield* Effect.flip(
          CommerceContext.companyPrincipal()
        );
        expect(customerError).toMatchObject({
          _tag: "CommerceRequestContextNotFound",
          reason: "noPrincipal",
        });

        const profileError = yield* Effect.flip(
          CommerceContext.customerProfile()
        );
        expect(profileError).toMatchObject({
          _tag: "CommerceRequestContextNotFound",
          reason: "noPrincipal",
        });
      }),
      new AnonymousCommerceContextRequest({ store })
    )
  );

  it.effect("uses an explicitly selected Business Unit", () => {
    const selected = new CommerceBusinessUnitMembership({
      businessUnitId: CommerceBusinessUnitId.make("business-unit-2"),
      businessUnitKey: CommerceBusinessUnitKey.make("business-unit-key-2"),
      businessUnitLabel: CommerceBusinessUnitLabel.make("Business Unit Two"),
      roles: ["buyer", "approver"],
    });

    return provideCommerceContext(
      Effect.gen(function* () {
        const customerPrincipal = yield* CommerceContext.companyPrincipal();
        expect(customerPrincipal.businessUnitId).toBe(selected.businessUnitId);
        expect(customerPrincipal.roles).toStrictEqual(["buyer", "approver"]);
      }),
      new CustomerCommerceContextRequest({
        authUserId,
        businessUnitId: selected.businessUnitId,
        store,
      }),
      [businessUnit, selected]
    );
  });

  it.effect("rejects a selected Business Unit that is not eligible", () =>
    provideCommerceContext(
      CommerceContext.companyPrincipal(),
      new CustomerCommerceContextRequest({
        authUserId,
        businessUnitId: CommerceBusinessUnitId.make("business-unit-2"),
        store,
      })
    ).pipe(
      Effect.flip,
      Effect.tap((error) =>
        Effect.sync(() => {
          expect(error).toMatchObject({
            _tag: "CommerceRequestContextNotFound",
            reason: "noBuyingContext",
          });
        })
      )
    )
  );

  it.effect(
    "selects the first eligible Business Unit when none is requested",
    () => {
      const second = new CommerceBusinessUnitMembership({
        businessUnitId: CommerceBusinessUnitId.make("business-unit-2"),
        businessUnitKey: CommerceBusinessUnitKey.make("business-unit-key-2"),
        businessUnitLabel: CommerceBusinessUnitLabel.make("Business Unit Two"),
        roles: ["buyer", "approver"],
      });

      return provideCommerceContext(
        Effect.gen(function* () {
          const customerPrincipal = yield* CommerceContext.companyPrincipal();
          expect(customerPrincipal.businessUnitId).toBe(
            businessUnit.businessUnitId
          );
        }),
        customerRequest,
        [businessUnit, second]
      );
    }
  );

  it.effect("requires at least one eligible Business Unit", () =>
    Effect.void.pipe(
      Effect.provide(
        companyCommerceContextLayer(customerRequest).pipe(
          Layer.provide(
            CommerceAccounts.layerMemoryFrom({
              customers: [{ authUserId, customerId }],
            })
          )
        )
      ),
      Effect.flip,
      Effect.tap((error) => {
        expect(error).toMatchObject({
          _tag: "CommerceRequestContextNotFound",
          reason: "noBuyingContext",
        });
        return Effect.void;
      })
    )
  );
});
