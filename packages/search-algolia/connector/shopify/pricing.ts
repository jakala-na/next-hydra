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

export const minorUnits = (amount: number, currency: string) => {
  const digits =
    new Intl.NumberFormat("en", {
      currency,
      style: "currency",
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const result = Math.round(amount * 10 ** digits);
  if (!Number.isSafeInteger(result) || result < 0) {
    throw new Error("Invalid Shopify search money");
  }
  return result;
};
