import { createCanonicalContentSearchProjection } from "@repo/search/content-search-projection";

export const createContentSearchProjection = (indexName: string) =>
  createCanonicalContentSearchProjection(indexName, { searchText: true });
