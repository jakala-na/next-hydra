import {
  PRODUCT_HIT_ATTRIBUTES,
  PRODUCT_INDEX_ALIASES,
  decodeProductSearchHit,
} from "./product-contract";
import { PRODUCT_DISCOVERY } from "./product-discovery";
import type { SearchCollection } from "./search-collection";

export const productCollection: SearchCollection = {
  aliases: PRODUCT_INDEX_ALIASES,
  attributes: PRODUCT_HIT_ATTRIBUTES,
  autocomplete: (hit, links) => {
    const product = decodeProductSearchHit(hit);
    return {
      description: product.categories[0]?.label ?? "",
      href: links.product(product.productCard.slug),
      image: product.productCard.featuredImage,
      title: product.productCard.title,
    };
  },
  autocompleteLabel: "products",
  autocompleteOrder: 1,
  facets: PRODUCT_DISCOVERY.facets,
  fallbackSymbol: "◇",
  id: "products",
  indexName: "products",
  label: "products",
  showMoreLabel: "showProducts",
  layout: "grid",
  paginationLabel: "productsPagination",
  resultType: "product",
};
