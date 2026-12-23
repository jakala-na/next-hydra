import type { Locale } from "@repo/i18n";
import { getPathname } from "@repo/i18n/navigation";
import type { Route } from "next";

import type { ContentSearchHit } from "./contract";

export interface SearchAutocompleteRoutes {
  readonly productPathPrefix?: string;
  readonly locale: Locale;
  readonly searchPath: string;
}

export function contentHref(hit: ContentSearchHit, locale: Locale): Route {
  // SAFETY: The card schema validates the path and next-intl adds the configured locale.
  return getPathname({ href: hit.contentCard.path, locale }) as Route;
}

// Keep next-intl in the UI. The same collection definitions also run on the search server.
export function autocompleteLinks(routes: SearchAutocompleteRoutes) {
  return {
    content: (hit: ContentSearchHit) => contentHref(hit, routes.locale),
    product: (slug: string) => {
      const prefix = routes.productPathPrefix;
      if (prefix === undefined) {
        throw new Error("Product search requires a product route");
      }
      const base = prefix.endsWith("/") ? prefix.slice(0, -1) : prefix;
      return slug.startsWith("/") ? `${base}${slug}` : `${base}/${slug}`;
    },
  };
}

export const autocompleteSearchHref = (
  query: string,
  routes: SearchAutocompleteRoutes
): Route => {
  const searchParams = new URLSearchParams();
  const normalizedQuery = query.trim();
  if (normalizedQuery.length > 0) {
    searchParams.set("q", normalizedQuery);
  }
  const queryString = searchParams.toString();
  // SAFETY: The application supplied search path is already localized and
  // URLSearchParams encodes the only dynamic query value before it is appended.
  return queryString.length === 0
    ? (routes.searchPath as Route)
    : (`${routes.searchPath}?${queryString}` as Route);
};
