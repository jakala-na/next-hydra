import { NextIntlClientProvider } from "@repo/i18n";
import messages from "@repo/i18n/messages/en-US.json";
import { Schema } from "effect";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { AddToCartAction } from "./add-to-cart";
import { CartButtonClient } from "./cart-button";
import { CartProvider } from "./cart-context";
import type { ChangeCartItemsQuantityAction } from "./change-cart-items-quantity";
import { CartPublicState } from "./public-state";
import type { CartPublicStateEncoded } from "./public-state";
import type { RemoveCartItemAction } from "./remove-cart-item";

const roots: ReturnType<typeof createRoot>[] = [];
const cartState = (quantity: number): CartPublicState =>
  Schema.decodeUnknownSync(CartPublicState)({
    cart: {
      checkoutDetails: {},
      id: "cart-1",
      lineItems:
        quantity === 0
          ? []
          : [
              {
                id: "line-1",
                quantity,
                unitPrice: { centAmount: 1500, currencyCode: "USD" },
                variant: {
                  id: "variant-1",
                  images: [],
                  name: "Test product",
                  productId: "product-1",
                },
              },
            ],
      status: "active",
      storeKey: "store-1",
      totalLineItemQuantity: quantity,
      totalPrice: { centAmount: 1500 * quantity, currencyCode: "USD" },
    },
    violations: [],
  });

const makeActions = () => ({
  addToCart: vi.fn<AddToCartAction>(
    async () =>
      await Promise.resolve({ _tag: "Success", success: cartState(2) })
  ),
  changeCartItemsQuantity: vi.fn<ChangeCartItemsQuantityAction>(
    async () =>
      await Promise.resolve({ _tag: "Success", success: cartState(1) })
  ),
  removeCartItem: vi.fn<RemoveCartItemAction>(
    async () =>
      await Promise.resolve({ _tag: "Success", success: cartState(0) })
  ),
});

function button(selector: string): HTMLButtonElement {
  const element = document.querySelector<HTMLButtonElement>(selector);
  if (element === null) {
    throw new Error(`Expected cart button ${selector}`);
  }
  return element;
}

async function mountCart(actions: ReturnType<typeof makeActions>) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const render = async (state: CartPublicStateEncoded) => {
    const promise = Promise.resolve(state);
    await act(async () => {
      root.render(
        <NextIntlClientProvider
          locale="en-US"
          messages={messages}
          timeZone="UTC"
          formats={{
            number: {
              wholeMoneyWithCurrency: {
                maximumFractionDigits: 0,
                minimumFractionDigits: 0,
                style: "currency",
              },
            },
          }}
        >
          <CartProvider actions={actions} cartPromise={promise}>
            <Suspense fallback={<span>Loading cart</span>}>
              <CartButtonClient />
            </Suspense>
          </CartProvider>
        </NextIntlClientProvider>
      );
      await promise;
    });
  };
  await render(cartState(2));
  act(() => {
    button('[aria-label="Open cart"]').click();
  });
  return render;
}

describe("Connected cart presentation", () => {
  beforeAll(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  });
  afterEach(() => {
    act(() => {
      for (const root of roots.splice(0)) {
        root.unmount();
      }
    });
    document.body.replaceChildren();
    vi.clearAllMocks();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("renders commerce state through design-system props and updates after a successful removal", async () => {
    const actions = makeActions();
    await mountCart(actions);
    expect(
      document.querySelector<HTMLElement>(
        '[data-commerce-money="cart-subtotal"]'
      )?.dataset.minorAmount
    ).toBe("3000");
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Test product"
    );
    await act(async () => {
      button("[data-cart-line-item] button").click();
      await Promise.resolve();
    });
    expect(actions.removeCartItem).toHaveBeenCalledWith({
      lineItemId: "line-1",
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Your cart is empty"
    );
  });

  it("keeps the current cart when a removal returns a domain failure", async () => {
    const actions = makeActions();
    actions.removeCartItem.mockResolvedValue({
      _tag: "Failure",
      failure: {
        _tag: "CartProviderFailure",
        operation: "removeLineItem",
        reason: "unavailable",
      },
    });
    await mountCart(actions);
    await act(async () => {
      button("[data-cart-line-item] button").click();
      await Promise.resolve();
    });
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Test product"
    );
    expect(button('[aria-label="Open cart"]').textContent).toBe("2");
  });

  it("replaces client cart state when the server supplies a fresh cart promise", async () => {
    const render = await mountCart(makeActions());
    await render(cartState(0));
    expect(document.querySelector("[data-cart-line-item]")).toBeNull();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
      "Your cart is empty"
    );
    expect(button('[aria-label="Open cart"]').textContent).toBe("");
  });
});
