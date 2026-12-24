import type { SearchAudience } from "@repo/search/contract";

export const selectedPricingGroup = (
  audience: SearchAudience
): string | undefined => {
  if (!audience.product) {
    throw new Error("Product search requires a Product audience");
  }
  const ids = audience.product.priceAudienceIds;
  if (ids.length > 1 || (ids[0] !== undefined && !/^group:.+/u.test(ids[0]))) {
    throw new Error("Shopify search requires one verified pricing group");
  }
  return ids[0];
};
