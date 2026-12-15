/* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unsafe-dictionary-type -- Algolia runs this self-contained mapper against external connector JSON without schema imports. */
import type { ProductModel } from "@repo/commerce-core/product/product-model";

import { objectValue, shopifySearchAttributes } from "./attributes";

export interface ShopifySearchContext {
  readonly currency: string;
  readonly locale: string;
  readonly shopCurrency: string;
  readonly categories?: readonly {
    readonly id: string;
    readonly key: string;
    readonly label: string;
  }[];
  readonly model?: ProductModel;
  readonly priceGroups?: readonly {
    readonly key: string;
    readonly companyLocationIds: readonly string[];
  }[];
}

const nativeIdentity = (value: unknown): string => {
  if (
    typeof value === "string" &&
    /^(?:\d+|gid:\/\/shopify\/(?:Product|ProductVariant)\/\d+)$/u.test(value)
  ) {
    return value;
  }
  if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) {
    return String(value);
  }
  throw new Error("Shopify search requires an exact native ID");
};

const requiredText = (value: unknown, name: string): string => {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Shopify search is missing ${name}`);
  }
  return value;
};

const requiredPrice = (value: unknown, name: string): number => {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Shopify search requires an explicit numeric ${name}`);
  }
  return value;
};

const nativeImage = (record: Record<string, unknown>): string | undefined => {
  const image = record.product_image ?? record.image;
  if (typeof image === "string" && image.length > 0) {
    return image;
  }
  if (Array.isArray(record.images)) {
    const first: unknown = record.images[0];
    if (
      typeof first === "object" &&
      first !== null &&
      "url" in first &&
      typeof first.url === "string"
    ) {
      return first.url;
    }
  }
  return undefined;
};

const nativeCategories = (
  record: Record<string, unknown>,
  context: ShopifySearchContext
) => {
  if (record.collection_ids === undefined) {
    if (Array.isArray(record.collections) && record.collections.length > 0) {
      throw new Error("Shopify search requires native collection_ids");
    }
    return [];
  }
  if (!Array.isArray(record.collection_ids)) {
    throw new TypeError("Shopify search requires native collection_ids");
  }
  return [...new Set(record.collection_ids.map(nativeIdentity))].map((id) => {
    const category = context.categories?.find((entry) => entry.id === id);
    if (!category) {
      throw new Error(
        `Collection ${id} is missing from the search snapshot; run search provision again`
      );
    }
    return { key: category.key, label: category.label };
  });
};

/** A compare-at amount belongs to the same cheapest variant, never an unrelated minimum. */
const referencePrice = (
  record: Record<string, unknown>,
  context: ShopifySearchContext,
  price: number,
  location?: string
): number | undefined => {
  const variants = Array.isArray(record.variants) ? record.variants : [];
  const references: number[] = [];
  for (const raw of variants) {
    const variant = objectValue(raw);
    const company =
      location === undefined
        ? undefined
        : objectValue(variant._bp ?? {})[`c_${location}`];
    let source: Record<string, unknown>;
    let amount: unknown;
    let compareAt: unknown;
    if (company !== undefined) {
      source = objectValue(company);
      if (source.cu !== context.currency) {
        continue;
      }
      amount = source.p;
      compareAt = source.cp;
    } else if (context.currency === context.shopCurrency) {
      amount = variant.price;
      compareAt = variant.compare_at_price;
    } else {
      source = objectValue(
        variant[`market_pricing_${context.currency.toLowerCase()}`] ?? {}
      );
      amount = source.price;
      compareAt = source.compare_at_price;
    }
    if (amount !== price) {
      continue;
    }
    references.push(
      compareAt === undefined || compareAt === null
        ? price
        : Math.max(price, requiredPrice(compareAt, "compare-at price"))
    );
  }
  const reference = references.length === 0 ? price : Math.min(...references);
  return reference > price ? reference : undefined;
};

