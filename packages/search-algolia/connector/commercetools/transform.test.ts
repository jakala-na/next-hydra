import { localization } from "@repo/site-config";
import { describe, expect, it } from "vitest";

import {
  ALGOLIA_CONNECTOR_CURRENCIES,
  ALGOLIA_CONNECTOR_LOCALES,
} from "./generated-product";
import type { AlgoliaCommercetoolsRawProduct } from "./generated-product";
import {
  ALGOLIA_COMMERCETOOLS_CONFIGURATION_SECRET_NAME,
  serializeAlgoliaCommercetoolsTransformationConfiguration,
  transform,
} from "./transform";
import type { AlgoliaCommercetoolsTransformationConfiguration } from "./transform";

const [{ currency }] = localization.storefronts;

function perLocale<Value>(value: (locale: string) => Value) {
  return Object.fromEntries(
    ALGOLIA_CONNECTOR_LOCALES.map((locale) => [locale, value(locale)])
  );
}

function perCurrency<Value>(value: (currencyCode: string) => Value) {
  return Object.fromEntries(
    ALGOLIA_CONNECTOR_CURRENCIES.map((code) => [code, value(code)])
  );
}

function majorUnits(centAmount: number, currencyCode: string): number {
  const { maximumFractionDigits = 2 } = new Intl.NumberFormat("en", {
    currency: currencyCode,
    style: "currency",
  }).resolvedOptions();
  return centAmount / 10 ** maximumFractionDigits;
}

const title = perLocale((locale) => `Excavator ${locale}`);
const slug = perLocale((locale) => `excavator-${locale.toLowerCase()}`);
const categoryKeys = perLocale(() => ["equipment"]);

const product = {
  attributes: { capacity: 20 },
  categories: perLocale((locale) => ({ lvl0: [`Equipment ${locale}`] })),
  categoryKeys,
  description: perLocale((locale) => `Built for heavy work ${locale}`),
  name: title,
  objectID: "product-1",
  slug,
  variants: [
    {
      attributes: { model: 100 },
      id: "variant-1",
      images: [
        {
          label: "Excavator",
          url: "https://example.com/excavator.jpg",
        },
      ],
      isInStock: true,
      prices: perCurrency(() => ({
        min: 9000,
        priceValues: [
          {
            channelID: "north-america-id",
            id: "public-price",
            value: 10_000,
          },
          {
            channelID: "north-america-id",
            customerGroupID: "contractors-id",
            discountedValue: 8000,
            id: "contractor-price",
            value: 9000,
          },
          {
            channelID: "north-america-id",
            customerGroupID: "unconfigured-id",
            id: "unconfigured-price",
            value: 5000,
          },
        ],
      })),
    },
  ],
} satisfies AlgoliaCommercetoolsRawProduct;

const configuration = {
  priceCustomerGroupIds: ["contractors-id"],
  publicPriceChannelIds: ["north-america-id"],
} satisfies AlgoliaCommercetoolsTransformationConfiguration;

describe(transform, () => {
  it("stores all locales once per provisioned audience price bag", async () => {
    const secrets = new Map<string, string>([
      [
        ALGOLIA_COMMERCETOOLS_CONFIGURATION_SECRET_NAME,
        serializeAlgoliaCommercetoolsTransformationConfiguration(configuration),
      ],
    ]);
    const documents = await transform(product, {
      secrets: { get: (name) => secrets.get(name) },
    });

    expect(documents).toHaveLength(2);
    expect(documents).toMatchObject([
      {
        attributes: { capacity: 20 },
        availability: "in-stock",
        categories: [
          {
            key: "equipment",
            label: perLocale((locale) => `Equipment ${locale}`),
          },
        ],
        category: categoryKeys,
        objectID: "product-1",
        price: perCurrency((code) => majorUnits(10_000, code)),
        priceAudienceIds: ["public"],
        productCard: {
          availableForSale: true,
          id: "product-1",
          slug,
          startingPrice: perCurrency((currencyCode) => ({
            centAmount: 10_000,
            currencyCode,
          })),
          title,
        },
        variants: [{ attributes: { model: 100 }, id: "variant-1" }],
      },
      {
        objectID: "product-1--group%3Acontractors-id",
        price: perCurrency((code) => majorUnits(8000, code)),
        priceAudienceIds: ["group:contractors-id"],
        productCard: {
          regularStartingPrice: perCurrency((currencyCode) => ({
            centAmount: 9000,
            currencyCode,
          })),
          startingPrice: perCurrency((currencyCode) => ({
            centAmount: 8000,
            currencyCode,
          })),
        },
      },
    ]);
  });

  it("selects each variant's audience price before calculating the Product starting price", async () => {
    const documents = await transform(
      {
        ...product,
        variants: [
          {
            id: "group-priced-variant",
            prices: {
              [currency]: {
                min: 1000,
                priceValues: [
                  { id: "public-price", value: 1000 },
                  {
                    customerGroupID: "contractors-id",
                    id: "group-price",
                    value: 8000,
                  },
                ],
              },
            },
          },
          {
            id: "public-only-variant",
            prices: {
              [currency]: {
                min: 5000,
                priceValues: [{ id: "fallback-price", value: 5000 }],
              },
            },
          },
        ],
      },
      {
        secrets: {
          get: () =>
            serializeAlgoliaCommercetoolsTransformationConfiguration(
              configuration
            ),
        },
      }
    );

    expect(documents).toMatchObject([
      {
        price: { [currency]: majorUnits(1000, currency) },
        priceAudienceIds: ["public"],
      },
      {
        price: { [currency]: majorUnits(5000, currency) },
        priceAudienceIds: ["group:contractors-id"],
        productCard: {
          startingPrice: {
            [currency]: { centAmount: 5000, currencyCode: currency },
          },
        },
      },
    ]);
  });

  it("projects the connector's default image URL into the Product card", async () => {
    const productWithConnectorImage = {
      ...product,
      variants: product.variants.map((variant) => ({
        ...variant,
        images: ["https://example.com/excavator.jpg"],
      })),
    } satisfies AlgoliaCommercetoolsRawProduct;
    const documents = await transform(productWithConnectorImage, {
      secrets: {
        get: () =>
          serializeAlgoliaCommercetoolsTransformationConfiguration(
            configuration
          ),
      },
    });

    expect(documents[0]?.productCard.featuredImage).toEqual({
      url: "https://example.com/excavator.jpg",
    });
  });

  it("explains when the provisioned transformation configuration is missing", async () => {
    await expect(transform(product)).rejects.toThrow(
      `Missing Algolia transformation secret ${ALGOLIA_COMMERCETOOLS_CONFIGURATION_SECRET_NAME}`
    );
  });
});
