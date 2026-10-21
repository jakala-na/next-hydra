import { expect, it } from "@effect/vitest";
import {
  CartId,
  ProductId,
  VariantId,
  LineItemId,
} from "@repo/commerce-core/domain/cart";
import type { CurrentCartState } from "@repo/commerce-core/domain/cart-snapshot";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AnonymousCommercePrincipal,
  AuthUserId,
  B2CPurchasingPrincipal,
  CustomerCommercePrincipal,
} from "@repo/commerce-core/domain/commerce-request-context";
import type { CommercePrincipal } from "@repo/commerce-core/domain/commerce-request-context";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import { Effect, Layer, Option } from "effect";

import { CommercetoolsCheckoutClient } from "./client";
import type { CheckoutProviderCart, CheckoutProviderOrder } from "./client";
import { startCheckout, findCheckoutOrder } from "./programs";

const store = resolveStore({ locale: CommerceLocale.make("en-US") });
const principal = new B2CPurchasingPrincipal({
  authUserId: AuthUserId.make("user-1"),
  customerId: CommerceCustomerId.make("customer-1"),
});
const money = { centAmount: 1234, currencyCode: CurrencyCode.make("USD") };
const state: CurrentCartState = {
  cart: {
    checkoutDetails: {},
    id: CartId.make("cart-1"),
    lineItems: [
      {
        id: LineItemId.make("line-1"),
        quantity: 1,
        unitPrice: money,
        variant: {
          id: VariantId.make("1"),
          images: [],
          productId: ProductId.make("product-1"),
        },
      },
    ],
    status: "active",
    storeKey: store.storeKey,
    totalLineItemQuantity: 1,
    totalPrice: money,
  },
  violations: [],
};
const cart: CheckoutProviderCart = {
  cartState: "Active",
  customerId: "customer-1",
  id: "cart-1",
  lineItems: [{ id: "line-1" }],
  shippingMode: "Single",
  store: { key: store.storeKey, typeId: "store" },
};
const order: CheckoutProviderOrder = {
  cart: { id: "cart-1", typeId: "cart" },
  customerId: "customer-1",
  id: "order-1",
  store: cart.store,
  totalPrice: { ...money, fractionDigits: 2, type: "centPrecision" },
};
const session = {
  expiryAt: "2099-01-01T00:00:00Z",
  projectKey: "project",
  region: "us-central1.gcp",
  sessionId: "session-1",
};
const unused = () => Effect.die(new Error("Unexpected test operation"));

const setup = ({
  buyer = principal,
  current = Option.some(state),
  providerCart = cart,
  providerOrder = order,
}: {
  readonly buyer?: CommercePrincipal;
  readonly current?: Option.Option<CurrentCartState>;
  readonly providerCart?: CheckoutProviderCart;
  readonly providerOrder?: CheckoutProviderOrder;
} = {}) => {
  const sessions: string[] = [];
  const layer = Layer.mergeAll(
    Layer.succeed(
      CommerceContext,
      CommerceContext.of({
        customerPrincipal: unused,
        customerProfile: unused,
        principal: buyer,
        store,
      })
    ),
    Layer.succeed(
      CurrentCart,
      CurrentCart.of({
        addItem: unused,
        clearPaymentOptions: unused,
        forgetCart: unused,
        get: () => Effect.succeed(current),
        removeLineItem: unused,
        saveContact: unused,
        saveDeliveryDetails: unused,
        savePaymentOptions: unused,
        saveShippingOptions: unused,
        setLineItemQuantity: unused,
      })
    ),
    Layer.succeed(
      CommercetoolsCheckoutClient,
      CommercetoolsCheckoutClient.of({
        cart: () => Effect.succeed(providerCart),
        createSession: (id) =>
          Effect.sync(() => {
            sessions.push(id);
            return session;
          }),
        order: () => Effect.succeed(providerOrder),
      })
    )
  );
  return { layer, sessions };
};

it.effect("creates a session only for the server-resolved cart", () => {
  const test = setup();
  return Effect.gen(function* () {
    expect(yield* startCheckout()).toEqual(session);
    expect(test.sessions).toEqual(["cart-1"]);
  }).pipe(Effect.provide(test.layer));
});