const referenceMoney = (
  price: number | undefined,
  context: ShopifySearchContext
) => {
  if (price === undefined) {
    return undefined;
  }
  const digits =
    new Intl.NumberFormat("en", {
      currency: context.currency,
      style: "currency",
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const centAmount = Math.round(price * 10 ** digits);
  if (!Number.isSafeInteger(centAmount)) {
    throw new TypeError("Invalid Shopify compare-at money");
  }
  return { centAmount, currencyCode: context.currency };
};

/** Public records preserve native identity; private price groups are projected separately below. */
export const projectShopifyRecord = (
  record: Record<string, unknown>,
  context: ShopifySearchContext
) => {
  const objectID = nativeIdentity(record.objectID);
  if (
    objectID.startsWith("gid://") &&
    !objectID.startsWith("gid://shopify/Product/")
  ) {
    throw new Error("Expected a Shopify Product ID");
  }
  if (!Array.isArray(record.variants) || record.variants.length === 0) {
    throw new Error(
      "Shopify search requires Product records with nested variants"
    );
  }
  let prices: Record<string, unknown> = record;
  if (context.currency !== context.shopCurrency) {
    const marketPrice =
      record[`market_pricing_${context.currency.toLowerCase()}`];
    if (
      typeof marketPrice !== "object" ||
      marketPrice === null ||
      Array.isArray(marketPrice)
    ) {
      throw new Error(
        `Shopify search is missing market pricing for ${context.currency}`
      );
    }
    // Values are checked below at this external JSON boundary.
    prices = Object.fromEntries(Object.entries(marketPrice));
  }
  const price = requiredPrice(
    prices.variants_min_price,
    "product minimum price"
  );
  if (typeof record.inventory_available !== "boolean") {
    throw new TypeError("Shopify search requires native inventory_available");
  }
  const imageUrl = nativeImage(record);
  const categories = nativeCategories(record, context);
  const precision =
    new Intl.NumberFormat("en", {
      currency: context.currency,
      style: "currency",
    }).resolvedOptions().maximumFractionDigits ?? 2;
  const centAmount = Math.round(price * 10 ** precision);
  if (!Number.isSafeInteger(centAmount)) {
    throw new TypeError(
      "Shopify search price exceeds the supported money range"
    );
  }
  // Match the Shopify provider's conversion to the currency's native minor units.
  const projection = {
    availability: record.inventory_available ? "in-stock" : "out-of-stock",
    categories,
    category: categories.map(({ key }) => key),
    categoryLabels: categories.map((category) => JSON.stringify(category)),
    objectID,
    price,
    priceAudienceIds: ["public"],
    productCard: {
      availableForSale: record.inventory_available,
      description:
        typeof record.body_html_safe === "string"
          ? record.body_html_safe
          : undefined,
      featuredImage: imageUrl === undefined ? undefined : { url: imageUrl },
      id: objectID.startsWith("gid://")
        ? objectID
        : `gid://shopify/Product/${objectID}`,
      regularStartingPrice: referenceMoney(
        referencePrice(record, context, price),
        context
      ),
      slug: requiredText(record.handle, "handle"),
      startingPrice: { centAmount, currencyCode: context.currency },
      title: requiredText(record.title, "title"),
    },
  };
  return context.model
    ? { ...projection, ...shopifySearchAttributes(record, context.model) }
    : projection;
};

/** Fan out by an explicit shared pricing group, never by company or equality of prices. */
export const projectShopifyRecords = (
  record: Record<string, unknown>,
  context: ShopifySearchContext
) => {
  const publicRecord = projectShopifyRecord(record, context);
  if (context.priceGroups === undefined) {
    return publicRecord;
  }
  if (!Array.isArray(record.clids)) {
    throw new TypeError(
      "Enable B2B indexing and re-sync company data before provisioning group search"
    );
  }
  const visible = new Set(record.clids.map(nativeIdentity));
  const prices = record._bp === undefined ? {} : objectValue(record._bp);
  const keys = context.priceGroups.map(({ key }) => key);
  if (keys.some((key) => !key) || new Set(keys).size !== keys.length) {
    throw new Error("Search pricing groups require unique nonempty keys");
  }
  const groups = context.priceGroups.flatMap((group) => {
    const ids = group.companyLocationIds.map((id) => {
      const match =
        /^gid:\/\/shopify\/CompanyLocation\/(?<location>\d+)$/u.exec(id);
      if (!match?.groups?.location) {
        throw new Error("Invalid pricing group company location ID");
      }
      return match.groups.location;
    });
    const members = ids.filter((id) => visible.has(id));
    if (members.length === 0) {
      return [];
    }
    if (members.length !== ids.length) {
      throw new Error(
        `Inconsistent assortment in pricing group ${group.key}; re-sync B2B data`
      );
    }
    const groupPrices = members.map((id) => {
      const native = prices[`c_${id}`];
      if (native === undefined) {
        return publicRecord.price;
      }
      const value = objectValue(native);
      if (requiredText(value.cu, "company currency") !== context.currency) {
        throw new Error(`Currency mismatch in pricing group ${group.key}`);
      }
      return requiredPrice(value.p, "company price");
    });
    const [price] = groupPrices;
    if (price === undefined || groupPrices.some((value) => value !== price)) {
      throw new Error(
        `Inconsistent prices in pricing group ${group.key}; check catalog overrides and re-sync B2B data`
      );
    }
    const references = members.map((id) =>
      referencePrice(record, context, price, id)
    );
    const regular = references.every((value) => value === references[0])
      ? references[0]
      : undefined;
    const precision =
      new Intl.NumberFormat("en", {
        currency: context.currency,
        style: "currency",
      }).resolvedOptions().maximumFractionDigits ?? 2;
    const centAmount = Math.round(price * 10 ** precision);
    if (!Number.isSafeInteger(centAmount)) {
      throw new TypeError("Invalid pricing group money");
    }
    return [
      {
        ...publicRecord,
        objectID: `${publicRecord.objectID}::group:${encodeURIComponent(group.key)}`,
        price,
        priceAudienceIds: [`group:${group.key}`],
        productCard: {
          ...publicRecord.productCard,
          regularStartingPrice: referenceMoney(regular, context),
          startingPrice: { centAmount, currencyCode: context.currency },
        },
      },
    ];
  });
  return [publicRecord, ...groups];
};
