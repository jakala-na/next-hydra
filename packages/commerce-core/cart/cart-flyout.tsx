"use client";

import { CartFlyout as CartFlyoutView } from "@repo/design-system/components/commerce/blocks/cart-flyout";
import { Button } from "@repo/design-system/components/ui/button";
import { useFormatter, useTranslations } from "@repo/i18n";
import type { Route } from "next";
import Link from "next/link";

import { useCart } from "./cart-context";

// SAFETY: Locale routing resolves these storefront destinations at runtime.
const PRODUCTS_ROUTE = "/products" as Route;
// SAFETY: The generated Route union requires the locale-prefixed form of this destination.
const CHECKOUT_ROUTE = "/checkout" as Route;

export interface CartFlyoutLinks {
  readonly checkoutHref?: Route | null;
  readonly productsHref?: Route | null;
}

export function CartFlyout({
  checkoutHref = CHECKOUT_ROUTE,
  productsHref = PRODUCTS_ROUTE,
}: CartFlyoutLinks = {}) {
  const {
    items,
    totalItems,
    totalPrice,
    removeItem,
    updateQuantity,
    isOpen,
    closeCart,
    currencyCode,
  } = useCart();
  const format = useFormatter();
  const t = useTranslations("web.cart");
  const formatPrice = (price: number) =>
    format.number(price, "wholeMoneyWithCurrency", { currency: currencyCode });

  return (
    <CartFlyoutView
      items={items.map((item) => ({
        id: item.id,
        image: item.image,
        name: item.name,
        quantity: item.quantity,
        summary:
          item.summaryAttribute === undefined
            ? undefined
            : `${item.summaryAttribute.label}: ${item.summaryAttribute.value}`,
        totalPrice: formatPrice(item.price * item.quantity),
      }))}
      totalItems={totalItems}
      subtotal={
        <span
          data-commerce-money="cart-subtotal"
          data-currency={currencyCode}
          data-minor-amount={Math.round(totalPrice * 100)}
        >
          {formatPrice(totalPrice)}
        </span>
      }
      total={formatPrice(totalPrice)}
      isOpen={isOpen}
      onOpenChange={closeCart}
      onRemove={(id) => {
        void removeItem(id);
      }}
      onQuantityChange={(id, quantity) => {
        void updateQuantity(id, quantity);
      }}
      emptyAction={
        productsHref && (
          <Button onClick={closeCart} asChild>
            <Link href={productsHref}>{t("empty.actions.browseProducts")}</Link>
          </Button>
        )
      }
      actions={
        <>
          {checkoutHref && (
            <Button className="h-12 w-full" size="lg" asChild>
              <Link href={checkoutHref} onClick={closeCart}>
                {t("actions.checkout")}
              </Link>
            </Button>
          )}
          <Button
            variant="outline"
            className="w-full bg-transparent"
            onClick={closeCart}
          >
            {t("actions.continueShopping")}
          </Button>
        </>
      }
    />
  );
}
