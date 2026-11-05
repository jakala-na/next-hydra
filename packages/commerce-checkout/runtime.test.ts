import { companyCommerceContextLayer } from "@repo/commerce-b2b/commerce-context";
import { companyAddressBookLayerMemory } from "@repo/commerce-b2b/testing/address-book";
import {
  CartId,
  LineItemId,
  PositiveCartQuantity,
  ProductId,
  VariantId,
} from "@repo/commerce-core/domain/cart";
import {
  CommerceBusinessUnitId,
  CommerceBusinessUnitKey,
  CommerceBusinessUnitLabel,
  CommerceBusinessUnitMembership,
  CommerceCustomerId,
} from "@repo/commerce-core/domain/commerce-account";
import {
  AnonymousCommerceContextRequest,
  AuthUserId,
  CustomerCommerceContextRequest,
} from "@repo/commerce-core/domain/commerce-request-context";
import type { CurrentCartCookie } from "@repo/commerce-core/lib/current-cart/cookie";
import { ProductDiscovery } from "@repo/commerce-core/product/product-discovery";
import type { CommerceRequestInput } from "@repo/commerce-core/runtime/commerce-request";
import { makeCommerceBaseApp } from "@repo/commerce-core/runtime/make-commerce-base-app";
import { AddressBook } from "@repo/commerce-core/services/address-book";
import { CartPolicies } from "@repo/commerce-core/services/cart-policies";
import { Carts } from "@repo/commerce-core/services/carts";
import { CommerceAccounts } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceBuyerAccounts } from "@repo/commerce-core/services/commerce-buyer-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { DeliveryPlanning } from "@repo/commerce-core/services/delivery-planning";
import { Orders } from "@repo/commerce-core/services/orders";
import {
  CommerceLocale,
  resolveStore,
  StoreKey,
} from "@repo/commerce-core/store";
import { CheckoutPayments } from "@repo/payments";
import { Effect, Layer, ManagedRuntime, Option } from "effect";
import { describe, expect, it, vi } from "vitest";

import { CheckoutPolicies } from "./checkout-policy";
import { CheckoutSession } from "./checkout-session";
import type {
  AddressBookRequestServices,
  CommerceRequestServices,
} from "./runtime";
import { makeCheckoutApp } from "./runtime";

const authUserId = AuthUserId.make("auth-user-1");
const customerId = CommerceCustomerId.make("customer-1");
const store = resolveStore({ locale: CommerceLocale.make("en-US") });
const membership = (id: string, label: string) =>
  new CommerceBusinessUnitMembership({
    businessUnitId: CommerceBusinessUnitId.make(id),
    businessUnitKey: CommerceBusinessUnitKey.make(`${id}-key`),
    businessUnitLabel: CommerceBusinessUnitLabel.make(label),
    roles: ["admin", "buyer"],
  });
const cart = (id: string, businessUnitId: string) => ({
  buyingContext: {
    businessUnitId: CommerceBusinessUnitId.make(businessUnitId),
  },
  checkoutDetails: {},
  id: CartId.make(id),
  lineItems: [
    {
      id: LineItemId.make(`line-${id}`),
      quantity: 1,
      totalPrice: { centAmount: 1000, currencyCode: "USD" },
      unitPrice: { centAmount: 1000, currencyCode: "USD" },
      variant: {
        id: VariantId.make(`variant-${id}`),
        images: [],
        name: `Product ${id}`,
        productId: ProductId.make(`product-${id}`),
      },
    },
  ],
  status: "active" as const,
  storeKey: StoreKey.make("default-store"),
  totalLineItemQuantity: 1,
  totalPrice: { centAmount: 1000, currencyCode: "USD" },
});

const makeCookie = () => {
  const clear = vi.fn<CurrentCartCookie["clear"]>(() => Effect.void);
  const set = vi.fn<CurrentCartCookie["set"]>(() => Effect.void);
  return {
    adapter: { clear, set } satisfies CurrentCartCookie,
    clear,
    set,
  };
};

const anonymousRequest = (
  cookie: CurrentCartCookie,
  anonymousCartId?: CartId
): CommerceRequestInput => ({
  context:
    anonymousCartId === undefined
      ? new AnonymousCommerceContextRequest({ store })
      : new AnonymousCommerceContextRequest({ anonymousCartId, store }),
  currentCartCookie: cookie,
});

