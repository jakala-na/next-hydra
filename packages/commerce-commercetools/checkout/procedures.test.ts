/* oxlint-disable unicorn/prefer-structured-clone -- These assertions exercise the actual JSON wire format, not object cloning. */
import { ActionClient, ActionMiddleware } from "@repo/actions";
import { NextRequestApi } from "@repo/actions/next-request";
import type { NextCookieSetOptions } from "@repo/actions/next-request";
import {
  CartId,
  LineItemId,
  ProductId,
  VariantId,
} from "@repo/commerce-core/domain/cart";
import {
  CartPolicyFailure,
  CartProviderFailure,
  CurrentCartSelectionConflict,
} from "@repo/commerce-core/domain/cart-errors";
import type { CurrentCartState } from "@repo/commerce-core/domain/cart-snapshot";
import {
  AnonymousCommercePrincipal,
  CommerceRequestContextNotFound,
} from "@repo/commerce-core/domain/commerce-request-context";
import type { CommercePrincipal } from "@repo/commerce-core/domain/commerce-request-context";
import { CurrencyCode } from "@repo/commerce-core/domain/money";
import { CommerceAccountUnavailable } from "@repo/commerce-core/services/commerce-accounts";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { CurrentCart } from "@repo/commerce-core/services/current-cart";
import { CommerceLocale, resolveStore } from "@repo/commerce-core/store";
import { Effect, Layer, ManagedRuntime, Option, Result, Schema } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CommercetoolsCheckoutClient } from "./client";
import { makeCheckoutProcedures } from "./procedures";
import { findCheckoutReceipt, CHECKOUT_ORDER_ACCESS_COOKIE } from "./requests";
import {
  CheckoutActionResult,
  CheckoutCompletionResult,
  CheckoutSessionOutcomeUnknown,
  CheckoutUnavailable,
} from "./schema";

const store = resolveStore({ locale: CommerceLocale.make("en-US") });
const session = {
  expiryAt: "2099-01-01T00:00:00Z",
  projectKey: "project",
  region: "us-central1.gcp",
  sessionId: "session-1",
};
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
const providerCart = {
  cartState: "Active" as const,
  id: "cart-1",
  lineItems: [{ id: "line-1" }],
  shippingMode: "Single" as const,
  store: { key: store.storeKey, typeId: "store" as const },
};
const providerOrder = {
  cart: { id: "cart-1", typeId: "cart" as const },
  id: "order-1",
  paymentState: "Paid" as const,
  store: providerCart.store,
  totalPrice: { ...money, fractionDigits: 2, type: "centPrecision" as const },
};
const unused = () => Effect.die(new Error("Unexpected operation"));
const runtimes: { readonly dispose: () => Promise<void> }[] = [];

const setup = ({
  buyer = new AnonymousCommercePrincipal({
    anonymousCartId: CartId.make("cart-1"),
  }),
  current = Effect.succeed(Option.some(state)),
  createSession = () => Effect.succeed(session),
  order = () => Effect.succeed(providerOrder),
  requestError,
  cookieValues = new Map<string, string>(),
}: {
  readonly buyer?: CommercePrincipal;
  readonly current?: ReturnType<(typeof CurrentCart.Service)["get"]>;
  readonly createSession?: (typeof CommercetoolsCheckoutClient.Service)["createSession"];
  readonly order?: (typeof CommercetoolsCheckoutClient.Service)["order"];
  readonly requestError?:
    | CommerceRequestContextNotFound
    | CommerceAccountUnavailable;
  readonly cookieValues?: Map<string, string>;
} = {}) => {
  const writes: {
    readonly name: string;
    readonly options: NextCookieSetOptions | undefined;
  }[] = [];
  const lifecycle: string[] = [];
  const forget = vi.fn<(typeof CurrentCart.Service)["forgetCart"]>(() =>
    Effect.sync(() => {
      lifecycle.push("forget");
      cookieValues.delete("cart");
    })
  );
  const create =
    vi.fn<(typeof CommercetoolsCheckoutClient.Service)["createSession"]>(
      createSession
    );
  const readOrder =
    vi.fn<(typeof CommercetoolsCheckoutClient.Service)["order"]>(order);
  const contextLayer = Layer.succeed(
    CommerceContext,
    CommerceContext.of({
      customerPrincipal: unused,
      customerProfile: unused,
      principal: buyer,
      store,
    })
  );
  const currentLayer = Layer.succeed(
    CurrentCart,
    CurrentCart.of({
      addItem: unused,
      clearPaymentOptions: unused,
      forgetCart: forget,
      get: () => current,
      removeLineItem: unused,
      saveContact: unused,
      saveDeliveryDetails: unused,
      savePaymentOptions: unused,
      saveShippingOptions: unused,
      setLineItemQuantity: unused,
    })
  );
  const requestLayer = Layer.merge(contextLayer, currentLayer);
  const stable = Layer.mergeAll(
    Layer.succeed(
      CommercetoolsCheckoutClient,
      CommercetoolsCheckoutClient.of({
        cart: () => Effect.succeed(providerCart),
        createSession: create,
        order: readOrder,
      })
    ),
    Layer.succeed(
      NextRequestApi,
      NextRequestApi.of({
        connect: () => Effect.void,
        getCookies: () =>
          Effect.succeed({
            delete: (name) => {
              cookieValues.delete(name);
            },
            get: (name) => {
              const value = cookieValues.get(name);
              return value === undefined ? undefined : { value };
            },
            set: (name, value, options) => {
              cookieValues.set(name, value);
              writes.push({ name, options });
              lifecycle.push("grant");
            },
          }),
        getLocale: () => Effect.succeed("en-US"),
      })
    )
  );
  const runtime = ManagedRuntime.make(stable);
  runtimes.push(runtime);
  const acquire = vi.fn<
    () => Layer.Layer<
      CommerceContext | CurrentCart,
      CommerceRequestContextNotFound | CommerceAccountUnavailable
    >
  >(() =>
    requestError === undefined
      ? requestLayer
      : Layer.effectContext(Effect.fail(requestError))
  );
  const actions = ActionClient.make(runtime)
    .use(
      ActionMiddleware.context(() =>
        Effect.succeed({ locale: "en-US" as const })
      )
    )
    .provide(acquire);
  const procedures = makeCheckoutProcedures(actions);
  return {
    acquire,
    complete: procedures.complete.toAction(),
    cookieValues,
    create,
    forget,
    lifecycle,
    readOrder,
    receipt: async (id: string) =>
      await runtime.runPromise(
        findCheckoutReceipt(id).pipe(Effect.provide(requestLayer))
      ),
    start: procedures.start.toFormAction({
      getFailureMessage: (error) => error._tag,
    }),
    writes,
  };
};