for (const [name, providerCart] of [
  ["another customer", { ...cart, customerId: "other" }],
  ["another store", { ...cart, store: { key: "other", typeId: "store" } }],
  [
    "a company",
    { ...cart, businessUnit: { key: "company", typeId: "business-unit" } },
  ],
  ["multiple shipping", { ...cart, shippingMode: "Multiple" }],
  ["an inactive cart", { ...cart, cartState: "Ordered" }],
] as const) {
  it.effect(`does not start Checkout for ${name}`, () => {
    const test = setup({ providerCart });
    return Effect.gen(function* () {
      expect(yield* startCheckout().pipe(Effect.flip)).toHaveProperty(
        "_tag",
        "CommercetoolsCheckoutCartUnavailable"
      );
      expect(test.sessions).toEqual([]);
    }).pipe(Effect.provide(test.layer));
  });
}

for (const current of [
  Option.none<CurrentCartState>(),
  Option.some({ ...state, violations: [{ code: "unavailable", targets: [] }] }),
  Option.some({ ...state, cart: { ...state.cart, lineItems: [] } }),
]) {
  it.effect(
    "does not create sessions for a missing, empty or policy-blocked cart",
    () => {
      const test = setup({ current });
      return Effect.gen(function* () {
        expect(yield* startCheckout().pipe(Effect.flip)).toHaveProperty(
          "_tag",
          "CommercetoolsCheckoutCartUnavailable"
        );
        expect(test.sessions).toEqual([]);
      }).pipe(Effect.provide(test.layer));
    }
  );
}

it.effect("supports guests using the existing anonymous cart authority", () => {
  const test = setup({
    buyer: new AnonymousCommercePrincipal({
      anonymousCartId: CartId.make("cart-1"),
    }),
    providerCart: { ...cart, customerId: undefined },
    providerOrder: { ...order, customerId: undefined },
  });
  return Effect.gen(function* () {
    expect(yield* startCheckout()).toEqual(session);
    expect(yield* findCheckoutOrder("order-1")).toMatchObject({
      id: "order-1",
      paymentStatus: "pending",
    });
  }).pipe(Effect.provide(test.layer));
});

for (const [name, providerOrder, buyer] of [
  ["another customer", { ...order, customerId: "other" }, principal],
  [
    "another store",
    { ...order, store: { key: "other", typeId: "store" } },
    principal,
  ],
  [
    "a company",
    { ...order, businessUnit: { key: "company", typeId: "business-unit" } },
    principal,
  ],
  [
    "another guest cart",
    { ...order, cart: { id: "other", typeId: "cart" }, customerId: undefined },
    new AnonymousCommercePrincipal({ anonymousCartId: CartId.make("cart-1") }),
  ],
] as const) {
  it.effect(`does not expose receipts for ${name}`, () =>
    findCheckoutOrder("order-1").pipe(
      Effect.flip,
      Effect.tap((error) =>
        Effect.sync(() => {
          expect(error._tag).toBe("CommercetoolsCheckoutOrderNotFound");
        })
      ),
      Effect.provide(setup({ buyer, providerOrder }).layer)
    )
  );
}

for (const [paymentState, paymentStatus] of [
  ["Paid", "confirmed"],
  ["Failed", "failed"],
  ["Pending", "pending"],
] as const) {
  it.effect(
    `derives ${paymentStatus} from the server Order payment state`,
    () =>
      findCheckoutOrder("order-1").pipe(
        Effect.tap((receipt) =>
          Effect.sync(() => {
            expect(receipt.paymentStatus).toBe(paymentStatus);
          })
        ),
        Effect.provide(
          setup({ providerOrder: { ...order, paymentState } }).layer
        )
      )
  );
}

it.effect("rejects company purchasing instead of treating it as B2C", () => {
  const test = setup({
    buyer: new CustomerCommercePrincipal({
      authUserId: principal.authUserId,
      businessUnitId: CommerceBusinessUnitId.make("company"),
      businessUnitKey: CommerceBusinessUnitKey.make("company"),
      customerId: principal.customerId,
      roles: ["buyer"],
    }),
  });
  return Effect.gen(function* () {
    expect(yield* startCheckout().pipe(Effect.flip)).toHaveProperty(
      "_tag",
      "CommercetoolsCheckoutCartUnavailable"
    );
    expect(test.sessions).toEqual([]);
  }).pipe(Effect.provide(test.layer));
});