const customerRequest = (
  cookie: CurrentCartCookie,
  businessUnitId?: CommerceBusinessUnitId
): CommerceRequestInput => ({
  context:
    businessUnitId === undefined
      ? new CustomerCommerceContextRequest({ authUserId, store })
      : new CustomerCommerceContextRequest({
          authUserId,
          businessUnitId,
          store,
        }),
  currentCartCookie: cookie,
});

const makeApp = (
  addressBookLayer = companyAddressBookLayerMemory(),
  onStableLayerBuild?: () => void,
  commerceContextLayer = companyCommerceContextLayer
) => {
  const cartsLayer = Carts.layerMemory({
    carts: [
      cart("cart-business-unit-1", "business-unit-1"),
      cart("cart-business-unit-2", "business-unit-2"),
    ],
  });

  const commerce = makeCommerceBaseApp({
    commerceContextLayer,
    currentCartLayer: (request) => CurrentCart.layer(request.currentCartCookie),
    layer: Layer.mergeAll(
      CartPolicies.layer,
      onStableLayerBuild === undefined
        ? cartsLayer
        : Layer.mergeAll(
            cartsLayer,
            Layer.effectDiscard(Effect.sync(onStableLayerBuild))
          ),
      CommerceBuyerAccounts.layerFromAccounts.pipe(
        Layer.provideMerge(
          CommerceAccounts.layerMemoryFrom({
            businessUnitMemberships: [
              {
                customerId,
                membership: membership("business-unit-1", "Business Unit One"),
                storeKey: StoreKey.make("default-store"),
              },
              {
                customerId,
                membership: membership("business-unit-2", "Business Unit Two"),
                storeKey: StoreKey.make("default-store"),
              },
            ],
            customers: [{ authUserId, customerId }],
          })
        )
      )
    ),
    productDiscoveryLayer: ProductDiscovery.testLayer(),
  });

  return makeCheckoutApp({
    addressBookLayer,
    checkoutPaymentsLayer: CheckoutPayments.unavailableLayer,
    checkoutPoliciesLayer: CheckoutPolicies.layer,
    commerce,
    deliveryPlanningLayer: DeliveryPlanning.emptyLayer,
    ordersLayer: Orders.layerMemory(),
  });
};

const run = async <A, E>(
  app: ReturnType<typeof makeApp>,
  request: CommerceRequestInput,
  program: Effect.Effect<A, E, CommerceRequestServices>
) =>
  await Effect.runPromise(
    program.pipe(app.provide(request), Effect.provide(app.layer))
  );

const runAddressBook = async <A, E>(
  app: ReturnType<typeof makeApp>,
  request: CustomerCommerceContextRequest,
  program: Effect.Effect<A, E, AddressBookRequestServices>
) =>
  await Effect.runPromise(
    program.pipe(app.provideAddressBook(request), Effect.provide(app.layer))
  );

