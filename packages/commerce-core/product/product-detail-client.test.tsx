import type { ChangeCartDiscountCodeAction } from "@repo/commerce-core/cart/change-cart-discount-code";
import { NextIntlClientProvider } from "@repo/i18n";
import messages from "@repo/i18n/messages/en-US.json";
import { Schema } from "effect";
import { act } from "react";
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

import type { AddToCartAction } from "../cart/add-to-cart";
import { CartProvider, useCart, useCartState } from "../cart/cart-context";
import type { ChangeCartItemsQuantityAction } from "../cart/change-cart-items-quantity";
import { CartPublicState } from "../cart/public-state";
import type { RemoveCartItemAction } from "../cart/remove-cart-item";
import type {
  ProductDetailPresentation,
  ProductDetailVariantPresentation,
} from "./presentation";
import { CommerceProductDetail } from "./product-detail-client";

const roots: ReturnType<typeof createRoot>[] = [];
const cartState = Schema.decodeSync(CartPublicState)({
  cart: {
    checkoutDetails: {},
    id: "cart-1",
    lineItems: [],
    status: "active",
    storeKey: "store-1",
    totalLineItemQuantity: 0,
    totalPrice: { centAmount: 0, currencyCode: "USD" },
  },
  violations: [],
});
const variant = (
  value: string,
  label: string,
  price: number
): ProductDetailVariantPresentation => ({
  currencyCode: "USD",
  id: value,
  isInStock: true,
  label,
  options: [],
  price,
  value,
});
const product = (productId: string): ProductDetailPresentation => ({
  availableForSale: true,
  defaultImage: "/test-product.png",
  defaultVariantId: "1",
  productId,
  title: productId,
  variantLabel: "Size",
  variants: [variant("1", "Small", 10), variant("2", "Large", 20)],
});

function CartState() {
  const { isOpen } = useCartState();
  const { currencyCode } = useCart();
  return <output data-cart-open={isOpen} data-cart-currency={currencyCode} />;
}

function button(text: string): HTMLButtonElement {
  const element = [...document.querySelectorAll("button")].find(
    (candidate) =>
      candidate.textContent === text ||
      candidate.getAttribute("aria-label") === text
  );
  if (element === undefined) {
    throw new Error(`Missing button: ${text}`);
  }
  return element;
}

function mount(addToCart: AddToCartAction) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  const cartPromise = Promise.resolve(null);
  const actions = {
    addToCart,
    changeCartDiscountCode: vi.fn<ChangeCartDiscountCodeAction>(
      async () =>
        await Promise.resolve({
          _tag: "Success" as const,
          success: cartState,
        })
    ),
    changeCartItemsQuantity: vi
      .fn<ChangeCartItemsQuantityAction>()
      .mockResolvedValue({
        _tag: "Success",
        success: cartState,
      }),
    removeCartItem: vi.fn<RemoveCartItemAction>().mockResolvedValue({
      _tag: "Success",
      success: cartState,
    }),
  };
  return (next: ProductDetailPresentation) => {
    act(() => {
      root.render(
        <NextIntlClientProvider
          locale="en-US"
          messages={messages}
          timeZone="UTC"
          formats={{
            number: { wholeMoneyWithCurrency: { style: "currency" } },
          }}
        >
          <CartProvider actions={actions} cartPromise={cartPromise}>
            <CommerceProductDetail {...next} />
            <CartState />
          </CartProvider>
        </NextIntlClientProvider>
      );
    });
  };
}

describe("Product detail cart actions", () => {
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
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("resets the variant and quantity for a different product even when variant IDs overlap", async () => {
    const addToCart = vi.fn<AddToCartAction>().mockResolvedValue({
      _tag: "Success",
      success: cartState,
    });
    const render = mount(addToCart);
    render(product("first-product"));
    act(() => {
      button("Large").click();
    });
    act(() => {
      button("Increase quantity").click();
    });
    render(product("second-product"));

    expect(
      document.querySelector('[role="radio"][data-state="checked"]')?.id
    ).toBe("1");
    expect(
      document.querySelector<HTMLInputElement>('[aria-label="Quantity"]')?.value
    ).toBe("1");
    await act(async () => {
      button("Add to Cart").click();
      await Promise.resolve();
    });
    expect(addToCart).toHaveBeenCalledWith({
      quantity: 1,
      variantId: "1",
    });
    expect(document.querySelector("output")?.dataset.cartOpen).toBe("true");
  });

  it("retains a cart currency outside the bundled locale defaults", async () => {
    const state = Schema.decodeSync(CartPublicState)({
      cart: {
        checkoutDetails: {},
        id: "cart-cad",
        lineItems: [],
        status: "active",
        storeKey: "canada",
        totalLineItemQuantity: 0,
        totalPrice: { centAmount: 0, currencyCode: "CAD" },
      },
      violations: [],
    });
    const addToCart = vi
      .fn<AddToCartAction>()
      .mockResolvedValue({ _tag: "Success", success: state });
    mount(addToCart)(product("canadian-product"));
    await act(async () => {
      button("Add to Cart").click();
      await Promise.resolve();
    });
    expect(document.querySelector("output")?.dataset.cartCurrency).toBe("CAD");
  });

  it("keeps the cart closed when adding the selected variant fails", async () => {
    const addToCart = vi.fn<AddToCartAction>().mockResolvedValue({
      _tag: "Failure",
      failure: {
        _tag: "CartProviderFailure",
        operation: "addItem",
        reason: "unavailable",
      },
    });
    mount(addToCart)(product("product"));
    await act(async () => {
      button("Add to Cart").click();
      await Promise.resolve();
    });
    expect(addToCart).toHaveBeenCalledOnce();
    expect(document.querySelector("output")?.dataset.cartOpen).toBe("false");
  });

  it("uses the catalog default if a refresh removes the selected Shopify variant", async () => {
    const addToCart = vi.fn<AddToCartAction>().mockResolvedValue({
      _tag: "Success",
      success: cartState,
    });
    const render = mount(addToCart);
    const original = product("gid://shopify/Product/1");
    const first = variant("gid://shopify/ProductVariant/1", "Small", 10);
    const second = variant("gid://shopify/ProductVariant/2", "Large", 20);
    const replacement = variant(
      "gid://shopify/ProductVariant/3",
      "Replacement",
      30
    );
    render({
      ...original,
      defaultVariantId: first.value,
      variants: [first, second],
    });
    act(() => {
      button("Large").click();
    });
    render({
      ...original,
      defaultVariantId: replacement.value,
      variants: [first, replacement],
    });

    expect(
      document.querySelector('[role="radio"][data-state="checked"]')?.id
    ).toBe(replacement.id);
    await act(async () => {
      button("Add to Cart").click();
      await Promise.resolve();
    });
    expect(addToCart).toHaveBeenCalledWith({
      quantity: 1,
      variantId: replacement.value,
    });
  });
});
