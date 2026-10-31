"use client";

import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import { ProductDetail as ProductDetailView } from "@repo/design-system/components/commerce/blocks/product-detail";
import ProductVariant from "@repo/design-system/components/commerce/blocks/product-variants";
import type { VariantSelectionPayload } from "@repo/design-system/components/commerce/blocks/product-variants";
import { QuoteRequestDialog } from "@repo/design-system/components/quote-request-dialog";
import { useTranslations } from "@repo/i18n";
import { useCallback, useState } from "react";

import { useCart } from "../cart/cart-context";
import type { ProductDetailPresentation } from "./presentation";

function CommerceProductDetailContent({
  availableForSale,
  categoryName,
  defaultImage,
  defaultVariantId,
  description,
  title,
  variantLabel,
  variants,
}: ProductDetailPresentation) {
  const t = useTranslations("web.product");
  const { addItem } = useCart();
  const defaultVariant =
    variants.find((variant) => variant.value === defaultVariantId) ??
    variants[0];

  if (defaultVariant === undefined) {
    throw new Error(t("productHasNoVariants"));
  }

  const [selectedVariantId, setSelectedVariantId] = useState<string>(
    defaultVariant.value
  );
  const [quantity, setQuantity] = useState<number>(1);
  const [quoteDialogOpen, setQuoteDialogOpen] = useState(false);

  const handleVariantChange = useCallback(
    (value: string) => {
      setSelectedVariantId(value);
      const newVariant = variants.find((variant) => variant.value === value);
      const maxQuantity = newVariant?.availableQuantity;
      if (
        newVariant?.isInStock &&
        maxQuantity !== null &&
        maxQuantity !== undefined &&
        quantity > maxQuantity
      ) {
        setQuantity(Math.max(1, maxQuantity));
      }
    },
    [quantity, variants]
  );

  const handleAddToCart = useCallback(
    async (payload: VariantSelectionPayload) => {
      await addItem({
        quantity: payload.quantity,
        variantId: payload.variantId,
      });
    },
    [addItem]
  );

  const handleQuoteRequest = useCallback(() => {
    setQuoteDialogOpen(true);
  }, []);

  const selectedVariant =
    variants.find((variant) => variant.value === selectedVariantId) ??
    defaultVariant;

  return (
    <ArchitectureBoundary
      name="Product detail"
      description="Handles variant selection, quantity, cart actions, and quote requests in the browser."
      composition="client"
    >
      <ProductDetailView
        categoryName={categoryName}
        title={title}
        dialogs={
          <QuoteRequestDialog
            open={quoteDialogOpen}
            onOpenChange={setQuoteDialogOpen}
            product={title}
            variant={selectedVariant.label}
            price={selectedVariant.price}
            currencyCode={selectedVariant.currencyCode}
          />
        }
      >
        <ProductVariant
          title={title}
          description={description}
          badge={availableForSale ? "" : t("outOfStock")}
          defaultImage={defaultImage}
          initialVariant={defaultVariantId}
          variants={variants}
          variantLabel={variantLabel}
          selectedVariant={selectedVariant.value}
          onVariantChange={handleVariantChange}
          quantity={quantity}
          onQuantityChange={setQuantity}
          onAddToCart={(payload) => {
            void handleAddToCart(payload);
          }}
          onQuoteRequest={handleQuoteRequest}
        />
      </ProductDetailView>
    </ArchitectureBoundary>
  );
}

export function CommerceProductDetail(props: ProductDetailPresentation) {
  return <CommerceProductDetailContent key={props.productId} {...props} />;
}