describe("CommerceApp composition", () => {
  it("constructs its service graph lazily", async () => {
    const constructed = vi.fn<() => void>();
    const addressBookLayer = Layer.effect(
      AddressBook,
      Effect.sync(() => {
        constructed();
        return AddressBook.of({
          change: () => Effect.die("Address changes are not used in this test"),
          get: () => Effect.die("not used"),
          list: () => Effect.succeed([]),
          save: () => Effect.die("not used"),
        });
      })
    );
    const cookie = makeCookie();
    const app = makeApp(addressBookLayer);
    const program = Effect.void.pipe(
      app.provide(anonymousRequest(cookie.adapter)),
      Effect.provide(app.layer)
    );

    expect(constructed).not.toHaveBeenCalled();
    await Effect.runPromise(program);
    expect(constructed).toHaveBeenCalledOnce();
  });

  it("uses the application's context resolver for checkout and Address Book requests", async () => {
    const resolveContext = vi.fn<typeof companyCommerceContextLayer>(
      companyCommerceContextLayer
    );
    const app = makeApp(
      companyAddressBookLayerMemory(),
      undefined,
      resolveContext
    );
    const request = customerRequest(
      makeCookie().adapter,
      CommerceBusinessUnitId.make("business-unit-2")
    );
    await run(app, request, CommerceContext);
    await runAddressBook(
      app,
      new CustomerCommerceContextRequest({ authUserId, store }),
      CommerceContext
    );

    expect(resolveContext).toHaveBeenCalledTimes(2);
    expect(resolveContext).toHaveBeenNthCalledWith(1, request.context);
    expect(resolveContext).toHaveBeenNthCalledWith(
      2,
      new CustomerCommerceContextRequest({ authUserId, store })
    );
  });

  it("uses the Business Unit selected by the request adapter", async () => {
    const cookie = makeCookie();
    const app = makeApp();
    const principal = await run(
      app,
      customerRequest(
        cookie.adapter,
        CommerceBusinessUnitId.make("business-unit-2")
      ),
      CommerceContext.companyPrincipal()
    );

    expect(principal.businessUnitId).toBe("business-unit-2");
  });

  it("provides Address Book from authenticated Commerce Context without a Cart adapter", async () => {
    const app = makeApp();
    const principal = await runAddressBook(
      app,
      new CustomerCommerceContextRequest({
        authUserId,
        businessUnitId: CommerceBusinessUnitId.make("business-unit-2"),
        store,
      }),
      Effect.gen(function* () {
        yield* AddressBook.list();
        return yield* CommerceContext.companyPrincipal();
      })
    );

    expect(principal.businessUnitId).toBe("business-unit-2");
  });

  it("shares one request context across Cart and Checkout", async () => {
    const cookie = makeCookie();
    const app = makeApp();
    const result = await run(
      app,
      customerRequest(
        cookie.adapter,
        CommerceBusinessUnitId.make("business-unit-2")
      ),
      Effect.gen(function* () {
        const current = Option.getOrThrow(yield* CurrentCart.get());
        const checkout = yield* CheckoutSession.getCurrent();
        return {
          cartId: current.cart.id,
          checkoutCartId: checkout.cart.id,
        };
      })
    );

    expect(result).toStrictEqual({
      cartId: "cart-business-unit-2",
      checkoutCartId: "cart-business-unit-2",
    });
  });

  it("uses the request adapter to persist a new anonymous Cart", async () => {
    const cookie = makeCookie();

    const app = makeApp();
    await run(
      app,
      anonymousRequest(cookie.adapter),
      CurrentCart.addItem({
        quantity: PositiveCartQuantity.make(1),
        variantId: VariantId.make("variant-1"),
      }).pipe(Effect.exit)
    );

    expect(cookie.set).toHaveBeenCalledExactlyOnceWith("cart-3");
  });

  it("uses the request adapter to clear an unavailable anonymous Cart", async () => {
    const cookie = makeCookie();
    const app = makeApp();
    const current = await run(
      app,
      anonymousRequest(cookie.adapter, CartId.make("missing-cart")),
      CurrentCart.get()
    );

    expect(Option.isNone(current)).toBeTruthy();
    expect(cookie.clear).toHaveBeenCalledOnce();
  });

  it("constructs request-scoped services independently from each input", async () => {
    const app = makeApp();
    const anonymousCookie = makeCookie();
    const customerCookie = makeCookie();
    const anonymous = await run(
      app,
      anonymousRequest(anonymousCookie.adapter),
      CommerceContext
    );
    const customer = await run(
      app,
      customerRequest(customerCookie.adapter),
      CommerceContext
    );

    expect(anonymous.principal._tag).toBe("AnonymousCommercePrincipal");
    expect(customer.principal._tag).toBe("CustomerCommercePrincipal");
  });

  it("builds stable services once for multiple request provisions", async () => {
    const stableLayerBuilt = vi.fn<() => void>();
    const app = makeApp(companyAddressBookLayerMemory(), stableLayerBuilt);
    const runtime = ManagedRuntime.make(app.layer);

    try {
      await runtime.runPromise(
        CommerceContext.pipe(
          app.provide(anonymousRequest(makeCookie().adapter))
        )
      );
      await runtime.runPromise(
        CommerceContext.pipe(app.provide(customerRequest(makeCookie().adapter)))
      );

      expect(stableLayerBuilt).toHaveBeenCalledOnce();
    } finally {
      await runtime.dispose();
    }
  });
});
