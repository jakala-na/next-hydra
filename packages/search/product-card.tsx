import { toProductCardPresentation } from "@repo/commerce-core/product/presentation";
import { ArchitectureBoundary } from "@repo/demo-architecture/boundary";
import ProductCard from "@repo/design-system/components/commerce/product-card";
import type { ProductCardProps } from "@repo/design-system/components/commerce/product-card";
import { useTranslations } from "@repo/i18n";
import type { Locale } from "@repo/i18n";
import type { ReactElement } from "react";

import type { ProductSearchHit } from "./product-contract";
import { decodeProductSearchHit } from "./product-contract";
import type { SearchHit } from "./search-collection";

interface SearchProductCardProps {
  readonly headingLevel?: ProductCardProps["headingLevel"];
  readonly hit: ProductSearchHit;
  readonly locale: Locale;
}

function useProductCardProps(
  hit: ProductSearchHit,
  headingLevel: ProductCardProps["headingLevel"],
  locale: Locale
): ProductCardProps {
  const t = useTranslations("web.product");
  const product = toProductCardPresentation(hit.productCard);
  return {
    ...product,
    badge: t(hit.productCard.availableForSale ? "inStock" : "outOfStock"),
    category: hit.categories[0]?.label,
    headingLevel,
    productHref: { pathname: `/${locale}/products/${hit.productCard.slug}` },
  };
}

export function SearchProductCard({
  headingLevel = "h2",
  hit,
  locale,
}: SearchProductCardProps): ReactElement {
  const props = useProductCardProps(hit, headingLevel, locale);
  return (
    <ArchitectureBoundary
      composition="commerce"
      description="Presents the canonical commerce Product Card carried by a provider-normalized Product search hit."
      name="SearchProductCard"
    >
      <ProductCard {...props} />
    </ArchitectureBoundary>
  );
}

export type { SearchProductCardProps };

export const ProductResultCard = ({
  hit,
  locale,
}: {
  readonly hit: SearchHit;
  readonly locale: Locale;
}) => (
  <SearchProductCard
    hit={decodeProductSearchHit(hit)}
    locale={locale}
    headingLevel="h3"
  />
);
