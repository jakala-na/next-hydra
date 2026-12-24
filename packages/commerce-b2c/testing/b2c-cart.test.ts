import { describe, expect, it } from "@effect/vitest";
import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import { b2cPurchasingContextLayer } from "@repo/commerce-b2c/commerce-context";
import {
  CartId,
  ProductId,
  VariantId,
  PositiveCartQuantity,
} from "@repo/commerce-core/domain/cart";
import type { CartSnapshot } from "@repo/commerce-core/domain/cart-snapshot";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceBusinessUnitLabel,
  CommerceBusinessUnitMembership,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AuthUserId,
  B2CPurchasingContextRequest,
  CustomerCommerceContextRequest,
} from "@repo/commerce-core/domain/commerce-request-context";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import { Carts } from "@repo/commerce-core/services/carts";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import {
  CommerceLocale,
  StoreKey,
  resolveStore,
} from "@repo/commerce-core/store";
import { Effect, Layer, Option } from "effect";

const store = resolveStore({ locale: CommerceLocale.make("en-US") });
const authUserId = AuthUserId.make("user-1");
const customerId = CommerceCustomerId.make("customer-1");
const businessUnitId = CommerceBusinessUnitId.make("company-1");
const accounts = CommerceAccounts.layerMemoryFrom({
  businessUnitMemberships: [
    {
      customerId,
      membership: new CommerceBusinessUnitMembership({
        businessUnitId,
        businessUnitKey: CommerceBusinessUnitKey.make("company-1"),
        businessUnitLabel: CommerceBusinessUnitLabel.make("Example Company"),
        roles: ["buyer"],
      }),
      storeKey: store.storeKey,
    },
  ],
  customers: [{ authUserId, customerId }],
});
const request = new B2CPurchasingContextRequest({ authUserId, store });
const cookie = {
  clear: () => Effect.die("Personal purchasing must not clear the guest cart"),
  set: () => Effect.die("Personal purchasing must not replace the guest cart"),
};
const cart = (id: string): CartSnapshot => ({
  checkoutDetails: {},
  id: CartId.make(id),
  lineItems: [],
  status: "active",
  storeKey: store.storeKey,
  totalLineItemQuantity: 0,
  totalPrice: { centAmount: 0, currencyCode: "USD" },
});
const merchandise = [
  {
    unitPrice: { centAmount: 1000, currencyCode: "USD" as const },
    variant: {
      id: VariantId.make("1"),
      images: [],
      productId: ProductId.make("product-1"),
    },
  },
];
const add = (quantity: number) =>
  CurrentCart.addItem({
    quantity: PositiveCartQuantity.make(quantity),
    variantId: VariantId.make("1"),
  });
const personal = CurrentCart.layer(cookie).pipe(
  Layer.provide(b2cPurchasingContextLayer(request)),
  Layer.provide(accounts),
  Layer.provide(CartPolicies.layer)
);
const company = CurrentCart.layer(cookie).pipe(
  Layer.provide(
    companyCommerceContextLayer(
      new CustomerCommerceContextRequest({ authUserId, store })
    )
  ),
  Layer.provide(accounts),
  Layer.provide(CartPolicies.layer)
);

describe("personal Current Cart", () => {
  it.effect(
    "isolates personal, company, other Customer and other Store carts",
    () =>
      Effect.gen(function* () {
        const found = yield* CurrentCart.get().pipe(Effect.provide(personal));
        expect(Option.getOrThrow(found).cart.id).toBe("personal");
      }).pipe(
        Effect.provide(
          Carts.layerMemory({
            carts: [
              cart("guest"),
              { ...cart("company"), buyingContext: { businessUnitId } },
              {
                ...cart("other-customer"),
                customerId: CommerceCustomerId.make("other"),
              },
              {
                ...cart("other-store"),
                customerId,
                storeKey: StoreKey.make("other-store"),
              },
              { ...cart("personal"), customerId },
            ],
          })
        )
      )
  );
  it.effect(
    "keeps personal and company cart contents when the buyer switches contexts",
    () =>
      Effect.gen(function* () {
        expect(
          (yield* add(2).pipe(Effect.provide(personal))).cart
            .totalLineItemQuantity
        ).toBe(2);
        expect(
          (yield* add(3).pipe(Effect.provide(company))).cart
            .totalLineItemQuantity
        ).toBe(3);
        expect(
          Option.getOrThrow(
            yield* CurrentCart.get().pipe(Effect.provide(personal))
          ).cart.totalLineItemQuantity
        ).toBe(2);
      }).pipe(Effect.provide(Carts.layerMemory({ merchandise })))
  );
  it.effect(
    "reports duplicate personal carts instead of silently selecting one",
    () =>
      CurrentCart.get().pipe(
        Effect.provide(
          personal.pipe(
            Layer.provide(
              Carts.layerMemory({
                carts: [
                  { ...cart("one"), customerId },
                  { ...cart("two"), customerId },
                ],
              })
            )
          )
        ),
        Effect.flip,
        Effect.map((error) => {
          expect(error).toMatchObject({
            _tag: "CurrentCartSelectionConflict",
            cartIds: ["one", "two"],
          });
          return error;
        })
      )
  );
  it.effect(
    "does not apply anonymous cart limits to an authenticated personal buyer",
    () =>
      Effect.gen(function* () {
        const state = yield* add(51).pipe(Effect.provide(personal));
        expect(state.violations).toStrictEqual([]);
      }).pipe(Effect.provide(Carts.layerMemory({ merchandise })))
  );
});
