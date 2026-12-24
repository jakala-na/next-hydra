import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import { PRODUCT_DISCOVERY } from "@repo/search/product-discovery";
import { localization } from "@repo/site-config";
import { describe, expect, it } from "vitest";

import {
  ALGOLIA_CONNECTOR_CURRENCIES,
  ALGOLIA_CONNECTOR_LOCALES,
  algoliaProductFieldPath,
} from "./connector/commercetools/generated-product";
import { contentIndexSettings } from "./content-mapping";
import { productIndexSettings } from "./index-settings";

const { storefronts } = localization;
const [{ currency, locale }] = storefronts;

describe("Algolia index settings", () => {
  it("configures localized Product fields without duplicating Product records", () => {
    const settings = productIndexSettings({
      currency,
      sort: "price-asc",
      storefronts,
    });

    expect(settings.searchableAttributes).toEqual(
      ALGOLIA_CONNECTOR_LOCALES.flatMap((siteLocale) => [
        `productCard.title.${siteLocale}`,
        `unordered(productCard.description.${siteLocale})`,
        `unordered(categories.label.${siteLocale})`,
        `unordered(attributeFacets.${siteLocale})`,
      ])
    );
    expect(settings.attributesForFaceting).toEqual(
      expect.arrayContaining([
        ...ALGOLIA_CONNECTOR_LOCALES.map(
          (siteLocale) => `searchable(category.${siteLocale})`
        ),
        "availability",
        ...ALGOLIA_CONNECTOR_CURRENCIES.map((code) => `price.${code}`),
        "filterOnly(priceAudienceIds)",
      ])
    );
    expect(settings.ranking?.[0]).toBe(`asc(price.${currency})`);
    for (const siteLocale of ALGOLIA_CONNECTOR_LOCALES) {
      for (const { id, control } of PRODUCT_DISCOVERY.facets.filter(
        ({ id: facetId }) => facetId.startsWith("attribute.")
      )) {
        const field = `attributeFacets.${siteLocale}.${id.slice("attribute.".length)}`;
        expect(settings.attributesForFaceting).toContain(
          control === "range" ? field : `searchable(${field})`
        );
      }
    }
  });

  it("derives scalar and localized Algolia paths from generated Product types", () => {
    expect(algoliaProductFieldPath("attributes.capacity")).toBe(
      "attributes.capacity"
    );
    expect(algoliaProductFieldPath("variants.attributes.model")).toBe(
      "variants.attributes.model"
    );
    expect(algoliaProductFieldPath(`variants.attributes.color.${locale}`)).toBe(
      `variants.attributes.color.${locale}`
    );

    // @ts-expect-error the path must end in a configured locale.
    algoliaProductFieldPath("variants.attributes.color.unconfigured");
    // @ts-expect-error numeric Product attributes have no localized child path.
    algoliaProductFieldPath(`variants.attributes.model.${locale}`);
  });

  it("keeps Content locale filtering out of returned records", () => {
    const settings = contentIndexSettings(
      createCanonicalContentSearchProjection("content"),
      ALGOLIA_CONNECTOR_LOCALES
    );

    expect(settings.attributesForFaceting).toContain("filterOnly(locales)");
    expect(settings.unretrievableAttributes).toEqual(["locales"]);
  });
});
