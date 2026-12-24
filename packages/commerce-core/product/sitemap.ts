import "server-only";
import { routing } from "@repo/i18n/routing";
import type { SitemapPage } from "@repo/seo/sitemap";

import { getPublicCategories, getPublicProductPages } from "./catalog-reads";
import { categoriesPath, categoryPath, productPath } from "./paths";

/** Every product page, in each language the catalog has it in. */
export async function getProductSitemapPages(): Promise<SitemapPage[]> {
  const pages = await Promise.all(
    routing.locales.map(async (locale) => {
      const products = await getPublicProductPages(locale);
      return products.map(({ id, slug }) => ({
        id,
        locale,
        path: productPath(slug),
      }));
    })
  );
  return pages.flat();
}

/** The category list and every category page, in each language. */
export async function getCategorySitemapPages(): Promise<SitemapPage[]> {
  const pages = await Promise.all(
    routing.locales.map(async (locale) => {
      const categories = await getPublicCategories(locale);
      return [
        { id: categoriesPath, locale, path: categoriesPath },
        ...categories.map(({ id, slug }) => ({
          id,
          locale,
          path: categoryPath(slug),
        })),
      ];
    })
  );
  return pages.flat();
}
