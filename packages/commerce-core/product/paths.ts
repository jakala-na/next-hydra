import type { Route } from "next";

import type { CategorySlug, ProductSlug } from "./identity";

export const categoriesPath = "/categories";

export const categoryPath = (slug: CategorySlug): Route =>
  // SAFETY: The Commerce Search recipe installs the detail route; encode the slug as one path segment.
  `/categories/${encodeURIComponent(slug)}` as Route;

export const productPath = (slug: ProductSlug): Route =>
  // SAFETY: The Commerce recipe installs the detail route; encode the slug as one path segment.
  `/products/${encodeURIComponent(slug)}` as Route;
