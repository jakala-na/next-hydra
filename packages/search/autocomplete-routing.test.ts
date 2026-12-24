import { routing } from "@repo/i18n/routing";
import { describe, expect, it } from "vitest";

import {
  autocompleteLinks,
  autocompleteSearchHref,
} from "./autocomplete-routing";
import type { SearchAutocompleteRoutes } from "./autocomplete-routing";
import { decodeProductSearchHit } from "./product-contract";

const routes = {
  locale: routing.defaultLocale,
  productPathPrefix: "/store/catalogue",
  searchPath: "/store/recherche",
} satisfies SearchAutocompleteRoutes;

describe("autocomplete routing", () => {
  it("appends the product slug to the supplied catalog path", () => {
    const product = decodeProductSearchHit({
      categories: [],
      objectID: "product-1",
      productCard: {
        availableForSale: true,
        id: "product-1",
        slug: "compact-excavator",
        title: "Compact Excavator",
      },
    });
    expect(autocompleteLinks(routes).product(product.productCard.slug)).toBe(
      "/store/catalogue/compact-excavator"
    );
  });

  it("uses the application-composed Search route", () => {
    expect(autocompleteSearchHref(" compact excavator ", routes)).toBe(
      "/store/recherche?q=compact+excavator"
    );
  });
});
