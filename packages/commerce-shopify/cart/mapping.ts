import { createHash } from "node:crypto";

import { CartSnapshot } from "@repo/commerce-core/domain/cart-snapshot";
import type { Store } from "@repo/commerce-core/store";
import { Schema } from "effect";

import { mapMoney } from "../client/schema";
import { optionSummary } from "../product/attributes";
import { storefrontContext } from "../store";
import type { ShopifyCart } from "./schema";

/** The public correlation identity is never the credential-bearing Shopify cart ID. */
export const publicCartId = (id: string) =>
  createHash("sha256").update(id).digest("hex");
export const mapCart = (
  cart: ShopifyCart,
  store: Store,
  customerId?: string,
  companyLocationId?: string
) => {
  if (
    cart.storeAttribution?.value !== store.storeKey ||
    cart.buyerIdentity.purchasingCompany?.location.id !== companyLocationId ||
    cart.buyerIdentity.countryCode !== storefrontContext(store).country ||
    (cart.buyerIdentity.customer?.id ?? undefined) !== customerId
  ) {
    throw new Error(
      "Shopify cart does not match the buyer and selling context"
    );
  }
  return Schema.decodeSync(CartSnapshot)({
    buyingContext: companyLocationId
      ? { businessUnitId: companyLocationId }
      : undefined,
    checkoutDetails: {},
    customerId,
    id: publicCartId(cart.id),
    lineItems: cart.lines.nodes.map((line) => ({
      id: line.id,
      quantity: line.quantity,
      totalPrice: mapMoney(line.cost.totalAmount, store),
      unitPrice: mapMoney(line.cost.amountPerQuantity, store),
      variant: {
        id: line.merchandise.id,
        images: line.merchandise.image
          ? [
              {
                altText: line.merchandise.image.altText ?? undefined,
                url: line.merchandise.image.url,
              },
            ]
          : [],
        name: line.merchandise.product.title,
        productId: line.merchandise.product.id,
        sku:
          line.merchandise.sku === ""
            ? undefined
            : (line.merchandise.sku ?? undefined),
        summaryAttribute: optionSummary(line.merchandise.selectedOptions),
      },
    })),
    status: "active",
    storeKey: cart.storeAttribution.value,
    totalLineItemQuantity: cart.totalQuantity,
    totalPrice: mapMoney(cart.cost.totalAmount, store),
  });
};