describe("Commercetools Checkout Action boundary", () => {
  afterEach(async () => {
    await Promise.all(
      runtimes.splice(0).map(async (runtime) => {
        await runtime.dispose();
      })
    );
  });

  it("returns a serializable authorized Session and ignores browser-supplied cart/customer IDs", async () => {
    const test = setup();
    const form = new FormData();
    form.set("cartId", "foreign");
    form.set("customerId", "foreign");
    const result = await test.start(null, form);
    expect(
      Schema.decodeUnknownSync(CheckoutActionResult)(
        JSON.parse(JSON.stringify(result))
      )
    ).toSatisfy(Result.isSuccess);
    expect(result).toEqual({ _tag: "Success", success: session });
    expect(test.create).toHaveBeenCalledExactlyOnceWith("cart-1");
  });

  it.each([
    {
      error: new CommerceRequestContextNotFound({
        message: "private context",
        reason: "noCustomerMapping",
      }),
      recovery: "refresh",
    },
    {
      error: new CommerceAccountUnavailable({
        cause: new Error("provider-secret"),
        message: "private account",
      }),
      recovery: "retry",
    },
  ])(
    "preserves $error._tag and removes request diagnostics",
    async ({ error, recovery }) => {
      const test = setup({ requestError: error });
      const result = await test.start(null, new FormData());
      const encoded = JSON.stringify(result);
      expect(
        Schema.decodeUnknownSync(CheckoutActionResult)(JSON.parse(encoded))
      ).toSatisfy(Result.isFailure);
      expect(result).toMatchObject({
        _tag: "Failure",
        failure: { error: { _tag: error._tag, recovery } },
      });
      expect(encoded).not.toMatch(/private|provider-secret|"cause"/u);
      expect(test.create).not.toHaveBeenCalled();
    }
  );

  it("preserves an ambiguous Session outcome without retrying the mutation", async () => {
    const test = setup({
      createSession: () =>
        Effect.fail(
          CheckoutSessionOutcomeUnknown.make({
            message: "Session creation could not be confirmed.",
          })
        ),
    });
    const result = await test.start(null, new FormData());
    expect(
      Schema.decodeUnknownSync(CheckoutActionResult)(
        JSON.parse(JSON.stringify(result))
      )
    ).toSatisfy(Result.isFailure);
    expect(result).toMatchObject({
      failure: {
        error: {
          _tag: "CommercetoolsCheckoutSessionOutcomeUnknown",
          recovery: "refresh",
        },
      },
    });
    expect(test.create).toHaveBeenCalledOnce();
  });

  it("removes private Cart causes while retaining an expected availability failure", async () => {
    const test = setup({
      current: Effect.fail(
        new CartProviderFailure({
          cause: new Error("provider-secret"),
          operation: "findById",
          reason: "unavailable",
        })
      ),
    });
    const result = await test.start(null, new FormData());
    expect(result).toMatchObject({
      failure: {
        error: {
          _tag: "CartProviderFailure",
          operation: "findById",
          reason: "unavailable",
          recovery: "retry",
        },
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/provider-secret|"cause"/u);
  });

  it("retains a CurrentCart selection conflict", async () => {
    const test = setup({
      current: Effect.fail(
        new CurrentCartSelectionConflict({
          cartIds: [CartId.make("cart-1"), CartId.make("cart-2")],
        })
      ),
    });
    await expect(test.start(null, new FormData())).resolves.toMatchObject({
      failure: {
        error: {
          _tag: "CurrentCartSelectionConflict",
          cartIds: ["cart-1", "cart-2"],
        },
      },
    });
  });

  it.each([
    new CartProviderFailure({
      cause: new Error("invalid-provider"),
      operation: "findById",
      reason: "unexpectedResponse",
    }),
    new CartPolicyFailure({ cause: new Error("invalid-policy") }),
  ])(
    "rejects defects rather than inventing a retryable failure",
    async (error) => {
      const test = setup({ current: Effect.fail(error) });
      await expect(test.start(null, new FormData())).rejects.toThrow(
        "Action CommercetoolsCheckout.start failed."
      );
      expect(test.create).not.toHaveBeenCalled();
    }
  );

  it("rejects invalid completion input before acquiring context, reading Orders or writing cookies", async () => {
    const test = setup();
    await expect(test.complete({ orderId: "" })).resolves.toMatchObject({
      failure: { _tag: "InputInvalid" },
    });
    expect(test.acquire).not.toHaveBeenCalled();
    expect(test.readOrder).not.toHaveBeenCalled();
    expect(test.writes).toEqual([]);
    expect(test.forget).not.toHaveBeenCalled();
  });

  it("persists verified guest receipt access before clearing the cart and keeps it readable", async () => {
    const cookieValues = new Map([["cart", "cart-1"]]);
    const test = setup({ cookieValues });
    const result = await test.complete({ orderId: "order-1" });
    expect(
      Schema.decodeUnknownSync(CheckoutCompletionResult)(
        JSON.parse(JSON.stringify(result))
      )
    ).toSatisfy(Result.isSuccess);
    expect(result).toMatchObject({
      _tag: "Success",
      success: { id: "order-1", paymentStatus: "confirmed" },
    });
    expect(test.lifecycle).toEqual(["grant", "forget"]);
    expect(cookieValues.has("cart")).toBeFalsy();
    expect(test.writes[0]?.name).toBe(CHECKOUT_ORDER_ACCESS_COOKIE);
  });

  it("keeps a verified receipt readable after clearing the cart and does not clear a newer cart", async () => {
    const cookieValues = new Map([["cart", "cart-1"]]);
    const test = setup({ cookieValues });
    await test.complete({ orderId: "order-1" });
    const next = setup({
      buyer: new AnonymousCommercePrincipal({
        anonymousCartId: CartId.make("new-cart"),
      }),
      cookieValues,
    });
    await expect(next.receipt("order-1")).resolves.toMatchObject({
      id: "order-1",
    });
    await expect(next.complete({ orderId: "order-1" })).resolves.toMatchObject({
      _tag: "Success",
    });
    expect(next.forget).not.toHaveBeenCalled();
  });

  it("uses an HttpOnly receipt cookie", async () => {
    const test = setup();
    await test.complete({ orderId: "order-1" });
    expect(test.writes[0]?.options).toMatchObject({
      httpOnly: true,
      maxAge: 60 * 60 * 24 * 90,
      path: "/",
      sameSite: "lax",
    });
  });

  it.each([
    { cartId: "foreign-cart", orderId: "order-1", storeKey: store.storeKey },
    { cartId: "cart-1", orderId: "foreign-order", storeKey: store.storeKey },
    { cartId: "cart-1", orderId: "order-1", storeKey: "foreign-store" },
  ])("rejects an inconsistent guest receipt grant", async (grant) => {
    const test = setup({
      buyer: new AnonymousCommercePrincipal({}),
      cookieValues: new Map([
        [CHECKOUT_ORDER_ACCESS_COOKIE, JSON.stringify(grant)],
      ]),
    });
    await expect(test.receipt("order-1")).rejects.toThrow(
      "The order could not be found."
    );
    expect(test.forget).not.toHaveBeenCalled();
  });

  it("does not grant access or clear a cart for an unowned completion event", async () => {
    const test = setup({
      order: () =>
        Effect.succeed({
          ...providerOrder,
          cart: { id: "foreign-cart", typeId: "cart" },
        }),
    });
    await expect(test.complete({ orderId: "order-1" })).resolves.toMatchObject({
      failure: { _tag: "CommercetoolsCheckoutOrderNotFound" },
    });
    expect(test.writes).toEqual([]);
    expect(test.forget).not.toHaveBeenCalled();
  });

  it("does not clear the cart when authoritative Order verification is unavailable", async () => {
    const test = setup({
      order: () =>
        Effect.fail(
          CheckoutUnavailable.make({
            message: "Checkout is temporarily unavailable.",
          })
        ),
    });
    await expect(test.complete({ orderId: "order-1" })).resolves.toMatchObject({
      failure: { _tag: "CommercetoolsCheckoutUnavailable", recovery: "retry" },
    });
    expect(test.writes).toEqual([]);
    expect(test.forget).not.toHaveBeenCalled();
  });
});
