import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";
import type { ContentSearchProjectionFactory } from "@repo/search/content-search-projection";

export const createContentSearchProjection: ContentSearchProjectionFactory = (
  indexName
) => {
  const projection = createCanonicalContentSearchProjection(indexName);
  return {
    ...projection,
    searchableAttributes: (locales) => [
      ...projection.searchableAttributes(locales),
      { attribute: "searchText", ordered: false },
    ],
  };
};
